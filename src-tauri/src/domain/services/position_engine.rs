use chrono::NaiveDate;
use rust_decimal::Decimal;

use crate::domain::entities::market::{CorporateEvent, CorporateEventType};
use crate::domain::entities::portfolio::{PortfolioTransaction, PositionState, TransactionType};

#[derive(Debug, Clone)]
enum ReplayStep<'a> {
    Tx(&'a PortfolioTransaction),
    Event(&'a CorporateEvent),
}

impl<'a> ReplayStep<'a> {
    fn date(&self) -> NaiveDate {
        match self {
            Self::Tx(t) => t.trade_date,
            Self::Event(e) => e.ex_date,
        }
    }

    /// Ordenação determinística para mesma data:
    /// 0 = BASELINE, 1 = SPLIT/REVERSE_SPLIT/BONUS, 2 = BUY, 3 = DIVIDEND/JCP/FII_INCOME, 4 = SELL
    fn order_key(&self) -> (u8, i64) {
        match self {
            Self::Tx(t) => match t.tx_type {
                TransactionType::Baseline => (0, t.id),
                TransactionType::Buy => (2, t.id),
                TransactionType::Sell => (4, t.id),
            },
            Self::Event(e) => {
                if e.event_type.is_split_like() || e.event_type == CorporateEventType::Bonus {
                    (1, e.id)
                } else {
                    (3, e.id)
                }
            }
        }
    }
}

/// Executa o replay determinístico e idempotente da posição de um ativo B3.
///
/// Regras:
/// - BASELINE define quantidade/PM/data-base inicial (permite qty = 0 para acompanhamento).
/// - BUY recalcula PM ponderado incluindo taxas.
/// - SELL reduz quantidade, apura lucro/prejuízo realizado e preserva PM unitário.
/// - SPLIT / REVERSE_SPLIT (ex_date >= primeira data com posição) ajustam quantidade e PM
///   preservando `cost_basis` exatamente. Frações em grupamento são expostas em `fractional_remainder`.
/// - BONUS soma ações bonificadas e eventual custo atribuído.
/// - DIVIDEND / JCP / FII_INCOME (ex_date > primeira data com posição) acumulam proventos líquidos.
pub fn replay_position(
    asset_id: i64,
    transactions: &[PortfolioTransaction],
    events: &[CorporateEvent],
) -> PositionState {
    let mut steps: Vec<ReplayStep<'_>> = Vec::with_capacity(transactions.len() + events.len());
    for tx in transactions {
        steps.push(ReplayStep::Tx(tx));
    }
    for ev in events {
        steps.push(ReplayStep::Event(ev));
    }

    steps.sort_by_key(|s| (s.date(), s.order_key()));

    let mut qty = Decimal::ZERO;
    let mut cost_basis = Decimal::ZERO;
    let mut avg_price: Option<Decimal> = None;
    let mut realized_pnl = Decimal::ZERO;
    let mut accrued_div_net = Decimal::ZERO;
    let mut fractional_remainder = Decimal::ZERO;
    let mut first_position_date: Option<NaiveDate> = None;
    let mut last_notes: Option<String> = None;

    for step in steps {
        match step {
            ReplayStep::Tx(tx) => {
                if tx.notes.is_some() {
                    last_notes = tx.notes.clone();
                }
                match tx.tx_type {
                    TransactionType::Baseline => {
                        qty = tx.quantity.max(Decimal::ZERO);
                        if qty.is_zero() {
                            cost_basis = Decimal::ZERO;
                            avg_price = None;
                            first_position_date = None;
                        } else {
                            let unit = tx.unit_price.unwrap_or(Decimal::ZERO).max(Decimal::ZERO);
                            cost_basis = qty * unit + tx.fees.max(Decimal::ZERO);
                            avg_price = Some((cost_basis / qty).round_dp(6));
                            first_position_date = Some(tx.trade_date);
                        }
                    }
                    TransactionType::Buy => {
                        let buy_qty = tx.quantity.max(Decimal::ZERO);
                        if buy_qty.is_zero() {
                            continue;
                        }
                        let unit = tx.unit_price.unwrap_or(Decimal::ZERO).max(Decimal::ZERO);
                        let op_cost = buy_qty * unit + tx.fees.max(Decimal::ZERO);
                        qty += buy_qty;
                        cost_basis += op_cost;
                        avg_price = Some((cost_basis / qty).round_dp(6));
                        if first_position_date.is_none() {
                            first_position_date = Some(tx.trade_date);
                        }
                    }
                    TransactionType::Sell => {
                        let sell_qty = tx.quantity.max(Decimal::ZERO).min(qty);
                        if sell_qty.is_zero() {
                            continue;
                        }
                        let unit = tx.unit_price.unwrap_or(Decimal::ZERO).max(Decimal::ZERO);
                        let net_proceeds = sell_qty * unit - tx.fees.max(Decimal::ZERO);
                        let pm = avg_price.unwrap_or(Decimal::ZERO);
                        realized_pnl += net_proceeds - (sell_qty * pm);
                        qty -= sell_qty;
                        if qty.is_zero() {
                            cost_basis = Decimal::ZERO;
                            avg_price = None;
                        } else {
                            cost_basis = (qty * pm).round_dp(6);
                            // PM unitário permanece inalterado em venda parcial (padrão IRPF/B3).
                        }
                    }
                }
            }
            ReplayStep::Event(ev) => {
                let Some(start_date) = first_position_date else {
                    continue;
                };
                if qty.is_zero() {
                    continue;
                }
                match ev.event_type {
                    CorporateEventType::Split | CorporateEventType::ReverseSplit => {
                        // Aplica split ocorrido após ou na data-ex se já detinha posição.
                        if ev.ex_date < start_date {
                            continue;
                        }
                        let Some(factor) = ev.split_factor else {
                            continue;
                        };
                        if factor <= Decimal::ZERO || factor == Decimal::ONE {
                            continue;
                        }
                        let raw_new_qty = qty * factor;
                        let integer_qty = raw_new_qty.trunc();
                        let frac = raw_new_qty - integer_qty;
                        if frac > Decimal::ZERO && ev.event_type == CorporateEventType::ReverseSplit {
                            fractional_remainder += frac;
                            qty = integer_qty;
                        } else {
                            qty = raw_new_qty;
                        }
                        if qty.is_zero() {
                            cost_basis = Decimal::ZERO;
                            avg_price = None;
                        } else {
                            // Preserva o custo total investido (cost_basis).
                            avg_price = Some((cost_basis / qty).round_dp(6));
                        }
                    }
                    CorporateEventType::Bonus => {
                        if ev.ex_date < start_date {
                            continue;
                        }
                        if let Some(factor) = ev.split_factor {
                            // Ex.: bonificação de 10% -> split_factor = 0.10 (novas cotas)
                            if factor > Decimal::ZERO {
                                let bonus_qty = (qty * factor).trunc();
                                let attributed_cost = bonus_qty * ev.amount_per_share.max(Decimal::ZERO);
                                qty += bonus_qty;
                                cost_basis += attributed_cost;
                                if !qty.is_zero() {
                                    avg_price = Some((cost_basis / qty).round_dp(6));
                                }
                            }
                        }
                    }
                    CorporateEventType::Dividend
                    | CorporateEventType::Jcp
                    | CorporateEventType::FiiIncome => {
                        // Para ter direito ao provento, a posição precisa existir antes da data-ex.
                        if ev.ex_date <= start_date {
                            continue;
                        }
                        let gross = qty * ev.amount_per_share.max(Decimal::ZERO);
                        let net = gross * (Decimal::ONE - ev.tax_rate.max(Decimal::ZERO));
                        accrued_div_net += net;
                    }
                }
            }
        }
    }

    let adjusted_average_price = avg_price.map(|pm| {
        if qty > Decimal::ZERO {
            let div_per_share = accrued_div_net / qty;
            (pm - div_per_share).round_dp(6)
        } else {
            pm
        }
    });

    PositionState {
        asset_id,
        quantity: qty.round_dp(6),
        average_price: avg_price,
        cost_basis: cost_basis.round_dp(2),
        realized_pnl: realized_pnl.round_dp(2),
        accrued_dividends_net: accrued_div_net.round_dp(2),
        adjusted_average_price,
        fractional_remainder: fractional_remainder.round_dp(6),
        first_position_date,
        notes: last_notes,
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal_macros::dec;

    fn tx(id: i64, ty: TransactionType, date: &str, qty: Decimal, price: Option<Decimal>, fees: Decimal) -> PortfolioTransaction {
        PortfolioTransaction {
            id,
            asset_id: 1,
            tx_type: ty,
            trade_date: NaiveDate::parse_from_str(date, "%Y-%m-%d").unwrap(),
            quantity: qty,
            unit_price: price,
            fees,
            notes: None,
            created_at: String::new(),
        }
    }

    fn event(id: i64, ty: CorporateEventType, date: &str, amount: Decimal, factor: Option<Decimal>, tax: Decimal) -> CorporateEvent {
        CorporateEvent {
            id,
            asset_id: 1,
            event_type: ty,
            ex_date: NaiveDate::parse_from_str(date, "%Y-%m-%d").unwrap(),
            pay_date: None,
            amount_per_share: amount,
            split_factor: factor,
            tax_rate: tax,
            is_recurring: true,
            source: "test".to_string(),
            is_manual_override: false,
        }
    }

    #[test]
    fn watchlist_with_zero_quantity_has_no_average_price() {
        let state = replay_position(1, &[tx(1, TransactionType::Baseline, "2026-01-10", dec!(0), None, dec!(0))], &[]);
        assert_eq!(state.quantity, dec!(0));
        assert_eq!(state.average_price, None);
        assert_eq!(state.cost_basis, dec!(0));
    }

    #[test]
    fn buys_recalculate_weighted_pm_and_sell_preserves_unit_pm() {
        let txs = vec![
            tx(1, TransactionType::Buy, "2025-01-10", dec!(100), Some(dec!(30.00)), dec!(10.00)),
            tx(2, TransactionType::Buy, "2025-02-10", dec!(100), Some(dec!(40.00)), dec!(10.00)),
            // Após compras: qty=200, cost=7020, PM=35.10
            tx(3, TransactionType::Sell, "2025-03-10", dec!(50), Some(dec!(45.00)), dec!(5.00)),
        ];
        let state = replay_position(1, &txs, &[]);
        assert_eq!(state.quantity, dec!(150));
        assert_eq!(state.average_price, Some(dec!(35.10)));
        // Realized: (50*45 - 5) - (50*35.10) = 2245 - 1755 = 490
        assert_eq!(state.realized_pnl, dec!(490.00));
    }

    #[test]
    fn split_preserves_cost_basis_and_is_idempotent() {
        let txs = vec![tx(1, TransactionType::Buy, "2025-01-01", dec!(100), Some(dec!(40.00)), dec!(0))];
        let events = vec![
            event(1, CorporateEventType::Split, "2025-06-01", dec!(0), Some(dec!(4)), dec!(0)),
            // Split anterior à compra não deve ser aplicado:
            event(2, CorporateEventType::Split, "2024-01-01", dec!(0), Some(dec!(2)), dec!(0)),
        ];
        let s1 = replay_position(1, &txs, &events);
        let s2 = replay_position(1, &txs, &events);
        assert_eq!(s1.quantity, dec!(400));
        assert_eq!(s1.average_price, Some(dec!(10.00)));
        assert_eq!(s1.cost_basis, dec!(4000.00));
        assert_eq!(s1.quantity, s2.quantity);
        assert_eq!(s1.average_price, s2.average_price);
    }

    #[test]
    fn reverse_split_tracks_fractional_remainder() {
        let txs = vec![tx(1, TransactionType::Buy, "2025-01-01", dec!(15), Some(dec!(2.00)), dec!(0))];
        let events = vec![event(1, CorporateEventType::ReverseSplit, "2025-06-01", dec!(0), Some(dec!(0.1)), dec!(0))];
        let state = replay_position(1, &txs, &events);
        assert_eq!(state.quantity, dec!(1));
        assert_eq!(state.fractional_remainder, dec!(0.5));
        assert_eq!(state.cost_basis, dec!(30.00));
    }

    #[test]
    fn accrues_dividends_and_jcp_with_15_pct_tax() {
        let txs = vec![tx(1, TransactionType::Buy, "2025-01-01", dec!(100), Some(dec!(20.00)), dec!(0))];
        let events = vec![
            event(1, CorporateEventType::Dividend, "2025-02-01", dec!(1.00), None, dec!(0)),
            event(2, CorporateEventType::Jcp, "2025-03-01", dec!(1.00), None, dec!(0.15)),
        ];
        let state = replay_position(1, &txs, &events);
        // Dividendo: 100.00 líquido; JCP: 85.00 líquido => total 185.00
        assert_eq!(state.accrued_dividends_net, dec!(185.00));
        assert_eq!(state.adjusted_average_price, Some(dec!(18.15)));
    }
}
