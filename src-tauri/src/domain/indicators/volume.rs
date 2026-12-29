use serde::{Deserialize, Serialize};

use crate::domain::entities::market::Candle;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VolumeProfileBin {
    pub price_low: f64,
    pub price_high: f64,
    pub price_mid: f64,
    pub up_volume: f64,
    pub down_volume: f64,
    pub total_volume: f64,
    pub is_value_area: bool,
    pub is_poc: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct VolumeProfileResult {
    pub bins: Vec<VolumeProfileBin>,
    pub poc_price: Option<f64>,
    pub vah_price: Option<f64>,
    pub val_price: Option<f64>,
    pub total_volume: f64,
    pub price_min: f64,
    pub price_max: f64,
}

/// Calcula o Volume Profile (VPVR) sobre um conjunto de candles visíveis.
/// Distribui o volume de cada candle proporcionalmente entre os bins intersectados por [low, high].
pub fn calculate_volume_profile(
    candles: &[Candle],
    num_bins: usize,
    use_financial_volume: bool,
    value_area_pct: f64,
) -> VolumeProfileResult {
    let n = num_bins.clamp(4, 120);
    if candles.is_empty() {
        return VolumeProfileResult {
            bins: Vec::new(),
            poc_price: None,
            vah_price: None,
            val_price: None,
            total_volume: 0.0,
            price_min: 0.0,
            price_max: 0.0,
        };
    }

    let min_price = candles.iter().map(|c| c.low).fold(f64::INFINITY, f64::min);
    let max_price = candles
        .iter()
        .map(|c| c.high)
        .fold(f64::NEG_INFINITY, f64::max);

    let span = (max_price - min_price).max(1e-6);
    let step = span / n as f64;

    let mut bins: Vec<VolumeProfileBin> = (0..n)
        .map(|i| {
            let low = min_price + step * i as f64;
            let high = if i == n - 1 {
                max_price
            } else {
                low + step
            };
            VolumeProfileBin {
                price_low: round4(low),
                price_high: round4(high),
                price_mid: round4((low + high) / 2.0),
                up_volume: 0.0,
                down_volume: 0.0,
                total_volume: 0.0,
                is_value_area: false,
                is_poc: false,
            }
        })
        .collect();

    let mut total_volume = 0.0;

    for c in candles {
        let vol = if use_financial_volume {
            c.effective_financial_volume()
        } else {
            c.volume
        };
        if vol <= 0.0 {
            continue;
        }
        total_volume += vol;
        let is_up = c.close >= c.open;
        let candle_span = (c.high - c.low).max(0.0);

        if candle_span < 1e-9 {
            let idx = (((c.close - min_price) / step).floor() as usize).min(n - 1);
            if is_up {
                bins[idx].up_volume += vol;
            } else {
                bins[idx].down_volume += vol;
            }
            bins[idx].total_volume += vol;
            continue;
        }

        let start_idx = (((c.low - min_price) / step).floor() as usize).min(n - 1);
        let end_idx = (((c.high - min_price) / step).floor() as usize).min(n - 1);

        for bin in bins.iter_mut().take(end_idx + 1).skip(start_idx) {
            let overlap = (c.high.min(bin.price_high) - c.low.max(bin.price_low)).max(0.0);
            let frac = overlap / candle_span;
            let share = vol * frac;
            if is_up {
                bin.up_volume += share;
            } else {
                bin.down_volume += share;
            }
            bin.total_volume += share;
        }
    }

    if total_volume <= 0.0 {
        return VolumeProfileResult {
            bins,
            poc_price: None,
            vah_price: None,
            val_price: None,
            total_volume: 0.0,
            price_min: round4(min_price),
            price_max: round4(max_price),
        };
    }

    // Ponto de Controle (POC)
    let poc_idx = bins
        .iter()
        .enumerate()
        .max_by(|a, b| {
            a.1.total_volume
                .partial_cmp(&b.1.total_volume)
                .unwrap_or(std::cmp::Ordering::Equal)
        })
        .map(|(i, _)| i)
        .unwrap_or(0);
    bins[poc_idx].is_poc = true;
    bins[poc_idx].is_value_area = true;

    // Expansão da Value Area (70% do volume) a partir do POC
    let target_vol = total_volume * value_area_pct.clamp(0.1, 1.0);
    let mut covered = bins[poc_idx].total_volume;
    let mut low_idx = poc_idx;
    let mut high_idx = poc_idx;

    while covered < target_vol && (low_idx > 0 || high_idx < n - 1) {
        let next_up = if high_idx < n - 1 {
            bins[high_idx + 1].total_volume
        } else {
            -1.0
        };
        let next_down = if low_idx > 0 {
            bins[low_idx - 1].total_volume
        } else {
            -1.0
        };
        if next_up >= next_down && high_idx < n - 1 {
            high_idx += 1;
            bins[high_idx].is_value_area = true;
            covered += bins[high_idx].total_volume;
        } else if low_idx > 0 {
            low_idx -= 1;
            bins[low_idx].is_value_area = true;
            covered += bins[low_idx].total_volume;
        } else {
            break;
        }
    }

    VolumeProfileResult {
        poc_price: Some(bins[poc_idx].price_mid),
        vah_price: Some(bins[high_idx].price_high),
        val_price: Some(bins[low_idx].price_low),
        total_volume: round4(total_volume),
        price_min: round4(min_price),
        price_max: round4(max_price),
        bins,
    }
}

fn round4(v: f64) -> f64 {
    (v * 10_000.0).round() / 10_000.0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn volume_profile_preserves_total_volume_and_value_area() {
        let candles = vec![
            Candle { timestamp: 1, open: 10.0, high: 12.0, low: 10.0, close: 11.5, volume: 100.0, financial_volume: None, adj_close: None },
            Candle { timestamp: 2, open: 11.0, high: 11.5, low: 10.5, close: 11.2, volume: 500.0, financial_volume: None, adj_close: None },
            Candle { timestamp: 3, open: 12.0, high: 14.0, low: 12.0, close: 13.0, volume: 100.0, financial_volume: None, adj_close: None },
        ];
        let vp = calculate_volume_profile(&candles, 10, false, 0.70);
        let sum: f64 = vp.bins.iter().map(|b| b.total_volume).sum();
        assert!((sum - 700.0).abs() < 1e-2);
        let va_sum: f64 = vp.bins.iter().filter(|b| b.is_value_area).map(|b| b.total_volume).sum();
        assert!(va_sum >= 700.0 * 0.70 - 1e-2);
        assert!(vp.poc_price.unwrap() >= 10.5 && vp.poc_price.unwrap() <= 11.6);
    }
}
