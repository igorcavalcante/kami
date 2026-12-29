use std::sync::Arc;

use rust_decimal::prelude::FromPrimitive;
use rust_decimal::Decimal;

use crate::domain::entities::portfolio::PositionState;
use crate::domain::entities::projection::{
    PortfolioProjectionReport, ProfitScenario, SimulationResult,
};
use crate::domain::error::DomainError;
use crate::domain::services::projection_engine::{
    build_portfolio_projection, simulate_buy, AssetProjectionInput,
};
use crate::ports::repositories::{
    AssetRepository, CandleRepository, CorporateEventRepository, PortfolioRepository,
    ScenarioRepository, UpsertScenarioRecord,
};

pub struct ProjectionService {
    assets: Arc<dyn AssetRepository>,
    portfolio: Arc<dyn PortfolioRepository>,
    candles: Arc<dyn CandleRepository>,
    events: Arc<dyn CorporateEventRepository>,
    scenarios: Arc<dyn ScenarioRepository>,
}

impl ProjectionService {
    pub fn new(
        assets: Arc<dyn AssetRepository>,
        portfolio: Arc<dyn PortfolioRepository>,
        candles: Arc<dyn CandleRepository>,
        events: Arc<dyn CorporateEventRepository>,
        scenarios: Arc<dyn ScenarioRepository>,
    ) -> Self {
        Self {
            assets,
            portfolio,
            candles,
            events,
            scenarios,
        }
    }

    pub fn get_portfolio_projections(
        &self,
        horizon_months: u32,
    ) -> Result<PortfolioProjectionReport, DomainError> {
        let assets = self.assets.list_assets()?;
        let mut owned_data = Vec::with_capacity(assets.len());

        for asset in assets {
            let position = self
                .portfolio
                .get_position(asset.id)?
                .unwrap_or_else(|| PositionState::empty(asset.id));
            let latest = self.candles.get_latest_two_daily(asset.id)?;
            let last_price = latest
                .last()
                .and_then(|c| Decimal::from_f64(c.close))
                .or(position.average_price)
                .unwrap_or(Decimal::ZERO);
            let events = self.events.list_events(asset.id)?;
            let custom_scenarios = self.scenarios.list_scenarios(asset.id)?;
            owned_data.push((asset, position, last_price, events, custom_scenarios));
        }

        let inputs: Vec<AssetProjectionInput<'_>> = owned_data
            .iter()
            .map(|(asset, position, last_price, events, custom_scenarios)| {
                AssetProjectionInput {
                    asset,
                    position,
                    last_price: *last_price,
                    events,
                    custom_scenarios,
                }
            })
            .collect();

        Ok(build_portfolio_projection(&inputs, horizon_months))
    }

    pub fn upsert_scenario(&self, record: UpsertScenarioRecord) -> Result<ProfitScenario, DomainError> {
        self.scenarios.upsert_scenario(&record)
    }

    pub fn simulate_watchlist_buy(
        &self,
        asset_id: i64,
        quantity: Decimal,
        price: Decimal,
    ) -> Result<SimulationResult, DomainError> {
        let asset = self.assets.get_asset(asset_id)?;
        let events = self.events.list_events(asset_id)?;
        let all_assets = self.assets.list_assets()?;
        let mut current_value = Decimal::ZERO;
        for a in all_assets {
            if let Some(pos) = self.portfolio.get_position(a.id)? {
                let lp = self
                    .candles
                    .get_latest_two_daily(a.id)?
                    .last()
                    .and_then(|c| Decimal::from_f64(c.close))
                    .unwrap_or(Decimal::ZERO);
                current_value += pos.quantity * lp;
            }
        }
        Ok(simulate_buy(
            asset.ticker.as_str(),
            quantity,
            price,
            &events,
            current_value,
        ))
    }
}
