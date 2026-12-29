use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use crate::domain::entities::asset::Asset;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum TransactionType {
    Baseline,
    Buy,
    Sell,
}

impl TransactionType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Baseline => "BASELINE",
            Self::Buy => "BUY",
            Self::Sell => "SELL",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "BUY" => Self::Buy,
            "SELL" => Self::Sell,
            _ => Self::Baseline,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortfolioTransaction {
    pub id: i64,
    pub asset_id: i64,
    pub tx_type: TransactionType,
    pub trade_date: NaiveDate,
    pub quantity: Decimal,
    pub unit_price: Option<Decimal>,
    pub fees: Decimal,
    pub notes: Option<String>,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PositionState {
    pub asset_id: i64,
    pub quantity: Decimal,
    pub average_price: Option<Decimal>,
    pub cost_basis: Decimal,
    pub realized_pnl: Decimal,
    pub accrued_dividends_net: Decimal,
    pub adjusted_average_price: Option<Decimal>,
    pub fractional_remainder: Decimal,
    pub first_position_date: Option<NaiveDate>,
    pub notes: Option<String>,
}

impl PositionState {
    pub fn empty(asset_id: i64) -> Self {
        Self {
            asset_id,
            quantity: Decimal::ZERO,
            average_price: None,
            cost_basis: Decimal::ZERO,
            realized_pnl: Decimal::ZERO,
            accrued_dividends_net: Decimal::ZERO,
            adjusted_average_price: None,
            fractional_remainder: Decimal::ZERO,
            first_position_date: None,
            notes: None,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortfolioRow {
    pub asset: Asset,
    pub position: PositionState,
    pub last_price: Option<f64>,
    pub day_change_pct: Option<f64>,
    pub market_value: Decimal,
    pub unrealized_pnl: Decimal,
    pub unrealized_pnl_pct: Option<f64>,
    pub total_return: Decimal,
    pub weight_pct: Option<f64>,
    pub dy_12m_pct: Option<f64>,
    pub yoc_12m_pct: Option<f64>,
    pub open_snapshots_count: i64,
    pub latest_pattern: Option<String>,
}
