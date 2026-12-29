use std::str::FromStr;
use std::sync::Arc;

use chrono::NaiveDate;
use rust_decimal::Decimal;
use serde::Deserialize;
use tauri::State;

use crate::application::chart_service::{ChartPayload, ChartService, IndicatorParams};
use crate::application::market_sync_service::MarketSyncService;
use crate::application::portfolio_service::PortfolioService;
use crate::application::projection_service::ProjectionService;
use crate::application::snapshot_service::SnapshotService;
use crate::domain::entities::asset::AssetType;
use crate::domain::entities::drawing::{AnchorPoint, ChartDrawing, DrawingStyle, DrawingToolType};
use crate::domain::entities::market::{
    CandleInterval, CorporateEvent, CorporateEventType, SyncReport,
};
use crate::domain::entities::portfolio::{PortfolioRow, PortfolioTransaction, TransactionType};
use crate::domain::entities::projection::{
    PortfolioProjectionReport, ProfitScenario, SimulationResult,
};
use crate::domain::entities::snapshot::{
    ChartSnapshot, SnapshotDetail, SnapshotDirection, SnapshotEvaluation, SnapshotStatus,
};
use crate::domain::indicators::volume::VolumeProfileResult;
use crate::ports::repositories::{
    NewSnapshotRecord, UpsertCorporateEventRecord, UpsertDrawingRecord, UpsertScenarioRecord,
};

pub struct AppState {
    pub portfolio: Arc<PortfolioService>,
    pub sync: Arc<MarketSyncService>,
    pub chart: Arc<ChartService>,
    pub snapshots: Arc<SnapshotService>,
    pub projections: Arc<ProjectionService>,
}

fn parse_dec_str(s: &str, field: &str) -> Result<Decimal, String> {
    Decimal::from_str(&s.replace(',', "."))
        .map_err(|_| format!("Valor numérico inválido para {field}: '{s}'"))
}

fn parse_date_str(s: &str) -> Result<NaiveDate, String> {
    NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .map_err(|_| format!("Data inválida '{s}'. Use YYYY-MM-DD."))
}

// ---------- DTOs ----------

