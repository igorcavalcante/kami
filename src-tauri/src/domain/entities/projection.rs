use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ProfitScenario {
    pub id: i64,
    pub asset_id: i64,
    pub scenario_name: String,
    pub target_price: Option<Decimal>,
    pub expected_annual_dps: Option<Decimal>,
    pub growth_rate_pct: Decimal,
    pub horizon_months: u32,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ScenarioProjection {
    pub scenario_name: String,
    pub target_price: Decimal,
    pub projected_capital_gain: Decimal,
    pub projected_capital_gain_pct: Option<f64>,
    pub projected_annual_income_gross: Decimal,
    pub projected_annual_income_net: Decimal,
    pub projected_period_income_net: Decimal,
    pub projected_total_return: Decimal,
    pub projected_yoc_pct: Option<f64>,
    pub projected_dy_pct: Option<f64>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct AssetProjectionRow {
    pub asset_id: i64,
    pub ticker: String,
    pub name: String,
    pub asset_type: String,
    pub quantity: Decimal,
    pub average_price: Option<Decimal>,
    pub last_price: Decimal,
    pub ttm_dps_gross: Decimal,
    pub ttm_dps_net: Decimal,
    pub ttm_dividends_pct: f64,
    pub ttm_jcp_pct: f64,
    pub is_watchlist: bool,
    pub scenarios: Vec<ScenarioProjection>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MonthlyIncomePoint {
    pub month: u32,
    pub label: String,
    pub dividends_net: Decimal,
    pub jcp_net: Decimal,
    pub fii_income_net: Decimal,
    pub total_net: Decimal,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct PortfolioProjectionReport {
    pub horizon_months: u32,
    pub total_invested: Decimal,
    pub total_market_value: Decimal,
    pub total_unrealized_pnl: Decimal,
    pub total_realized_pnl: Decimal,
    pub total_accrued_dividends_net: Decimal,
    pub projected_annual_income_base_net: Decimal,
    pub projected_monthly_avg_base_net: Decimal,
    pub projected_period_capital_gain_base: Decimal,
    pub projected_period_total_return_base: Decimal,
    pub monthly_calendar: Vec<MonthlyIncomePoint>,
    pub assets: Vec<AssetProjectionRow>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SimulationResult {
    pub ticker: String,
    pub simulated_quantity: Decimal,
    pub simulated_price: Decimal,
    pub simulated_cost: Decimal,
    pub estimated_annual_income_net: Decimal,
    pub estimated_monthly_income_net: Decimal,
    pub estimated_dy_pct: Option<f64>,
    pub new_portfolio_weight_pct: Option<f64>,
}
