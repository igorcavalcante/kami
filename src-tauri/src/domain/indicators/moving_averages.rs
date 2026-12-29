use crate::domain::entities::market::Candle;
use crate::domain::indicators::IndicatorPoint;

/// Média Móvel Simples (SMA) sobre fechamento.
pub fn sma(candles: &[Candle], period: usize) -> Vec<IndicatorPoint> {
    if period == 0 || candles.len() < period {
        return Vec::new();
    }
    let mut out = Vec::with_capacity(candles.len() - period + 1);
    let mut window_sum: f64 = candles[..period].iter().map(|c| c.close).sum();
    out.push(IndicatorPoint {
        time: candles[period - 1].timestamp,
        value: round4(window_sum / period as f64),
    });

    for i in period..candles.len() {
        window_sum += candles[i].close - candles[i - period].close;
        out.push(IndicatorPoint {
            time: candles[i].timestamp,
            value: round4(window_sum / period as f64),
        });
    }
    out
}

/// Média Móvel Exponencial (EMA) com seed = SMA(period).
pub fn ema_values(values: &[f64], period: usize) -> Vec<Option<f64>> {
    let mut out = vec![None; values.len()];
    if period == 0 || values.len() < period {
        return out;
    }
    let k = 2.0 / (period as f64 + 1.0);
    let seed: f64 = values[..period].iter().sum::<f64>() / period as f64;
    out[period - 1] = Some(seed);
    let mut prev = seed;

    for i in period..values.len() {
        let current = values[i] * k + prev * (1.0 - k);
        out[i] = Some(current);
        prev = current;
    }
    out
}

pub fn ema(candles: &[Candle], period: usize) -> Vec<IndicatorPoint> {
    let closes: Vec<f64> = candles.iter().map(|c| c.close).collect();
    ema_values(&closes, period)
        .into_iter()
        .enumerate()
        .filter_map(|(i, v)| {
            v.map(|val| IndicatorPoint {
                time: candles[i].timestamp,
                value: round4(val),
            })
        })
        .collect()
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk_candles(closes: &[f64]) -> Vec<Candle> {
        closes
            .iter()
            .enumerate()
            .map(|(i, &c)| Candle {
                timestamp: (i as i64 + 1) * 86_400,
                open: c,
                high: c,
                low: c,
                close: c,
                volume: 100.0,
                financial_volume: None,
                adj_close: None,
            })
            .collect()
    }

    #[test]
    fn computes_sma_accurately() {
        let c = mk_candles(&[1.0, 2.0, 3.0, 4.0, 5.0]);
        let res = sma(&c, 3);
        assert_eq!(res.len(), 3);
        assert!((res[0].value - 2.0).abs() < 1e-6);
        assert!((res[1].value - 3.0).abs() < 1e-6);
        assert!((res[2].value - 4.0).abs() < 1e-6);
    }

    #[test]
    fn computes_ema_with_sma_seed() {
        let c = mk_candles(&[10.0, 12.0, 14.0, 16.0]);
        let res = ema(&c, 3);
        // Seed SMA(3) = 12.0; k = 0.5; next = 16*0.5 + 12*0.5 = 14.0
        assert_eq!(res.len(), 2);
        assert!((res[0].value - 12.0).abs() < 1e-6);
        assert!((res[1].value - 14.0).abs() < 1e-6);
    }
}
