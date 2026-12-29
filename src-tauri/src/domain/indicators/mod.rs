pub mod bollinger;
pub mod macd;
pub mod moving_averages;
pub mod patterns;
pub mod rsi;
pub mod volume;

use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndicatorPoint {
    pub time: i64,
    pub value: f64,
}
