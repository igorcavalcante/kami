use serde::{Deserialize, Serialize};

use crate::domain::ticker::B3Ticker;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum AssetType {
    Stock,
    Fii,
    Etf,
    Bdr,
}

impl AssetType {
    pub fn as_str(&self) -> &'static str {
        match self {
            Self::Stock => "STOCK",
            Self::Fii => "FII",
            Self::Etf => "ETF",
            Self::Bdr => "BDR",
        }
    }

    pub fn from_db(s: &str) -> Self {
        match s {
            "FII" => Self::Fii,
            "ETF" => Self::Etf,
            "BDR" => Self::Bdr,
            _ => Self::Stock,
        }
    }

    /// Infere o tipo de ativo B3 quando não informado explicitamente.
    pub fn infer_from_ticker(ticker: &B3Ticker) -> Self {
        let s = ticker.as_str();
        if s.ends_with("34") || s.ends_with("35") || s.ends_with("32") || s.ends_with("33") {
            Self::Bdr
        } else if s.ends_with("11") {
            // Na B3, final 11 costuma ser FII, ETF ou Unit (usuário pode ajustar no cadastro).
            Self::Fii
        } else {
            Self::Stock
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Asset {
    pub id: i64,
    pub ticker: B3Ticker,
    pub name: String,
    pub asset_type: AssetType,
    pub sector: Option<String>,
    pub currency: String,
    pub is_active: bool,
    pub created_at: String,
    pub updated_at: String,
}
