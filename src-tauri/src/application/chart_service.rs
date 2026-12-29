use std::sync::Arc;

use serde::{Deserialize, Serialize};

use crate::domain::entities::drawing::ChartDrawing;
use crate::domain::entities::market::{Candle, CandleInterval, CorporateEvent};
use crate::domain::error::DomainError;
use crate::domain::indicators::bollinger::{bollinger_bands, BollingerPoint};
use crate::domain::indicators::macd::{macd, MacdPoint};
use crate::domain::indicators::moving_averages::{ema, sma};
use crate::domain::indicators::patterns::{detect_patterns, CandlePatternHit};
use crate::domain::indicators::rsi::rsi;
use crate::domain::indicators::volume::{calculate_volume_profile, VolumeProfileResult};
use crate::domain::indicators::IndicatorPoint;
use crate::domain::services::price_adjuster::build_interval_candles;
use crate::ports::repositories::{
    AssetRepository, CandleRepository, CorporateEventRepository, DrawingRepository,
    UpsertDrawingRecord,
};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct IndicatorParams {
    pub ema_fast: usize,
    pub ema_slow: usize,
    pub sma_long: usize,
    pub rsi_period: usize,
    pub macd_fast: usize,
    pub macd_slow: usize,
    pub macd_signal: usize,
    pub bb_period: usize,
    pub bb_std_dev: f64,
}

impl Default for IndicatorParams {
    fn default() -> Self {
        Self {
            ema_fast: 9,
            ema_slow: 21,
            sma_long: 200,
            rsi_period: 14,
            macd_fast: 12,
            macd_slow: 26,
            macd_signal: 9,
            bb_period: 20,
            bb_std_dev: 2.0,
        }
    }
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ChartPayload {
    pub asset_id: i64,
    pub ticker: String,
    pub name: String,
    pub interval: CandleInterval,
    pub adjusted: bool,
    pub candles: Vec<Candle>,
    pub ema_fast: Vec<IndicatorPoint>,
    pub ema_slow: Vec<IndicatorPoint>,
    pub sma_long: Vec<IndicatorPoint>,
    pub rsi: Vec<IndicatorPoint>,
    pub macd: Vec<MacdPoint>,
    pub bollinger: Vec<BollingerPoint>,
    pub patterns: Vec<CandlePatternHit>,
    pub events: Vec<CorporateEvent>,
}

pub struct ChartService {
    assets: Arc<dyn AssetRepository>,
    candles: Arc<dyn CandleRepository>,
    events: Arc<dyn CorporateEventRepository>,
    drawings: Arc<dyn DrawingRepository>,
}

impl ChartService {
    pub fn new(
        assets: Arc<dyn AssetRepository>,
        candles: Arc<dyn CandleRepository>,
        events: Arc<dyn CorporateEventRepository>,
        drawings: Arc<dyn DrawingRepository>,
    ) -> Self {
        Self {
            assets,
            candles,
            events,
            drawings,
        }
    }

    fn load_adjusted_candles(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        events: &[CorporateEvent],
        adjusted: bool,
    ) -> Result<Vec<Candle>, DomainError> {
        let primary = self.candles.list_candles(asset_id, interval)?;
        let daily_fallback = if primary.is_empty()
            && matches!(interval, CandleInterval::Weekly | CandleInterval::Monthly)
        {
            self.candles.list_candles(asset_id, CandleInterval::Daily)?
        } else {
            Vec::new()
        };
        Ok(build_interval_candles(
            interval,
            &primary,
            &daily_fallback,
            events,
            adjusted,
        ))
    }

    pub fn get_chart_payload(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        adjusted: bool,
        params: Option<IndicatorParams>,
    ) -> Result<ChartPayload, DomainError> {
        let asset = self.assets.get_asset(asset_id)?;
        let events = self.events.list_events(asset_id)?;
        let cfg = params.unwrap_or_default();
        let candles = self.load_adjusted_candles(asset_id, interval, &events, adjusted)?;

        let ema_fast = ema(&candles, cfg.ema_fast);
        let ema_slow = ema(&candles, cfg.ema_slow);
        let sma_long = sma(&candles, cfg.sma_long);
        let rsi_series = rsi(&candles, cfg.rsi_period);
        let macd_series = macd(&candles, cfg.macd_fast, cfg.macd_slow, cfg.macd_signal);
        let bollinger = bollinger_bands(&candles, cfg.bb_period, cfg.bb_std_dev);
        let patterns = detect_patterns(&candles);

        Ok(ChartPayload {
            asset_id: asset.id,
            ticker: asset.ticker.to_string(),
            name: asset.name,
            interval,
            adjusted,
            candles,
            ema_fast,
            ema_slow,
            sma_long,
            rsi: rsi_series,
            macd: macd_series,
            bollinger,
            patterns,
            events,
        })
    }

    pub fn get_volume_profile(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        adjusted: bool,
        from_ts: Option<i64>,
        to_ts: Option<i64>,
        num_bins: usize,
        use_financial_volume: bool,
    ) -> Result<VolumeProfileResult, DomainError> {
        let events = self.events.list_events(asset_id)?;
        let candles = self.load_adjusted_candles(asset_id, interval, &events, adjusted)?;

        let visible: Vec<Candle> = candles
            .into_iter()
            .filter(|c| from_ts.is_none_or(|f| c.timestamp >= f) && to_ts.is_none_or(|t| c.timestamp <= t))
            .collect();

        Ok(calculate_volume_profile(&visible, num_bins, use_financial_volume, 0.70))
    }

    pub fn list_drawings(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        snapshot_id: Option<i64>,
    ) -> Result<Vec<ChartDrawing>, DomainError> {
        self.drawings.list_drawings(asset_id, interval, snapshot_id)
    }

    pub fn save_drawing(&self, record: UpsertDrawingRecord) -> Result<ChartDrawing, DomainError> {
        self.drawings.save_drawing(&record)
    }

    pub fn delete_drawing(&self, drawing_id: i64) -> Result<(), DomainError> {
        self.drawings.delete_drawing(drawing_id)
    }
}
