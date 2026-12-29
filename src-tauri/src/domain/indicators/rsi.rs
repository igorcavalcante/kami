use crate::domain::entities::market::Candle;
use crate::domain::indicators::IndicatorPoint;

/// IFR / RSI usando o método de suavização de Wilder (RMA/SMMA).
pub fn rsi(candles: &[Candle], period: usize) -> Vec<IndicatorPoint> {
    if period == 0 || candles.len() <= period {
        return Vec::new();
    }

    let mut gains = Vec::with_capacity(candles.len() - 1);
    let mut losses = Vec::with_capacity(candles.len() - 1);

    for i in 1..candles.len() {
        let delta = candles[i].close - candles[i - 1].close;
        if delta >= 0.0 {
            gains.push(delta);
            losses.push(0.0);
        } else {
            gains.push(0.0);
            losses.push(-delta);
        }
    }

    let mut avg_gain: f64 = gains[..period].iter().sum::<f64>() / period as f64;
    let mut avg_loss: f64 = losses[..period].iter().sum::<f64>() / period as f64;

    let mut out = Vec::with_capacity(candles.len() - period);
    out.push(IndicatorPoint {
        time: candles[period].timestamp,
        value: calc_rsi(avg_gain, avg_loss),
    });

    for i in period..gains.len() {
        avg_gain = (avg_gain * (period as f64 - 1.0) + gains[i]) / period as f64;
        avg_loss = (avg_loss * (period as f64 - 1.0) + losses[i]) / period as f64;
        out.push(IndicatorPoint {
            time: candles[i + 1].timestamp,
            value: calc_rsi(avg_gain, avg_loss),
        });
    }
    out
}

fn calc_rsi(avg_gain: f64, avg_loss: f64) -> f64 {
    let val = if avg_loss == 0.0 && avg_gain == 0.0 {
        50.0
    } else if avg_loss == 0.0 {
        100.0
    } else {
        let rs = avg_gain / avg_loss;
        100.0 - (100.0 / (1.0 + rs))
    };
    (val * 100.0).round() / 100.0
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mk(closes: &[f64]) -> Vec<Candle> {
        closes
            .iter()
            .enumerate()
            .map(|(i, &c)| Candle {
                timestamp: i as i64 * 86_400,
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
    fn rsi_handles_monotone_up_and_flat() {
        let up: Vec<f64> = (1..=20).map(|v| v as f64).collect();
        let res_up = rsi(&mk(&up), 14);
        assert!(!res_up.is_empty());
        assert_eq!(res_up[0].value, 100.0);

        let flat = vec![10.0; 20];
        let res_flat = rsi(&mk(&flat), 14);
        assert_eq!(res_flat[0].value, 50.0);
    }
}
