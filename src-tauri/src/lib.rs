pub mod adapters;
pub mod application;
pub mod domain;
pub mod ports;

use std::sync::Arc;

use tauri::Manager;

use crate::adapters::inbound::tauri::{
    add_transaction, create_snapshot, delete_asset, delete_drawing, delete_snapshot,
    delete_transaction, evaluate_snapshot, get_chart_payload, get_portfolio_projections,
    get_snapshot_detail, get_volume_profile, list_corporate_events, list_drawings, list_portfolio,
    list_snapshots, list_transactions, save_drawing, simulate_watchlist_buy, sync_all_portfolio,
    sync_asset_data, sync_asset_interval, upsert_corporate_event, upsert_profit_scenario,
    upsert_watchlist_or_baseline, AppState,
};
use crate::adapters::outbound::fs::LocalFsSnapshotStorageAdapter;
use crate::adapters::outbound::sqlite::SqliteStore;
use crate::adapters::outbound::yahoo::YahooFinanceAdapter;
use crate::application::chart_service::ChartService;
use crate::application::market_sync_service::MarketSyncService;
use crate::application::portfolio_service::PortfolioService;
use crate::application::projection_service::ProjectionService;
use crate::application::snapshot_service::SnapshotService;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    tauri::Builder::default()
        .setup(|app| {
            let data_dir = app
                .path()
                .app_data_dir()
                .map_err(|e| format!("Falha ao resolver app_data_dir: {e}"))?;

            // Composition Root da Arquitetura Hexagonal
            let db_path = data_dir.join("kami.db");
            let sqlite = Arc::new(SqliteStore::open_file(&db_path)?);
            let market_provider = Arc::new(YahooFinanceAdapter::new()?);
            let snapshot_storage = Arc::new(LocalFsSnapshotStorageAdapter::new(
                data_dir.join("snapshots"),
            )?);

            let portfolio_service = Arc::new(PortfolioService::new(
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
            ));
            let sync_service = Arc::new(MarketSyncService::new(
                market_provider,
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
                portfolio_service.clone(),
            ));
            let chart_service = Arc::new(ChartService::new(
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
            ));
            let snapshot_service = Arc::new(SnapshotService::new(
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
                snapshot_storage,
            ));
            let projection_service = Arc::new(ProjectionService::new(
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
                sqlite.clone(),
                sqlite,
            ));

            app.manage(AppState {
                portfolio: portfolio_service,
                sync: sync_service,
                chart: chart_service,
                snapshots: snapshot_service,
                projections: projection_service,
            });

            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            list_portfolio,
            upsert_watchlist_or_baseline,
            add_transaction,
            list_transactions,
            delete_transaction,
            delete_asset,
            sync_asset_data,
            sync_asset_interval,
            sync_all_portfolio,
            get_chart_payload,
            get_volume_profile,
            list_drawings,
            save_drawing,
            delete_drawing,
            create_snapshot,
            list_snapshots,
            get_snapshot_detail,
            evaluate_snapshot,
            delete_snapshot,
            list_corporate_events,
            upsert_corporate_event,
            get_portfolio_projections,
            upsert_profit_scenario,
            simulate_watchlist_buy,
        ])
        .run(tauri::generate_context!())
        .expect("Erro ao executar aplicação Kami");
}

#[cfg(test)]
mod tests {
    use super::*;
    use async_trait::async_trait;
    use chrono::{NaiveDate, TimeZone, Utc};
    use rust_decimal_macros::dec;

    use crate::adapters::outbound::sqlite::SqliteStore;
    use crate::domain::entities::asset::AssetType;
    use crate::domain::entities::market::{
        AssetQuote, Candle, CandleInterval, CorporateEventType, MarketSeriesPayload,
        NewCorporateEvent,
    };
    use crate::domain::entities::portfolio::TransactionType;
    use crate::domain::error::DomainError;
    use crate::domain::ticker::B3Ticker;
    use crate::ports::market_data_port::{FetchRange, MarketDataPort};

    struct MockMarketDataPort;

    #[async_trait]
    impl MarketDataPort for MockMarketDataPort {
        fn provider_name(&self) -> &'static str {
            "mock"
        }

