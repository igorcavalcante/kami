use std::collections::BTreeMap;

use chrono::{DateTime, Datelike, NaiveDate, TimeZone, Utc};
use rust_decimal::prelude::ToPrimitive;

use crate::domain::entities::market::{Candle, CandleInterval, CorporateEvent};

/// Ajusta velas OHLCV por splits e proventos preservando o formato relativo das velas
/// (mantendo padrões de candle íntegros e evitando gaps artificiais em data-ex).
pub fn adjust_candles(
    raw_candles: &[Candle],
    events: &[CorporateEvent],
    adjust_for_events: bool,
) -> Vec<Candle> {
    if raw_candles.is_empty() || !adjust_for_events {
        return raw_candles.to_vec();
    }

    // Fatores de split acumulados por data-ex (para ajuste do volume).
    let mut split_events: Vec<(NaiveDate, f64)> = events
        .iter()
        .filter(|e| e.event_type.is_split_like())
        .filter_map(|e| e.split_factor.and_then(|f| f.to_f64()).map(|f| (e.ex_date, f)))
        .filter(|(_, f)| *f > 0.0 && (*f - 1.0).abs() > 1e-9)
        .collect();
    split_events.sort_by_key(|(d, _)| *d);

    raw_candles
        .iter()
        .map(|c| {
            let candle_date = DateTime::<Utc>::from_timestamp(c.timestamp, 0)
                .map(|dt| dt.date_naive())
                .unwrap_or_else(|| NaiveDate::from_ymd_opt(1970, 1, 1).unwrap());

            // Multiplicador acumulado de splits posteriores à data do candle.
            let split_mult: f64 = split_events
                .iter()
                .filter(|(ex_date, _)| *ex_date > candle_date)
                .map(|(_, factor)| *factor)
                .product();
            let split_mult = if split_mult > 0.0 { split_mult } else { 1.0 };

            // Se o provedor forneceu `adj_close`, ele já captura splits + proventos.
            // Aplicamos a mesma razão ao Open/High/Low para manter velas proporcionais.
            let price_factor = if let Some(adj) = c.adj_close {
                if c.close > 0.0 && adj > 0.0 {
                    adj / c.close
                } else {
                    1.0 / split_mult
                }
            } else {
                1.0 / split_mult
            };

            let open = round4(c.open * price_factor);
            let high = round4(c.high * price_factor);
            let low = round4(c.low * price_factor);
            let close = round4(c.close * price_factor);
            let volume = c.volume * split_mult;

            Candle {
                timestamp: c.timestamp,
                open,
                high: high.max(open).max(close),
                low: low.min(open).min(close),
                close,
                volume,
                financial_volume: c.financial_volume, // Volume financeiro é invariante a splits
                adj_close: c.adj_close,
            }
        })
        .collect()
}

/// Agrega candles diários em velas semanais (segunda a domingo ISO) como fallback quando `1wk` estiver vazio.
pub fn aggregate_to_weekly(candles: &[Candle]) -> Vec<Candle> {
    let mut by_week: BTreeMap<(i32, u32), Vec<&Candle>> = BTreeMap::new();
    for c in candles {
        if let Some(dt) = DateTime::<Utc>::from_timestamp(c.timestamp, 0) {
            let iso = dt.iso_week();
            by_week.entry((iso.year(), iso.week())).or_default().push(c);
        }
    }

    by_week
        .into_iter()
        .filter_map(|(_, group)| aggregate_group(&group, group.first()?.timestamp))
        .collect()
}

/// Agrega candles diários em velas mensais (1º dia do mês UTC) como fallback quando `1mo` estiver vazio.
pub fn aggregate_to_monthly(candles: &[Candle]) -> Vec<Candle> {
    let mut by_month: BTreeMap<(i32, u32), Vec<&Candle>> = BTreeMap::new();
    for c in candles {
        if let Some(dt) = DateTime::<Utc>::from_timestamp(c.timestamp, 0) {
            by_month.entry((dt.year(), dt.month())).or_default().push(c);
        }
    }

    by_month
        .into_iter()
        .filter_map(|((year, month), group)| {
            let first_ts = group.first()?.timestamp;
            let ts = Utc
                .with_ymd_and_hms(year, month, 1, 0, 0, 0)
                .single()
                .map(|dt| dt.timestamp())
                .unwrap_or(first_ts);
            aggregate_group(&group, ts)
        })
        .collect()
}

/// Agrega candles mensais ou diários em velas anuais (uma barra por ano civil).
pub fn aggregate_to_yearly(candles: &[Candle]) -> Vec<Candle> {
    let mut by_year: BTreeMap<i32, Vec<&Candle>> = BTreeMap::new();
    for c in candles {
        if let Some(dt) = DateTime::<Utc>::from_timestamp(c.timestamp, 0) {
            by_year.entry(dt.year()).or_default().push(c);
        }
    }

    by_year
        .into_iter()
        .filter_map(|(year, group)| {
            let first_ts = group.first()?.timestamp;
            let ts = Utc
                .with_ymd_and_hms(year, 1, 1, 0, 0, 0)
                .single()
                .map(|dt| dt.timestamp())
                .unwrap_or(first_ts);
            aggregate_group(&group, ts)
        })
        .collect()
}

