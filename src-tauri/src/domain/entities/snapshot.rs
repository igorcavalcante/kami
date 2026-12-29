use serde::{Deserialize, Serialize};

use crate::domain::entities::drawing::ChartDrawing;
use crate::domain::entities::market::CandleInterval;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SnapshotDirection {
    Bullish,
    Bearish,
    Neutral,
}

impl SnapshotDirection {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Bullish => "BULLISH",
            Self::Bearish => "BEARISH",
            Self::Neutral => "NEUTRAL",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "BULLISH" => Self::Bullish,
            "BEARISH" => Self::Bearish,
            _ => Self::Neutral,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum SnapshotStatus {
    Open,
    Hit,
    Invalidated,
    Expired,
}

impl SnapshotStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Open => "OPEN",
            Self::Hit => "HIT",
            Self::Invalidated => "INVALIDATED",
            Self::Expired => "EXPIRED",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "HIT" => Self::Hit,
            "INVALIDATED" => Self::Invalidated,
            "EXPIRED" => Self::Expired,
            _ => Self::Open,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChartSnapshot {
    pub id: i64,
    pub asset_id: i64,
    pub ticker: String,
    pub interval: CandleInterval,
    pub title: String,
    pub thesis: String,
    pub direction: SnapshotDirection,
    pub ref_price: f64,
    pub target_price: Option<f64>,
    pub stop_price: Option<f64>,
    pub visible_from: Option<i64>,
    pub visible_to: Option<i64>,
    pub indicators_state_json: String,
    pub outcome_status: SnapshotStatus,
    pub outcome_price: Option<f64>,
    pub evaluated_at: Option<String>,
    pub preview_image_path: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotDetail {
    pub snapshot: ChartSnapshot,
    pub drawings: Vec<ChartDrawing>,
    pub preview_base64: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SnapshotEvaluation {
    pub snapshot: ChartSnapshot,
    pub current_price: Option<f64>,
    pub change_pct: Option<f64>,
    pub max_favorable_excursion_pct: Option<f64>,
    pub max_adverse_excursion_pct: Option<f64>,
    pub target_touched: bool,
    pub stop_touched: bool,
}
