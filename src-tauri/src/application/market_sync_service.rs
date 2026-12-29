use std::sync::Arc;

use crate::application::portfolio_service::PortfolioService;
use crate::domain::entities::market::{CandleInterval, SyncReport};
use crate::domain::error::DomainError;
use crate::ports::market_data_port::{FetchRange, MarketDataPort};
use crate::ports::repositories::{AssetRepository, CandleRepository, CorporateEventRepository};

pub struct MarketSyncService {
    provider: Arc<dyn MarketDataPort>,
    assets: Arc<dyn AssetRepository>,
    candles: Arc<dyn CandleRepository>,
    events: Arc<dyn CorporateEventRepository>,
    portfolio_service: Arc<PortfolioService>,
}

impl MarketSyncService {
    pub fn new(
        provider: Arc<dyn MarketDataPort>,
        assets: Arc<dyn AssetRepository>,
        candles: Arc<dyn CandleRepository>,
        events: Arc<dyn CorporateEventRepository>,
        portfolio_service: Arc<PortfolioService>,
    ) -> Self {
        Self {
            provider,
            assets,
            candles,
            events,
            portfolio_service,
        }
    }

    fn default_range(interval: CandleInterval, full_history: bool) -> FetchRange {
        match interval {
            CandleInterval::FifteenMinutes => FetchRange::SixtyDays,
            CandleInterval::OneHour => FetchRange::SevenHundredThirtyDays,
            CandleInterval::Daily => {
                if full_history {
                    FetchRange::Max
                } else {
                    FetchRange::FiveYears
                }
            }
            CandleInterval::Weekly | CandleInterval::Monthly => FetchRange::Max,
        }
    }

    pub async fn sync_asset_interval(
        &self,
        asset_id: i64,
        interval: CandleInterval,
    ) -> Result<SyncReport, DomainError> {
        let asset = self.assets.get_asset(asset_id)?;
        let range = Self::default_range(interval, true);
        let payload = self
            .provider
            .fetch_series(&asset.ticker, interval, range)
            .await?;

        if let Some(ref new_name) = payload.name {
            if !new_name.trim().is_empty() && asset.name == asset.ticker.as_str() {
                let _ = self.assets.upsert_asset(
                    &asset.ticker,
                    new_name,
                    asset.asset_type,
                    asset.sector.as_deref(),
                );
            }
        }

        let candles_saved = self
            .candles
            .upsert_candles(asset.id, interval, &payload.candles)?;
        let mut events_saved = 0usize;
        if matches!(interval, CandleInterval::Daily | CandleInterval::Monthly)
            && !payload.events.is_empty()
        {
            events_saved = self
                .events
                .upsert_provider_events(asset.id, &payload.events)?;
            self.portfolio_service.recalculate_position(asset.id)?;
        }

        Ok(SyncReport {
            asset_id: asset.id,
            ticker: asset.ticker.to_string(),
            candles_saved,
            events_saved,
            status: format!(
                "Sincronizado {} via {}",
                interval.as_str(),
                self.provider.provider_name()
            ),
        })
    }

    pub async fn sync_asset(&self, asset_id: i64, full_history: bool) -> Result<SyncReport, DomainError> {
        let asset = self.assets.get_asset(asset_id)?;
        let mut candles_saved = 0usize;
        let mut events_saved = 0usize;
        let daily_range = Self::default_range(CandleInterval::Daily, full_history);

        // 1. Série diária + splits e proventos
        let daily_payload = self
            .provider
            .fetch_series(&asset.ticker, CandleInterval::Daily, daily_range)
            .await?;

        if let Some(ref new_name) = daily_payload.name {
            if !new_name.trim().is_empty() && asset.name == asset.ticker.as_str() {
                let _ = self.assets.upsert_asset(
                    &asset.ticker,
                    new_name,
                    asset.asset_type,
                    asset.sector.as_deref(),
                );
            }
        }
        candles_saved += self
            .candles
            .upsert_candles(asset.id, CandleInterval::Daily, &daily_payload.candles)?;
        events_saved += self
            .events
            .upsert_provider_events(asset.id, &daily_payload.events)?;

        // 2. Série semanal máxima (1wk)
        if let Ok(weekly) = self
            .provider
            .fetch_series(&asset.ticker, CandleInterval::Weekly, FetchRange::Max)
            .await
        {
            candles_saved += self
                .candles
                .upsert_candles(asset.id, CandleInterval::Weekly, &weekly.candles)?;
        }

        // 3. Série mensal máxima (1mo)
        if let Ok(monthly) = self
            .provider
            .fetch_series(&asset.ticker, CandleInterval::Monthly, FetchRange::Max)
            .await
        {
            candles_saved += self
                .candles
                .upsert_candles(asset.id, CandleInterval::Monthly, &monthly.candles)?;
            events_saved += self
                .events
                .upsert_provider_events(asset.id, &monthly.events)?;
        }

        // 4. Em sync completo do ativo, atualiza também séries intradiárias (1h e 15m)
        if full_history {
            if let Ok(hourly) = self
                .provider
                .fetch_series(
                    &asset.ticker,
                    CandleInterval::OneHour,
                    FetchRange::SevenHundredThirtyDays,
                )
                .await
            {
                candles_saved += self
                    .candles
                    .upsert_candles(asset.id, CandleInterval::OneHour, &hourly.candles)?;
            }
            if let Ok(m15) = self
                .provider
                .fetch_series(
                    &asset.ticker,
                    CandleInterval::FifteenMinutes,
                    FetchRange::SixtyDays,
                )
                .await
            {
                candles_saved += self.candles.upsert_candles(
                    asset.id,
                    CandleInterval::FifteenMinutes,
                    &m15.candles,
                )?;
            }
        }

        // 5. Recalcula posição de forma idempotente aplicando splits/proventos
        self.portfolio_service.recalculate_position(asset.id)?;

        Ok(SyncReport {
            asset_id: asset.id,
            ticker: asset.ticker.to_string(),
            candles_saved,
            events_saved,
            status: format!("Sincronizado via {}", self.provider.provider_name()),
        })
    }

    pub async fn sync_all(&self) -> Result<Vec<SyncReport>, DomainError> {
        let assets = self.assets.list_assets()?;
        let mut reports = Vec::with_capacity(assets.len());
        for asset in assets {
            match self.sync_asset(asset.id, false).await {
                Ok(report) => reports.push(report),
                Err(err) => reports.push(SyncReport {
                    asset_id: asset.id,
                    ticker: asset.ticker.to_string(),
                    candles_saved: 0,
                    events_saved: 0,
                    status: format!("Erro: {err}"),
                }),
            }
        }
        Ok(reports)
    }
}
