use chrono::{Datelike, NaiveDate, Utc};
use rust_decimal::Decimal;

use crate::domain::entities::market::{CorporateEvent, CorporateEventType};

#[derive(Debug, Clone, Default)]
pub struct TrailingIncomeSummary {
    pub ttm_gross_per_share: Decimal,
    pub ttm_net_per_share: Decimal,
    pub ttm_dividends_net_per_share: Decimal,
    pub ttm_jcp_net_per_share: Decimal,
    pub ttm_fii_net_per_share: Decimal,
    pub monthly_distribution_net: [Decimal; 12],
}

/// Resume proventos recorrentes por cota nos últimos 12 meses a partir de `as_of`.
pub fn summarize_ttm_income(events: &[CorporateEvent], as_of: NaiveDate) -> TrailingIncomeSummary {
    let cutoff = as_of
        .checked_sub_months(chrono::Months::new(12))
        .unwrap_or(as_of);
    let mut summary = TrailingIncomeSummary::default();

    for ev in events {
        if !ev.event_type.is_cash_income() || !ev.is_recurring {
            continue;
        }
        if ev.ex_date < cutoff || ev.ex_date > as_of {
            continue;
        }
        let gross = ev.amount_per_share.max(Decimal::ZERO);
        let net = gross * (Decimal::ONE - ev.tax_rate.max(Decimal::ZERO));
        summary.ttm_gross_per_share += gross;
        summary.ttm_net_per_share += net;

        match ev.event_type {
            CorporateEventType::Dividend => summary.ttm_dividends_net_per_share += net,
            CorporateEventType::Jcp => summary.ttm_jcp_net_per_share += net,
            CorporateEventType::FiiIncome => summary.ttm_fii_net_per_share += net,
            _ => {}
        }

        let month_idx = ev.ex_date.month0() as usize;
        if month_idx < 12 {
            summary.monthly_distribution_net[month_idx] += net;
        }
    }

    summary.ttm_gross_per_share = summary.ttm_gross_per_share.round_dp(6);
    summary.ttm_net_per_share = summary.ttm_net_per_share.round_dp(6);
    summary
}

pub fn today_utc() -> NaiveDate {
    Utc::now().date_naive()
}
