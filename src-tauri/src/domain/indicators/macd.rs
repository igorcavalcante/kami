use serde::{Deserialize, Serialize};

use crate::domain::entities::market::Candle;
use crate::domain::indicators::moving_averages::ema_values;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MacdPoint {
    pub time: i64,
    pub macd: f64,
    pub signal: Option<f64>,
    pub histogram: Option<f64>,
}

/// MACD configurável (padrão clássico 12, 26, 9).
pub fn macd(candles: &[Candle], fast: usize, slow: usize, signal_period: usize) -> Vec<MacdPoint> {
    if fast == 0 || slow == 0 || signal_period == 0 || fast >= slow || candles.len() < slow {
        return Vec::new();
    }

    let closes: Vec<f64> = candles.iter().map(|c| c.close).collect();
    let fast_ema = ema_values(&closes, fast);
    let slow_ema = ema_values(&closes, slow);

    let mut macd_indices = Vec::new();
    let mut macd_series = Vec::new();

    for i in 0..candles.len() {
        if let (Some(f), Some(s)) = (fast_ema[i], slow_ema[i]) {
            macd_indices.push(i);
            macd_series.push(f - s);
        }
    }

    let signal_series = ema_values(&macd_series, signal_period);

    macd_indices
        .into_iter()
        .enumerate()
        .map(|(j, candle_idx)| {
            let m = macd_series[j];
            let sig = signal_series[j];
            let hist = sig.map(|s| m - s);
            MacdPoint {
                time: candles[candle_idx].timestamp,
                macd: round4(m),
                signal: sig.map(round4),
                histogram: hist.map(round4),
            }
        })
        .collect()
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn macd_12_26_9_produces_line_signal_and_histogram() {
        let candles: Vec<Candle> = (0..60)
            .map(|i| {
                let c = 10.0 + (i as f64) * 0.25 + ((i as f64) * 0.5).sin();
                Candle {
                    timestamp: i as i64 * 86_400,
                    open: c,
                    high: c,
                    low: c,
                    close: c,
                    volume: 100.0,
                    financial_volume: None,
                    adj_close: None,
                }
            })
            .collect();

        let res = macd(&candles, 12, 26, 9);
        assert_eq!(res.len(), 60 - 26 + 1);
        assert!(res.iter().take(8).all(|p| p.signal.is_none()));
        let last = res.last().unwrap();
        let sig = last.signal.unwrap();
        let hist = last.histogram.unwrap();
        assert!((hist - (last.macd - sig)).abs() < 1e-3);
    }
}
