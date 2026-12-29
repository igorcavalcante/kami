use chrono::NaiveDate;
use rust_decimal::Decimal;

use crate::domain::entities::asset::{Asset, AssetType};
use crate::domain::entities::drawing::{ChartDrawing, DrawingStyle, DrawingToolType, AnchorPoint};
use crate::domain::entities::market::{
    Candle, CandleInterval, CorporateEvent, CorporateEventType, NewCorporateEvent,
};
use crate::domain::entities::portfolio::{PortfolioTransaction, PositionState, TransactionType};
use crate::domain::entities::projection::ProfitScenario;
use crate::domain::entities::snapshot::{ChartSnapshot, SnapshotDirection, SnapshotStatus};
use crate::domain::error::DomainError;
use crate::domain::ticker::B3Ticker;

#[derive(Debug, Clone)]
pub struct NewTransactionRecord {
    pub asset_id: i64,
    pub tx_type: TransactionType,
    pub trade_date: NaiveDate,
    pub quantity: Decimal,
    pub unit_price: Option<Decimal>,
    pub fees: Decimal,
    pub notes: Option<String>,
}

#[derive(Debug, Clone)]
pub struct UpsertDrawingRecord {
    pub id: Option<i64>,
    pub asset_id: i64,
    pub interval: CandleInterval,
    pub snapshot_id: Option<i64>,
    pub tool_type: DrawingToolType,
    pub points: Vec<AnchorPoint>,
    pub style: DrawingStyle,
    pub label: Option<String>,
    pub visible: bool,
    pub locked: bool,
}

#[derive(Debug, Clone)]
pub struct NewSnapshotRecord {
    pub asset_id: i64,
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
    pub preview_image_path: Option<String>,
}

#[derive(Debug, Clone)]
pub struct UpsertCorporateEventRecord {
    pub id: Option<i64>,
    pub asset_id: i64,
    pub event_type: CorporateEventType,
    pub ex_date: NaiveDate,
    pub pay_date: Option<NaiveDate>,
    pub amount_per_share: Decimal,
    pub split_factor: Option<Decimal>,
    pub tax_rate: Decimal,
    pub is_recurring: bool,
}

#[derive(Debug, Clone)]
pub struct UpsertScenarioRecord {
    pub asset_id: i64,
    pub scenario_name: String,
    pub target_price: Option<Decimal>,
    pub expected_annual_dps: Option<Decimal>,
    pub growth_rate_pct: Decimal,
    pub horizon_months: u32,
}

pub trait AssetRepository: Send + Sync {
    fn list_assets(&self) -> Result<Vec<Asset>, DomainError>;
    fn get_asset(&self, asset_id: i64) -> Result<Asset, DomainError>;
    fn find_by_ticker(&self, ticker: &B3Ticker) -> Result<Option<Asset>, DomainError>;
    fn upsert_asset(
        &self,
        ticker: &B3Ticker,
        name: &str,
        asset_type: AssetType,
        sector: Option<&str>,
    ) -> Result<Asset, DomainError>;
    fn delete_asset(&self, asset_id: i64) -> Result<(), DomainError>;
}

pub trait PortfolioRepository: Send + Sync {
    fn get_position(&self, asset_id: i64) -> Result<Option<PositionState>, DomainError>;
    fn save_position(&self, state: &PositionState) -> Result<(), DomainError>;
    fn list_transactions(&self, asset_id: i64) -> Result<Vec<PortfolioTransaction>, DomainError>;
    fn replace_baseline(&self, record: &NewTransactionRecord) -> Result<PortfolioTransaction, DomainError>;
    fn insert_transaction(&self, record: &NewTransactionRecord) -> Result<PortfolioTransaction, DomainError>;
    fn delete_transaction(&self, tx_id: i64) -> Result<i64, DomainError>;
}

pub trait CandleRepository: Send + Sync {
    fn upsert_candles(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        candles: &[Candle],
    ) -> Result<usize, DomainError>;
    fn list_candles(
        &self,
        asset_id: i64,
        interval: CandleInterval,
    ) -> Result<Vec<Candle>, DomainError>;
    fn get_latest_two_daily(&self, asset_id: i64) -> Result<Vec<Candle>, DomainError>;
}

pub trait CorporateEventRepository: Send + Sync {
    fn upsert_provider_events(
        &self,
        asset_id: i64,
        events: &[NewCorporateEvent],
    ) -> Result<usize, DomainError>;
    fn upsert_manual_event(&self, record: &UpsertCorporateEventRecord) -> Result<CorporateEvent, DomainError>;
    fn list_events(&self, asset_id: i64) -> Result<Vec<CorporateEvent>, DomainError>;
}

pub trait DrawingRepository: Send + Sync {
    fn list_drawings(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        snapshot_id: Option<i64>,
    ) -> Result<Vec<ChartDrawing>, DomainError>;
    fn save_drawing(&self, record: &UpsertDrawingRecord) -> Result<ChartDrawing, DomainError>;
    fn clone_active_to_snapshot(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        snapshot_id: i64,
    ) -> Result<usize, DomainError>;
    fn delete_drawing(&self, drawing_id: i64) -> Result<(), DomainError>;
}

pub trait SnapshotRepository: Send + Sync {
    fn create_snapshot(&self, record: &NewSnapshotRecord) -> Result<ChartSnapshot, DomainError>;
    fn get_snapshot(&self, snapshot_id: i64) -> Result<ChartSnapshot, DomainError>;
    fn list_snapshots(
        &self,
        asset_id: Option<i64>,
        status: Option<SnapshotStatus>,
    ) -> Result<Vec<ChartSnapshot>, DomainError>;
    fn update_evaluation(
        &self,
        snapshot_id: i64,
        status: SnapshotStatus,
        outcome_price: Option<f64>,
    ) -> Result<ChartSnapshot, DomainError>;
    fn count_open_by_asset(&self, asset_id: i64) -> Result<i64, DomainError>;
    fn delete_snapshot(&self, snapshot_id: i64) -> Result<Option<String>, DomainError>;
}

pub trait ScenarioRepository: Send + Sync {
    fn list_scenarios(&self, asset_id: i64) -> Result<Vec<ProfitScenario>, DomainError>;
    fn upsert_scenario(&self, record: &UpsertScenarioRecord) -> Result<ProfitScenario, DomainError>;
}
