use rust_decimal::prelude::ToPrimitive;
use rust_decimal::Decimal;
use rust_decimal_macros::dec;

use crate::domain::entities::asset::Asset;
use crate::domain::entities::market::CorporateEvent;
use crate::domain::entities::portfolio::PositionState;
use crate::domain::entities::projection::{
    AssetProjectionRow, MonthlyIncomePoint, PortfolioProjectionReport, ProfitScenario,
    ScenarioProjection, SimulationResult,
};
use crate::domain::services::income_engine::{summarize_ttm_income, today_utc};

const MONTH_LABELS: [&str; 12] = [
    "Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez",
];

pub struct AssetProjectionInput<'a> {
    pub asset: &'a Asset,
    pub position: &'a PositionState,
    pub last_price: Decimal,
    pub events: &'a [CorporateEvent],
    pub custom_scenarios: &'a [ProfitScenario],
}

/// Constrói relatório consolidado de projeção de lucro patrimonial + proventos líquidos.
pub fn build_portfolio_projection(
    inputs: &[AssetProjectionInput<'_>],
    horizon_months: u32,
) -> PortfolioProjectionReport {
    let as_of = today_utc();
    let years = Decimal::from(horizon_months.max(1)) / dec!(12);

    let mut total_invested = Decimal::ZERO;
    let mut total_market_value = Decimal::ZERO;
    let mut total_unrealized_pnl = Decimal::ZERO;
    let mut total_realized_pnl = Decimal::ZERO;
    let mut total_accrued_div_net = Decimal::ZERO;
    let mut projected_annual_income_base_net = Decimal::ZERO;
    let mut projected_period_cap_gain_base = Decimal::ZERO;
    let mut projected_period_income_base_net = Decimal::ZERO;

    let mut monthly_div = [Decimal::ZERO; 12];
    let mut monthly_jcp = [Decimal::ZERO; 12];
    let mut monthly_fii = [Decimal::ZERO; 12];

    let mut rows = Vec::with_capacity(inputs.len());

    for item in inputs {
        let qty = item.position.quantity;
        let is_watchlist = qty.is_zero();
        let last_price = item.last_price.max(Decimal::ZERO);
        let ttm = summarize_ttm_income(item.events, as_of);

        let market_val = (qty * last_price).round_dp(2);
        let cost = item.position.cost_basis;
        total_invested += cost;
        total_market_value += market_val;
        total_unrealized_pnl += market_val - cost;
        total_realized_pnl += item.position.realized_pnl;
        total_accrued_div_net += item.position.accrued_dividends_net;

        // Razão líquido/bruto para aplicar em projeções manuais de DPS bruto
        let net_ratio = if ttm.ttm_gross_per_share > Decimal::ZERO {
            ttm.ttm_net_per_share / ttm.ttm_gross_per_share
        } else {
            Decimal::ONE
        };

        let div_share_pct = if ttm.ttm_net_per_share > Decimal::ZERO {
            ((ttm.ttm_dividends_net_per_share + ttm.ttm_fii_net_per_share) / ttm.ttm_net_per_share)
                .to_f64()
                .unwrap_or(0.0)
                * 100.0
        } else {
            0.0
        };
        let jcp_share_pct = if ttm.ttm_net_per_share > Decimal::ZERO {
            (ttm.ttm_jcp_net_per_share / ttm.ttm_net_per_share)
                .to_f64()
                .unwrap_or(0.0)
                * 100.0
        } else {
            0.0
        };

        // Monta cenários padrão (Conservador / Base / Otimista) mesclando overrides manuais
        let defaults: [(&str, Decimal, Decimal); 3] = [
            ("Conservador", dec!(0.95), dec!(0.85)),
            ("Base", dec!(1.10), dec!(1.00)),
            ("Otimista", dec!(1.30), dec!(1.20)),
        ];

        let mut scenarios = Vec::with_capacity(3);
        for (name, default_price_mult, default_dps_mult) in defaults {
            let custom = item
                .custom_scenarios
                .iter()
                .find(|s| s.scenario_name.eq_ignore_ascii_case(name));

            let target_price = custom
                .and_then(|s| s.target_price)
                .unwrap_or_else(|| (last_price * default_price_mult).round_dp(2));
            let annual_dps_gross = custom
                .and_then(|s| s.expected_annual_dps)
                .unwrap_or_else(|| (ttm.ttm_gross_per_share * default_dps_mult).round_dp(4));
            let growth_mult = custom
                .map(|s| Decimal::ONE + (s.growth_rate_pct / dec!(100)))
                .unwrap_or(Decimal::ONE);
            let annual_dps_net = (annual_dps_gross * net_ratio * growth_mult).round_dp(4);

            // Para ativos em carteira, multiplica pela quantidade; em watchlist projeta por 1 cota.
            let calc_qty = if is_watchlist { Decimal::ONE } else { qty };
            let basis_price = item.position.average_price.unwrap_or(last_price);

            let projected_cap_gain = ((target_price - basis_price) * calc_qty).round_dp(2);
            let projected_cap_gain_pct = if basis_price > Decimal::ZERO {
                ((target_price - basis_price) / basis_price)
                    .to_f64()
                    .map(|v| (v * 10_000.0).round() / 100.0)
            } else {
                None
            };
            let annual_income_gross = (annual_dps_gross * growth_mult * calc_qty).round_dp(2);
            let annual_income_net = (annual_dps_net * calc_qty).round_dp(2);
            let period_income_net = (annual_income_net * years).round_dp(2);
            let total_return = (projected_cap_gain + period_income_net).round_dp(2);

            let projected_yoc_pct = if !is_watchlist && basis_price > Decimal::ZERO {
                (annual_dps_net / basis_price)
                    .to_f64()
                    .map(|v| (v * 10_000.0).round() / 100.0)
            } else {
                None
            };
            let projected_dy_pct = if last_price > Decimal::ZERO {
                (annual_dps_net / last_price)
                    .to_f64()
                    .map(|v| (v * 10_000.0).round() / 100.0)
            } else {
                None
            };

            if name == "Base" && !is_watchlist {
                projected_annual_income_base_net += annual_income_net;
                projected_period_cap_gain_base += projected_cap_gain;
                projected_period_income_base_net += period_income_net;
            }

            scenarios.push(ScenarioProjection {
                scenario_name: name.to_string(),
                target_price,
                projected_capital_gain: projected_cap_gain,
                projected_capital_gain_pct: projected_cap_gain_pct,
                projected_annual_income_gross: annual_income_gross,
                projected_annual_income_net: annual_income_net,
                projected_period_income_net: period_income_net,
                projected_total_return: total_return,
                projected_yoc_pct,
                projected_dy_pct,
            });
        }

        // Calendário mensal estimado (baseado nos meses históricos ex_date da carteira)
        if !is_watchlist && ttm.ttm_net_per_share > Decimal::ZERO {
            let div_ratio = ttm.ttm_dividends_net_per_share / ttm.ttm_net_per_share;
            let jcp_ratio = ttm.ttm_jcp_net_per_share / ttm.ttm_net_per_share;
            let fii_ratio = ttm.ttm_fii_net_per_share / ttm.ttm_net_per_share;
            for (idx, val) in ttm.monthly_distribution_net.iter().enumerate() {
                let total_m = *val * qty;
                monthly_div[idx] += (total_m * div_ratio).round_dp(2);
                monthly_jcp[idx] += (total_m * jcp_ratio).round_dp(2);
                monthly_fii[idx] += (total_m * fii_ratio).round_dp(2);
            }
        }

        rows.push(AssetProjectionRow {
            asset_id: item.asset.id,
            ticker: item.asset.ticker.to_string(),
            name: item.asset.name.clone(),
            asset_type: item.asset.asset_type.as_str().to_string(),
            quantity: qty,
            average_price: item.position.average_price,
            last_price,
            ttm_dps_gross: ttm.ttm_gross_per_share,
            ttm_dps_net: ttm.ttm_net_per_share,
            ttm_dividends_pct: (div_share_pct * 100.0).round() / 100.0,
            ttm_jcp_pct: (jcp_share_pct * 100.0).round() / 100.0,
            is_watchlist,
            scenarios,
        });
    }

    let monthly_calendar = (0..12)
        .map(|i| MonthlyIncomePoint {
            month: (i + 1) as u32,
            label: MONTH_LABELS[i].to_string(),
            dividends_net: monthly_div[i],
            jcp_net: monthly_jcp[i],
            fii_income_net: monthly_fii[i],
            total_net: monthly_div[i] + monthly_jcp[i] + monthly_fii[i],
        })
        .collect();

    PortfolioProjectionReport {
        horizon_months,
        total_invested: total_invested.round_dp(2),
        total_market_value: total_market_value.round_dp(2),
        total_unrealized_pnl: total_unrealized_pnl.round_dp(2),
        total_realized_pnl: total_realized_pnl.round_dp(2),
        total_accrued_dividends_net: total_accrued_div_net.round_dp(2),
        projected_annual_income_base_net: projected_annual_income_base_net.round_dp(2),
        projected_monthly_avg_base_net: (projected_annual_income_base_net / dec!(12)).round_dp(2),
        projected_period_capital_gain_base: projected_period_cap_gain_base.round_dp(2),
        projected_period_total_return_base: (projected_period_cap_gain_base
            + projected_period_income_base_net)
            .round_dp(2),
        monthly_calendar,
        assets: rows,
    }
}

pub fn simulate_buy(
    ticker: &str,
    simulated_qty: Decimal,
    simulated_price: Decimal,
    events: &[CorporateEvent],
    current_portfolio_value: Decimal,
) -> SimulationResult {
    let ttm = summarize_ttm_income(events, today_utc());
    let cost = (simulated_qty * simulated_price).round_dp(2);
    let annual_net = (ttm.ttm_net_per_share * simulated_qty).round_dp(2);
    let monthly_net = (annual_net / dec!(12)).round_dp(2);
    let dy = if simulated_price > Decimal::ZERO {
        (ttm.ttm_net_per_share / simulated_price)
            .to_f64()
            .map(|v| (v * 10_000.0).round() / 100.0)
    } else {
        None
    };
    let new_total = current_portfolio_value + cost;
    let weight = if new_total > Decimal::ZERO {
        (cost / new_total)
            .to_f64()
            .map(|v| (v * 10_000.0).round() / 100.0)
    } else {
        None
    };

    SimulationResult {
        ticker: ticker.to_string(),
        simulated_quantity: simulated_qty,
        simulated_price,
        simulated_cost: cost,
        estimated_annual_income_net: annual_net,
        estimated_monthly_income_net: monthly_net,
        estimated_dy_pct: dy,
        new_portfolio_weight_pct: weight,
    }
}
