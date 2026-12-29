use std::sync::Arc;

use chrono::NaiveDate;
use rust_decimal::prelude::{FromPrimitive, ToPrimitive};
use rust_decimal::Decimal;

use crate::domain::entities::asset::{Asset, AssetType};
use crate::domain::entities::market::{CandleInterval, CorporateEvent};
use crate::domain::entities::portfolio::{PortfolioRow, PortfolioTransaction, TransactionType};
use crate::domain::error::DomainError;
use crate::domain::indicators::patterns::detect_patterns;
use crate::domain::services::income_engine::{summarize_ttm_income, today_utc};
use crate::domain::services::position_engine::replay_position;
use crate::domain::services::price_adjuster::adjust_candles;
use crate::domain::ticker::B3Ticker;
use crate::ports::repositories::{
    AssetRepository, CandleRepository, CorporateEventRepository, NewTransactionRecord,
    PortfolioRepository, SnapshotRepository, UpsertCorporateEventRecord,
};

pub struct PortfolioService {
    assets: Arc<dyn AssetRepository>,
    portfolio: Arc<dyn PortfolioRepository>,
    candles: Arc<dyn CandleRepository>,
    events: Arc<dyn CorporateEventRepository>,
    snapshots: Arc<dyn SnapshotRepository>,
}

impl PortfolioService {
    pub fn new(
        assets: Arc<dyn AssetRepository>,
        portfolio: Arc<dyn PortfolioRepository>,
        candles: Arc<dyn CandleRepository>,
        events: Arc<dyn CorporateEventRepository>,
        snapshots: Arc<dyn SnapshotRepository>,
    ) -> Self {
        Self {
            assets,
            portfolio,
            candles,
            events,
            snapshots,
        }
    }

    pub fn recalculate_position(&self, asset_id: i64) -> Result<(), DomainError> {
        let txs = self.portfolio.list_transactions(asset_id)?;
        let evs = self.events.list_events(asset_id)?;
        let state = replay_position(asset_id, &txs, &evs);
        self.portfolio.save_position(&state)
    }

    pub fn upsert_watchlist_or_baseline(
        &self,
        ticker_raw: &str,
        name: Option<String>,
        asset_type: Option<AssetType>,
        sector: Option<String>,
        quantity: Decimal,
        average_price: Option<Decimal>,
        baseline_date: Option<NaiveDate>,
        notes: Option<String>,
    ) -> Result<PortfolioRow, DomainError> {
        let ticker = B3Ticker::new(ticker_raw)?;
        let resolved_type = asset_type.unwrap_or_else(|| AssetType::infer_from_ticker(&ticker));
        let resolved_name = name
            .filter(|n| !n.trim().is_empty())
            .unwrap_or_else(|| ticker.to_string());

        let asset = self
            .assets
            .upsert_asset(&ticker, &resolved_name, resolved_type, sector.as_deref())?;

        if quantity < Decimal::ZERO {
            return Err(DomainError::Validation(
                "A quantidade não pode ser negativa.".into(),
            ));
        }

        let unit_price = if quantity.is_zero() {
            None
        } else {
            let pm = average_price.ok_or_else(|| {
                DomainError::Validation("Informe o preço médio quando a quantidade for maior que zero.".into())
            })?;
            if pm < Decimal::ZERO {
                return Err(DomainError::Validation(
                    "O preço médio não pode ser negativo.".into(),
                ));
            }
            Some(pm)
        };

        let trade_date = baseline_date.unwrap_or_else(today_utc);
        self.portfolio.replace_baseline(&NewTransactionRecord {
            asset_id: asset.id,
            tx_type: TransactionType::Baseline,
            trade_date,
            quantity,
            unit_price,
            fees: Decimal::ZERO,
            notes,
        })?;

        self.recalculate_position(asset.id)?;
        self.build_row(asset, None)
    }

    pub fn add_transaction(
        &self,
        asset_id: i64,
        tx_type: TransactionType,
        trade_date: NaiveDate,
        quantity: Decimal,
        unit_price: Decimal,
        fees: Decimal,
        notes: Option<String>,
    ) -> Result<PortfolioRow, DomainError> {
        if quantity <= Decimal::ZERO {
            return Err(DomainError::Validation(
                "A quantidade da operação deve ser maior que zero.".into(),
            ));
        }
        if unit_price < Decimal::ZERO || fees < Decimal::ZERO {
            return Err(DomainError::Validation(
                "Preço e taxas não podem ser negativos.".into(),
            ));
        }

        let asset = self.assets.get_asset(asset_id)?;
        self.portfolio.insert_transaction(&NewTransactionRecord {
            asset_id,
            tx_type,
            trade_date,
            quantity,
            unit_price: Some(unit_price),
            fees,
            notes,
        })?;

        self.recalculate_position(asset_id)?;
        self.build_row(asset, None)
    }

    pub fn list_transactions(&self, asset_id: i64) -> Result<Vec<PortfolioTransaction>, DomainError> {
        self.portfolio.list_transactions(asset_id)
    }

