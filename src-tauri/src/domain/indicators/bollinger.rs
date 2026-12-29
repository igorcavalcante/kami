use serde::{Deserialize, Serialize};

use crate::domain::entities::market::Candle;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct BollingerPoint {
    pub time: i64,
    pub upper: f64,
    pub middle: f64,
    pub lower: f64,
}

/// Bandas de Bollinger (padrão period = 20, std_dev_mult = 2.0) com desvio padrão populacional.
pub fn bollinger_bands(candles: &[Candle], period: usize, std_dev_mult: f64) -> Vec<BollingerPoint> {
    if period == 0 || candles.len() < period {
        return Vec::new();
    }

    let mut out = Vec::with_capacity(candles.len() - period + 1);
    for i in (period - 1)..candles.len() {
        let slice = &candles[i + 1 - period..=i];
        let mean: f64 = slice.iter().map(|c| c.close).sum::<f64>() / period as f64;
        let variance: f64 = slice
            .iter()
            .map(|c| {
                let d = c.close - mean;
                d * d
            })
            .sum::<f64>()
            / period as f64;
        let std = variance.sqrt();
        out.push(BollingerPoint {
            time: candles[i].timestamp,
            upper: round4(mean + std_dev_mult * std),
            middle: round4(mean),
            lower: round4(mean - std_dev_mult * std),
        });
    }
    out
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn bollinger_on_constant_series_collapses_to_mean() {
        let candles: Vec<Candle> = (0..25)
            .map(|i| Candle {
                timestamp: i * 86_400,
                open: 20.0,
                high: 20.0,
                low: 20.0,
                close: 20.0,
                volume: 100.0,
                financial_volume: None,
                adj_close: None,
            })
            .collect();
        let res = bollinger_bands(&candles, 20, 2.0);
        assert_eq!(res.len(), 6);
        assert_eq!(res[0].upper, 20.0);
        assert_eq!(res[0].middle, 20.0);
        assert_eq!(res[0].lower, 20.0);
    }
}
