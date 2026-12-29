use async_trait::async_trait;

use crate::domain::entities::market::{AssetQuote, CandleInterval, MarketSeriesPayload};
use crate::domain::error::DomainError;
use crate::domain::ticker::B3Ticker;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum FetchRange {
    SixtyDays,
    SevenHundredThirtyDays,
    TwoYears,
    FiveYears,
    TenYears,
    Max,
}

/// Port de saída para fontes externas de dados de mercado (B3).
#[async_trait]
pub trait MarketDataPort: Send + Sync {
    fn provider_name(&self) -> &'static str;

    async fn fetch_series(
        &self,
        ticker: &B3Ticker,
        interval: CandleInterval,
        range: FetchRange,
    ) -> Result<MarketSeriesPayload, DomainError>;

    async fn fetch_quote(&self, ticker: &B3Ticker) -> Result<AssetQuote, DomainError>;
}