#[derive(Debug, Deserialize)]
pub struct UpsertAssetBaselineInput {
    pub ticker: String,
    pub name: Option<String>,
    pub asset_type: Option<AssetType>,
    pub sector: Option<String>,
    pub quantity: String,
    pub average_price: Option<String>,
    pub baseline_date: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct AddTransactionInput {
    pub asset_id: i64,
    pub tx_type: TransactionType,
    pub trade_date: String,
    pub quantity: String,
    pub unit_price: String,
    pub fees: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct ChartRequest {
    pub asset_id: i64,
    pub interval: CandleInterval,
    pub adjusted: bool,
    pub params: Option<IndicatorParams>,
}

#[derive(Debug, Deserialize)]
pub struct VolumeProfileRequest {
    pub asset_id: i64,
    pub interval: CandleInterval,
    pub adjusted: bool,
    pub from_ts: Option<i64>,
    pub to_ts: Option<i64>,
    pub num_bins: Option<usize>,
    pub use_financial_volume: bool,
}

#[derive(Debug, Deserialize)]
pub struct UpsertDrawingInput {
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

#[derive(Debug, Deserialize)]
pub struct CreateSnapshotInput {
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
    pub png_base64: Option<String>,
}

#[derive(Debug, Deserialize)]
pub struct UpsertEventInput {
    pub id: Option<i64>,
    pub asset_id: i64,
    pub event_type: CorporateEventType,
    pub ex_date: String,
    pub pay_date: Option<String>,
    pub amount_per_share: String,
    pub split_factor: Option<String>,
    pub tax_rate: Option<String>,
    pub is_recurring: bool,
}

#[derive(Debug, Deserialize)]
pub struct UpsertScenarioInput {
    pub asset_id: i64,
    pub scenario_name: String,
    pub target_price: Option<String>,
    pub expected_annual_dps: Option<String>,
    pub growth_rate_pct: Option<String>,
    pub horizon_months: u32,
}

// ---------- Commands ----------

#[tauri::command]
pub fn list_portfolio(state: State<'_, AppState>) -> Result<Vec<PortfolioRow>, String> {
    state.portfolio.list_portfolio().map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_watchlist_or_baseline(
    state: State<'_, AppState>,
    input: UpsertAssetBaselineInput,
) -> Result<PortfolioRow, String> {
    let qty = parse_dec_str(&input.quantity, "quantidade")?;
    let pm = match input.average_price.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => Some(parse_dec_str(s, "preço médio")?),
        _ => None,
    };
    let bdate = match input.baseline_date.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => Some(parse_date_str(s)?),
        _ => None,
    };
    state
        .portfolio
        .upsert_watchlist_or_baseline(
            &input.ticker,
            input.name,
            input.asset_type,
            input.sector,
            qty,
            pm,
            bdate,
            input.notes,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn add_transaction(
    state: State<'_, AppState>,
    input: AddTransactionInput,
) -> Result<PortfolioRow, String> {
    let dt = parse_date_str(&input.trade_date)?;
    let qty = parse_dec_str(&input.quantity, "quantidade")?;
    let price = parse_dec_str(&input.unit_price, "preço")?;
    let fees = match input.fees.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => parse_dec_str(s, "taxas")?,
        _ => Decimal::ZERO,
    };
    state
        .portfolio
        .add_transaction(input.asset_id, input.tx_type, dt, qty, price, fees, input.notes)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_transactions(
    state: State<'_, AppState>,
    asset_id: i64,
) -> Result<Vec<PortfolioTransaction>, String> {
    state
        .portfolio
        .list_transactions(asset_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_transaction(
    state: State<'_, AppState>,
    tx_id: i64,
) -> Result<PortfolioRow, String> {
    state
        .portfolio
        .delete_transaction(tx_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_asset(state: State<'_, AppState>, asset_id: i64) -> Result<(), String> {
    state
        .portfolio
        .delete_asset(asset_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn sync_asset_data(
    state: State<'_, AppState>,
    asset_id: i64,
    full_history: bool,
) -> Result<SyncReport, String> {
    state
        .sync
        .sync_asset(asset_id, full_history)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn sync_asset_interval(
    state: State<'_, AppState>,
    asset_id: i64,
    interval: CandleInterval,
) -> Result<SyncReport, String> {
    state
        .sync
        .sync_asset_interval(asset_id, interval)
        .await
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub async fn sync_all_portfolio(state: State<'_, AppState>) -> Result<Vec<SyncReport>, String> {
    state.sync.sync_all().await.map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_chart_payload(
    state: State<'_, AppState>,
    req: ChartRequest,
) -> Result<ChartPayload, String> {
    state
        .chart
        .get_chart_payload(req.asset_id, req.interval, req.adjusted, req.params)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_volume_profile(
    state: State<'_, AppState>,
    req: VolumeProfileRequest,
) -> Result<VolumeProfileResult, String> {
    state
        .chart
        .get_volume_profile(
            req.asset_id,
            req.interval,
            req.adjusted,
            req.from_ts,
            req.to_ts,
            req.num_bins.unwrap_or(24),
            req.use_financial_volume,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_drawings(
    state: State<'_, AppState>,
    asset_id: i64,
    interval: CandleInterval,
    snapshot_id: Option<i64>,
) -> Result<Vec<ChartDrawing>, String> {
    state
        .chart
        .list_drawings(asset_id, interval, snapshot_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn save_drawing(
    state: State<'_, AppState>,
    drawing: UpsertDrawingInput,
) -> Result<ChartDrawing, String> {
    state
        .chart
        .save_drawing(UpsertDrawingRecord {
            id: drawing.id,
            asset_id: drawing.asset_id,
            interval: drawing.interval,
            snapshot_id: drawing.snapshot_id,
            tool_type: drawing.tool_type,
            points: drawing.points,
            style: drawing.style,
            label: drawing.label,
            visible: drawing.visible,
            locked: drawing.locked,
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_drawing(state: State<'_, AppState>, drawing_id: i64) -> Result<(), String> {
    state
        .chart
        .delete_drawing(drawing_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn create_snapshot(
    state: State<'_, AppState>,
    input: CreateSnapshotInput,
) -> Result<ChartSnapshot, String> {
    state
        .snapshots
        .create_snapshot(
            NewSnapshotRecord {
                asset_id: input.asset_id,
                interval: input.interval,
                title: input.title,
                thesis: input.thesis,
                direction: input.direction,
                ref_price: input.ref_price,
                target_price: input.target_price,
                stop_price: input.stop_price,
                visible_from: input.visible_from,
                visible_to: input.visible_to,
                indicators_state_json: input.indicators_state_json,
                preview_image_path: None,
            },
            input.png_base64,
        )
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_snapshots(
    state: State<'_, AppState>,
    asset_id: Option<i64>,
    status: Option<SnapshotStatus>,
) -> Result<Vec<ChartSnapshot>, String> {
    state
        .snapshots
        .list_snapshots(asset_id, status)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_snapshot_detail(
    state: State<'_, AppState>,
    snapshot_id: i64,
) -> Result<SnapshotDetail, String> {
    state
        .snapshots
        .get_snapshot_detail(snapshot_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn evaluate_snapshot(
    state: State<'_, AppState>,
    snapshot_id: i64,
    new_status: Option<SnapshotStatus>,
) -> Result<SnapshotEvaluation, String> {
    state
        .snapshots
        .evaluate_snapshot(snapshot_id, new_status)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn delete_snapshot(state: State<'_, AppState>, snapshot_id: i64) -> Result<(), String> {
    state
        .snapshots
        .delete_snapshot(snapshot_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn list_corporate_events(
    state: State<'_, AppState>,
    asset_id: i64,
) -> Result<Vec<CorporateEvent>, String> {
    state
        .portfolio
        .list_corporate_events(asset_id)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_corporate_event(
    state: State<'_, AppState>,
    input: UpsertEventInput,
) -> Result<PortfolioRow, String> {
    let ex_date = parse_date_str(&input.ex_date)?;
    let pay_date = match input.pay_date.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => Some(parse_date_str(s)?),
        _ => None,
    };
    let amount = parse_dec_str(&input.amount_per_share, "valor por cota")?;
    let split_factor = match input.split_factor.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => Some(parse_dec_str(s, "fator de split")?),
        _ => None,
    };
    let tax_rate = match input.tax_rate.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => parse_dec_str(s, "alíquota IR")?,
        _ => input.event_type.default_tax_rate(),
    };
    state
        .portfolio
        .upsert_corporate_event(UpsertCorporateEventRecord {
            id: input.id,
            asset_id: input.asset_id,
            event_type: input.event_type,
            ex_date,
            pay_date,
            amount_per_share: amount,
            split_factor,
            tax_rate,
            is_recurring: input.is_recurring,
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn get_portfolio_projections(
    state: State<'_, AppState>,
    horizon_months: u32,
) -> Result<PortfolioProjectionReport, String> {
    state
        .projections
        .get_portfolio_projections(horizon_months)
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn upsert_profit_scenario(
    state: State<'_, AppState>,
    input: UpsertScenarioInput,
) -> Result<ProfitScenario, String> {
    let tp = match input.target_price.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => Some(parse_dec_str(s, "preço alvo")?),
        _ => None,
    };
    let dps = match input.expected_annual_dps.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => Some(parse_dec_str(s, "provento anual por cota")?),
        _ => None,
    };
    let gr = match input.growth_rate_pct.as_deref().map(str::trim) {
        Some(s) if !s.is_empty() => parse_dec_str(s, "taxa de crescimento")?,
        _ => Decimal::ZERO,
    };
    state
        .projections
        .upsert_scenario(UpsertScenarioRecord {
            asset_id: input.asset_id,
            scenario_name: input.scenario_name,
            target_price: tp,
            expected_annual_dps: dps,
            growth_rate_pct: gr,
            horizon_months: input.horizon_months,
        })
        .map_err(|e| e.to_string())
}

#[tauri::command]
pub fn simulate_watchlist_buy(
    state: State<'_, AppState>,
    asset_id: i64,
    quantity: String,
    price: String,
) -> Result<SimulationResult, String> {
    let qty = parse_dec_str(&quantity, "quantidade")?;
    let px = parse_dec_str(&price, "preço")?;
    state
        .projections
        .simulate_watchlist_buy(asset_id, qty, px)
        .map_err(|e| e.to_string())
}
