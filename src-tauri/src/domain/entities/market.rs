use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

use crate::domain::ticker::B3Ticker;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum ChartPeriod {
    #[serde(rename = "1D")]
    OneDay,
    #[serde(rename = "1W")]
    OneWeek,
    #[serde(rename = "1M")]
    OneMonth,
    #[serde(rename = "1A")]
    OneYear,
    #[serde(rename = "TOTAL")]
    Total,
}

impl ChartPeriod {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::OneDay => "1D",
            Self::OneWeek => "1W",
            Self::OneMonth => "1M",
            Self::OneYear => "1A",
            Self::Total => "TOTAL",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "1W" => Self::OneWeek,
            "1M" => Self::OneMonth,
            "1A" => Self::OneYear,
            "TOTAL" => Self::Total,
            _ => Self::OneDay,
        }
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
pub enum CandleInterval {
    #[serde(rename = "1d")]
    Daily,
    #[serde(rename = "1wk")]
    Weekly,
    #[serde(rename = "1mo")]
    Monthly,
}

impl CandleInterval {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Daily => "1d",
            Self::Weekly => "1wk",
            Self::Monthly => "1mo",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "1wk" => Self::Weekly,
            "1mo" => Self::Monthly,
            _ => Self::Daily,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Candle {
    pub timestamp: i64,
    pub open: f64,
    pub high: f64,
    pub low: f64,
    pub close: f64,
    pub volume: f64,
    pub financial_volume: Option<f64>,
    pub adj_close: Option<f64>,
}

impl Candle {
    pub fn effective_financial_volume(&self) -> f64 {
        self.financial_volume
            .unwrap_or_else(|| ((self.high + self.low + self.close) / 3.0) * self.volume)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum CorporateEventType {
    Dividend,
    Jcp,
    FiiIncome,
    Bonus,
    Split,
    ReverseSplit,
}

impl CorporateEventType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Dividend => "DIVIDEND",
            Self::Jcp => "JCP",
            Self::FiiIncome => "FII_INCOME",
            Self::Bonus => "BONUS",
            Self::Split => "SPLIT",
            Self::ReverseSplit => "REVERSE_SPLIT",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "JCP" => Self::Jcp,
            "FII_INCOME" => Self::FiiIncome,
            "BONUS" => Self::Bonus,
            "SPLIT" => Self::Split,
            "REVERSE_SPLIT" => Self::ReverseSplit,
            _ => Self::Dividend,
        }
    }

    pub fn is_cash_income(&self) -> bool {
        matches!(self, Self::Dividend | Self::Jcp | Self::FiiIncome)
    }

    pub fn is_split_like(&self) -> bool {
        matches!(self, Self::Split | Self::ReverseSplit)
    }

    pub fn default_tax_rate(&self) -> Decimal {
        match self {
            Self::Jcp => Decimal::new(15, 2), // 15% IR padrão pessoa física
            _ => Decimal::ZERO,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CorporateEvent {
    pub id: i64,
    pub asset_id: i64,
    pub event_type: CorporateEventType,
    pub ex_date: NaiveDate,
    pub pay_date: Option<NaiveDate>,
    pub amount_per_share: Decimal,
    pub split_factor: Option<Decimal>,
    pub tax_rate: Decimal,
    pub is_recurring: bool,
    pub source: String,
    pub is_manual_override: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MarketSeriesPayload {
    pub ticker: B3Ticker,
    pub name: Option<String>,
    pub interval: CandleInterval,
    pub candles: Vec<Candle>,
    pub events: Vec<NewCorporateEvent>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct NewCorporateEvent {
    pub event_type: CorporateEventType,
    pub ex_date: NaiveDate,
    pub pay_date: Option<NaiveDate>,
    pub amount_per_share: Decimal,
    pub split_factor: Option<Decimal>,
    pub tax_rate: Decimal,
    pub is_recurring: bool,
    pub source: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetQuote {
    pub ticker: B3Ticker,
    pub name: Option<String>,
    pub price: f64,
    pub previous_close: Option<f64>,
    pub currency: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SyncReport {
    pub asset_id: i64,
    pub ticker: String,
    pub candles_saved: usize,
    pub events_saved: usize,
    pub status: String,
}