        async fn fetch_series(
            &self,
            ticker: &B3Ticker,
            interval: CandleInterval,
            _range: FetchRange,
        ) -> Result<MarketSeriesPayload, DomainError> {
            let d1 = Utc.with_ymd_and_hms(2025, 1, 10, 0, 0, 0).unwrap().timestamp();
            let d2 = Utc.with_ymd_and_hms(2025, 6, 10, 0, 0, 0).unwrap().timestamp();
            Ok(MarketSeriesPayload {
                ticker: ticker.clone(),
                name: Some("Petrobras Mock".into()),
                interval,
                candles: vec![
                    Candle { timestamp: d1, open: 40.0, high: 42.0, low: 39.0, close: 40.0, volume: 100.0, financial_volume: None, adj_close: Some(20.0) },
                    Candle { timestamp: d2, open: 20.0, high: 22.0, low: 19.5, close: 21.0, volume: 200.0, financial_volume: None, adj_close: Some(21.0) },
                ],
                events: vec![
                    NewCorporateEvent {
                        event_type: CorporateEventType::Split,
                        ex_date: NaiveDate::from_ymd_opt(2025, 5, 1).unwrap(),
                        pay_date: None,
                        amount_per_share: dec!(0),
                        split_factor: Some(dec!(2)),
                        tax_rate: dec!(0),
                        is_recurring: false,
                        source: "mock".into(),
                    },
                    NewCorporateEvent {
                        event_type: CorporateEventType::Dividend,
                        ex_date: NaiveDate::from_ymd_opt(2025, 6, 1).unwrap(),
                        pay_date: None,
                        amount_per_share: dec!(1.0),
                        split_factor: None,
                        tax_rate: dec!(0),
                        is_recurring: true,
                        source: "mock".into(),
                    },
                ],
            })
        }

        async fn fetch_quote(&self, ticker: &B3Ticker) -> Result<AssetQuote, DomainError> {
            Ok(AssetQuote {
                ticker: ticker.clone(),
                name: Some("Petrobras Mock".into()),
                price: 21.0,
                previous_close: Some(20.0),
                currency: "BRL".into(),
            })
        }
    }

    #[tokio::test]
    async fn hexagonal_sync_and_split_replay_is_idempotent() {
        let db = Arc::new(SqliteStore::open_in_memory().unwrap());
        let portfolio = Arc::new(PortfolioService::new(
            db.clone(),
            db.clone(),
            db.clone(),
            db.clone(),
            db.clone(),
        ));
        let sync = MarketSyncService::new(
            Arc::new(MockMarketDataPort),
            db.clone(),
            db.clone(),
            db.clone(),
            portfolio.clone(),
        );

        let row = portfolio
            .upsert_watchlist_or_baseline(
                "PETR4",
                Some("Petrobras".into()),
                Some(AssetType::Stock),
                Some("Petróleo".into()),
                dec!(100),
                Some(dec!(40.00)),
                Some(NaiveDate::from_ymd_opt(2025, 1, 1).unwrap()),
                None,
            )
            .unwrap();

        // Sincroniza 2 vezes para comprovar idempotência de split e proventos
        sync.sync_asset(row.asset.id, false).await.unwrap();
        sync.sync_asset(row.asset.id, false).await.unwrap();

        // Adiciona compra após split
        let updated = portfolio
            .add_transaction(
                row.asset.id,
                TransactionType::Buy,
                NaiveDate::from_ymd_opt(2025, 6, 5).unwrap(),
                dec!(50),
                dec!(22.00),
                dec!(0),
                None,
            )
            .unwrap();

        // 100 * 2 (split) + 50 (compra) = 250; custo = 4000 + 1100 = 5100; PM = 20.40
        assert_eq!(updated.position.quantity, dec!(250));
        assert_eq!(updated.position.average_price, Some(dec!(20.40)));
        // Dividendo 1.00/cota sobre 200 cotas antes da compra de 50 = 200.00
        assert_eq!(updated.position.accrued_dividends_net, dec!(200.00));
    }
}