    pub fn delete_transaction(&self, tx_id: i64) -> Result<PortfolioRow, DomainError> {
        let asset_id = self.portfolio.delete_transaction(tx_id)?;
        self.recalculate_position(asset_id)?;
        let asset = self.assets.get_asset(asset_id)?;
        self.build_row(asset, None)
    }

    pub fn list_corporate_events(&self, asset_id: i64) -> Result<Vec<CorporateEvent>, DomainError> {
        self.events.list_events(asset_id)
    }

    pub fn upsert_corporate_event(
        &self,
        record: UpsertCorporateEventRecord,
    ) -> Result<PortfolioRow, DomainError> {
        let asset = self.assets.get_asset(record.asset_id)?;
        self.events.upsert_manual_event(&record)?;
        self.recalculate_position(record.asset_id)?;
        self.build_row(asset, None)
    }

    pub fn delete_asset(&self, asset_id: i64) -> Result<(), DomainError> {
        self.assets.delete_asset(asset_id)
    }

    pub fn list_portfolio(&self) -> Result<Vec<PortfolioRow>, DomainError> {
        let assets = self.assets.list_assets()?;
        let mut rows = Vec::with_capacity(assets.len());
        let mut total_market_value = Decimal::ZERO;

        for asset in assets {
            let row = self.build_row(asset, None)?;
            total_market_value += row.market_value;
            rows.push(row);
        }

        if total_market_value > Decimal::ZERO {
            for row in &mut rows {
                row.weight_pct = (row.market_value / total_market_value)
                    .to_f64()
                    .map(|v| (v * 10_000.0).round() / 100.0);
            }
        }

        Ok(rows)
    }

    fn build_row(&self, asset: Asset, total_mv: Option<Decimal>) -> Result<PortfolioRow, DomainError> {
        let position = match self.portfolio.get_position(asset.id)? {
            Some(p) => p,
            None => {
                self.recalculate_position(asset.id)?;
                self.portfolio
                    .get_position(asset.id)?
                    .unwrap_or_else(|| crate::domain::entities::portfolio::PositionState::empty(asset.id))
            }
        };

        let events = self.events.list_events(asset.id)?;
        let latest_two = self.candles.get_latest_two_daily(asset.id)?;
        let (last_price, day_change_pct) = match latest_two.as_slice() {
            [prev, curr] => {
                let chg = if prev.close > 0.0 {
                    Some((((curr.close - prev.close) / prev.close) * 10_000.0).round() / 100.0)
                } else {
                    None
                };
                (Some(curr.close), chg)
            }
            [only] => (Some(only.close), None),
            _ => (None, None),
        };

        let last_dec = last_price
            .and_then(Decimal::from_f64)
            .unwrap_or(Decimal::ZERO);
        let market_value = (position.quantity * last_dec).round_dp(2);
        let unrealized_pnl = if position.quantity > Decimal::ZERO && last_price.is_some() {
            (market_value - position.cost_basis).round_dp(2)
        } else {
            Decimal::ZERO
        };
        let unrealized_pnl_pct = if position.cost_basis > Decimal::ZERO && last_price.is_some() {
            (unrealized_pnl / position.cost_basis)
                .to_f64()
                .map(|v| (v * 10_000.0).round() / 100.0)
        } else {
            None
        };
        let total_return =
            (unrealized_pnl + position.realized_pnl + position.accrued_dividends_net).round_dp(2);

        let ttm = summarize_ttm_income(&events, today_utc());
        let dy_12m_pct = if last_dec > Decimal::ZERO && ttm.ttm_net_per_share > Decimal::ZERO {
            (ttm.ttm_net_per_share / last_dec)
                .to_f64()
                .map(|v| (v * 10_000.0).round() / 100.0)
        } else {
            None
        };
        let yoc_12m_pct = match position.average_price {
            Some(pm) if pm > Decimal::ZERO && position.quantity > Decimal::ZERO => {
                (ttm.ttm_net_per_share / pm)
                    .to_f64()
                    .map(|v| (v * 10_000.0).round() / 100.0)
            }
            _ => None,
        };

        let open_snapshots_count = self.snapshots.count_open_by_asset(asset.id)?;
        let daily_all = self.candles.list_candles(asset.id, CandleInterval::Daily)?;
        let latest_pattern = if daily_all.len() >= 10 {
            let tail_start = daily_all.len().saturating_sub(30);
            let adj_tail = adjust_candles(&daily_all[tail_start..], &events, true);
            let last_ts = adj_tail.last().map(|c| c.timestamp);
            detect_patterns(&adj_tail)
                .into_iter()
                .rev()
                .find(|h| Some(h.time) == last_ts)
                .map(|h| h.label)
        } else {
            None
        };

        let weight_pct = total_mv.and_then(|tot| {
            if tot > Decimal::ZERO {
                (market_value / tot)
                    .to_f64()
                    .map(|v| (v * 10_000.0).round() / 100.0)
            } else {
                None
            }
        });

        Ok(PortfolioRow {
            asset,
            position,
            last_price,
            day_change_pct,
            market_value,
            unrealized_pnl,
            unrealized_pnl_pct,
            total_return,
            weight_pct,
            dy_12m_pct,
            yoc_12m_pct,
            open_snapshots_count,
            latest_pattern,
        })
    }
}
