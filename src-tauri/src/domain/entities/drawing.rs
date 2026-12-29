use serde::{Deserialize, Serialize};

use crate::domain::entities::market::CandleInterval;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum DrawingToolType {
    Hline,
    Hzone,
    Trendline,
    Ray,
    Channel,
    FibRetrace,
    FreeLine,
}

impl DrawingToolType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Hline => "HLINE",
            Self::Hzone => "HZONE",
            Self::Trendline => "TRENDLINE",
            Self::Ray => "RAY",
            Self::Channel => "CHANNEL",
            Self::FibRetrace => "FIB_RETRACE",
            Self::FreeLine => "FREE_LINE",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "HZONE" => Self::Hzone,
            "TRENDLINE" => Self::Trendline,
            "RAY" => Self::Ray,
            "CHANNEL" => Self::Channel,
            "FIB_RETRACE" => Self::FibRetrace,
            "FREE_LINE" => Self::FreeLine,
            _ => Self::Hline,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AnchorPoint {
    pub time: i64,
    pub price: f64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct DrawingStyle {
    pub color: String,
    pub line_width: u8,
    pub line_style: String, // "solid" | "dashed" | "dotted"
    pub fill_color: Option<String>,
    pub show_labels: bool,
    pub show_extensions: Option<bool>,
}

impl Default for DrawingStyle {
    fn default() -> Self {
        Self {
            color: "#2962FF".to_string(),
            line_width: 2,
            line_style: "solid".to_string(),
            fill_color: None,
            show_labels: true,
            show_extensions: Some(false),
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChartDrawing {
    pub id: i64,
    pub asset_id: i64,
    pub interval: CandleInterval,
    pub snapshot_id: Option<i64>,
    pub tool_type: DrawingToolType,
    pub points: Vec<AnchorPoint>,
    pub style: DrawingStyle,
    pub label: Option<String>,
    pub visible: bool,
    pub locked: bool,
    pub created_at: String,
    pub updated_at: String,
}