fn aggregate_group(group: &[&Candle], timestamp: i64) -> Option<Candle> {
    let first = group.first()?;
    let last = group.last()?;
    let high = group.iter().map(|c| c.high).fold(f64::NEG_INFINITY, f64::max);
    let low = group.iter().map(|c| c.low).fold(f64::INFINITY, f64::min);
    let volume: f64 = group.iter().map(|c| c.volume).sum();
    let fin_vol: f64 = group.iter().map(|c| c.effective_financial_volume()).sum();

    Some(Candle {
        timestamp,
        open: first.open,
        high,
        low,
        close: last.close,
        volume,
        financial_volume: Some(fin_vol),
        adj_close: last.adj_close,
    })
}

/// Seleciona e ajusta os candles do intervalo solicitado, usando agregação sobre a série diária
/// como fallback caso `1wk` ou `1mo` ainda não tenham sido sincronizados separadamente.
pub fn build_interval_candles(
    interval: CandleInterval,
    interval_candles: &[Candle],
    daily_fallback: &[Candle],
    events: &[CorporateEvent],
    adjusted: bool,
) -> Vec<Candle> {
    if !interval_candles.is_empty() {
        return adjust_candles(interval_candles, events, adjusted);
    }

    match interval {
        CandleInterval::Weekly if !daily_fallback.is_empty() => {
            let adj_daily = adjust_candles(daily_fallback, events, adjusted);
            aggregate_to_weekly(&adj_daily)
        }
        CandleInterval::Monthly if !daily_fallback.is_empty() => {
            let adj_daily = adjust_candles(daily_fallback, events, adjusted);
            aggregate_to_monthly(&adj_daily)
        }
        _ => Vec::new(),
    }
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::entities::market::CorporateEventType;
    use rust_decimal_macros::dec;

    #[test]
    fn adjusts_ohlc_and_volume_on_split() {
        let ts_before = Utc.with_ymd_and_hms(2025, 1, 10, 0, 0, 0).unwrap().timestamp();
        let ts_after = Utc.with_ymd_and_hms(2025, 6, 10, 0, 0, 0).unwrap().timestamp();
        let candles = vec![
            Candle { timestamp: ts_before, open: 40.0, high: 44.0, low: 38.0, close: 42.0, volume: 100.0, financial_volume: Some(4200.0), adj_close: Some(10.5) },
            Candle { timestamp: ts_after, open: 10.5, high: 11.0, low: 10.0, close: 10.8, volume: 400.0, financial_volume: Some(4320.0), adj_close: Some(10.8) },
        ];
        let events = vec![CorporateEvent {
            id: 1,
            asset_id: 1,
            event_type: CorporateEventType::Split,
            ex_date: NaiveDate::from_ymd_opt(2025, 5, 1).unwrap(),
            pay_date: None,
            amount_per_share: dec!(0),
            split_factor: Some(dec!(4)),
            tax_rate: dec!(0),
            is_recurring: false,
            source: "test".into(),
            is_manual_override: false,
        }];
        let adj = adjust_candles(&candles, &events, true);
        assert!((adj[0].close - 10.5).abs() < 1e-4);
        assert!((adj[0].open - 10.0).abs() < 1e-4);
        assert!((adj[0].volume - 400.0).abs() < 1e-4);
        assert_eq!(adj[0].financial_volume, Some(4200.0));
        assert!((adj[1].close - 10.8).abs() < 1e-4);
    }

    #[test]
    fn aggregates_candles_to_yearly() {
        let jan = Utc.with_ymd_and_hms(2024, 1, 1, 0, 0, 0).unwrap().timestamp();
        let dec_ = Utc.with_ymd_and_hms(2024, 12, 1, 0, 0, 0).unwrap().timestamp();
        let candles = vec![
            Candle { timestamp: jan, open: 10.0, high: 15.0, low: 9.0, close: 12.0, volume: 100.0, financial_volume: Some(1200.0), adj_close: Some(12.0) },
            Candle { timestamp: dec_, open: 12.0, high: 18.0, low: 11.0, close: 17.0, volume: 200.0, financial_volume: Some(3400.0), adj_close: Some(17.0) },
        ];
        let yearly = aggregate_to_yearly(&candles);
        assert_eq!(yearly.len(), 1);
        assert_eq!(yearly[0].open, 10.0);
        assert_eq!(yearly[0].high, 18.0);
        assert_eq!(yearly[0].low, 9.0);
        assert_eq!(yearly[0].close, 17.0);
        assert_eq!(yearly[0].volume, 300.0);
    }
}
