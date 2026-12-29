use std::path::Path;
use std::str::FromStr;
use std::sync::{Arc, Mutex};

use chrono::NaiveDate;
use rusqlite::{params, Connection, OptionalExtension};
use rust_decimal::Decimal;

use crate::domain::entities::asset::{Asset, AssetType};
use crate::domain::entities::drawing::{AnchorPoint, ChartDrawing, DrawingStyle, DrawingToolType};
use crate::domain::entities::market::{
    Candle, CandleInterval, CorporateEvent, CorporateEventType, NewCorporateEvent,
};
use crate::domain::entities::portfolio::{PortfolioTransaction, PositionState, TransactionType};
use crate::domain::entities::projection::ProfitScenario;
use crate::domain::entities::snapshot::{ChartSnapshot, SnapshotDirection, SnapshotStatus};
use crate::domain::error::DomainError;
use crate::domain::ticker::B3Ticker;
use crate::ports::repositories::{
    AssetRepository, CandleRepository, CorporateEventRepository, DrawingRepository,
    NewSnapshotRecord, NewTransactionRecord, PortfolioRepository, ScenarioRepository,
    SnapshotRepository, UpsertCorporateEventRecord, UpsertDrawingRecord, UpsertScenarioRecord,
};

const INITIAL_SCHEMA: &str = include_str!("../../../../migrations/0001_initial_schema.sql");
const MIGRATION_V2: &str = include_str!("../../../../migrations/0002_candle_intervals.sql");

#[derive(Clone)]
pub struct SqliteStore {
    conn: Arc<Mutex<Connection>>,
}

impl SqliteStore {
    pub fn open_file(path: &Path) -> Result<Self, DomainError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent)
                .map_err(|e| DomainError::Persistence(format!("Falha ao criar pasta do banco: {e}")))?;
        }
        let conn = Connection::open(path).map_err(map_sql)?;
        Self::init(conn)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, DomainError> {
        let conn = Connection::open_in_memory().map_err(map_sql)?;
        Self::init(conn)
    }

    fn init(conn: Connection) -> Result<Self, DomainError> {
        conn.execute_batch("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;")
            .map_err(map_sql)?;
        conn.execute_batch(INITIAL_SCHEMA).map_err(map_sql)?;

        let version: i64 = conn
            .query_row("PRAGMA user_version;", [], |r| r.get(0))
            .unwrap_or(0);
        if version < 2 {
            let candles_sql: String = conn
                .query_row(
                    "SELECT COALESCE(sql, '') FROM sqlite_master WHERE type = 'table' AND name = 'candles'",
                    [],
                    |r| r.get(0),
                )
                .unwrap_or_default();
            let drawings_sql: String = conn
                .query_row(
                    "SELECT COALESCE(sql, '') FROM sqlite_master WHERE type = 'table' AND name = 'chart_drawings'",
                    [],
                    |r| r.get(0),
                )
                .unwrap_or_default();
            let needs_rebuild = !candles_sql.contains("'15m'") || !drawings_sql.contains("'15m'");
            if needs_rebuild {
                conn.execute_batch("PRAGMA foreign_keys = OFF;")
                    .map_err(map_sql)?;
                let mig_res = conn.execute_batch(&format!(
                    "BEGIN IMMEDIATE;\n{MIGRATION_V2}\nPRAGMA user_version = 2;\nCOMMIT;"
                ));
                let _ = conn.execute_batch("PRAGMA foreign_keys = ON;");
                mig_res.map_err(map_sql)?;
            } else {
                conn.execute_batch("PRAGMA user_version = 2;")
                    .map_err(map_sql)?;
            }
        }

        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
        })
    }

    fn lock(&self) -> Result<std::sync::MutexGuard<'_, Connection>, DomainError> {
        self.conn
            .lock()
            .map_err(|_| DomainError::Persistence("Lock do banco SQLite corrompido".into()))
    }
}

fn map_sql(err: rusqlite::Error) -> DomainError {
    DomainError::Persistence(err.to_string())
}

fn parse_dec(s: &str) -> Decimal {
    Decimal::from_str(s).unwrap_or(Decimal::ZERO)
}

fn parse_opt_dec(s: Option<String>) -> Option<Decimal> {
    s.and_then(|v| Decimal::from_str(&v).ok())
}

fn parse_date(s: &str) -> NaiveDate {
    NaiveDate::parse_from_str(s, "%Y-%m-%d")
        .unwrap_or_else(|_| NaiveDate::from_ymd_opt(1970, 1, 1).unwrap())
}

fn parse_opt_date(s: Option<String>) -> Option<NaiveDate> {
    s.and_then(|v| NaiveDate::parse_from_str(&v, "%Y-%m-%d").ok())
}

impl AssetRepository for SqliteStore {
    fn list_assets(&self) -> Result<Vec<Asset>, DomainError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, ticker, name, asset_type, sector, currency, is_active, created_at, updated_at
                 FROM assets WHERE is_active = 1 ORDER BY ticker ASC",
            )
            .map_err(map_sql)?;
        let rows = stmt
            .query_map([], |r| {
                let ticker_s: String = r.get(1)?;
                let type_s: String = r.get(3)?;
                Ok(Asset {
                    id: r.get(0)?,
                    ticker: B3Ticker::new(&ticker_s).unwrap_or_else(|_| B3Ticker::new("PETR4").unwrap()),
                    name: r.get(2)?,
                    asset_type: AssetType::from_db(&type_s),
                    sector: r.get(4)?,
                    currency: r.get(5)?,
                    is_active: r.get::<_, i64>(6)? != 0,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                })
            })
            .map_err(map_sql)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql)
    }

    fn get_asset(&self, asset_id: i64) -> Result<Asset, DomainError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, ticker, name, asset_type, sector, currency, is_active, created_at, updated_at
             FROM assets WHERE id = ?1",
            params![asset_id],
            |r| {
                let ticker_s: String = r.get(1)?;
                let type_s: String = r.get(3)?;
                Ok(Asset {
                    id: r.get(0)?,
                    ticker: B3Ticker::new(&ticker_s).unwrap_or_else(|_| B3Ticker::new("PETR4").unwrap()),
                    name: r.get(2)?,
                    asset_type: AssetType::from_db(&type_s),
                    sector: r.get(4)?,
                    currency: r.get(5)?,
                    is_active: r.get::<_, i64>(6)? != 0,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                })
            },
        )
        .optional()
        .map_err(map_sql)?
        .ok_or_else(|| DomainError::NotFound(format!("Ativo id={asset_id}")))
    }

    fn find_by_ticker(&self, ticker: &B3Ticker) -> Result<Option<Asset>, DomainError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT id, ticker, name, asset_type, sector, currency, is_active, created_at, updated_at
             FROM assets WHERE ticker = ?1",
            params![ticker.as_str()],
            |r| {
                let ticker_s: String = r.get(1)?;
                let type_s: String = r.get(3)?;
                Ok(Asset {
                    id: r.get(0)?,
                    ticker: B3Ticker::new(&ticker_s).unwrap_or_else(|_| B3Ticker::new("PETR4").unwrap()),
                    name: r.get(2)?,
                    asset_type: AssetType::from_db(&type_s),
                    sector: r.get(4)?,
                    currency: r.get(5)?,
                    is_active: r.get::<_, i64>(6)? != 0,
                    created_at: r.get(7)?,
                    updated_at: r.get(8)?,
                })
            },
        )
        .optional()
        .map_err(map_sql)
    }

    fn upsert_asset(
        &self,
        ticker: &B3Ticker,
        name: &str,
        asset_type: AssetType,
        sector: Option<&str>,
    ) -> Result<Asset, DomainError> {
        {
            let conn = self.lock()?;
            conn.execute(
                "INSERT INTO assets (ticker, name, asset_type, sector, currency)
                 VALUES (?1, ?2, ?3, ?4, 'BRL')
                 ON CONFLICT(ticker) DO UPDATE SET
                   name = excluded.name,
                   asset_type = excluded.asset_type,
                   sector = COALESCE(excluded.sector, assets.sector),
                   is_active = 1,
                   updated_at = datetime('now')",
                params![ticker.as_str(), name, asset_type.as_str(), sector],
            )
            .map_err(map_sql)?;
        }
        self.find_by_ticker(ticker)?
            .ok_or_else(|| DomainError::Persistence("Falha ao reler ativo recém-criado".into()))
    }

    fn delete_asset(&self, asset_id: i64) -> Result<(), DomainError> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM assets WHERE id = ?1", params![asset_id])
            .map_err(map_sql)?;
        Ok(())
    }
}

impl PortfolioRepository for SqliteStore {
    fn get_position(&self, asset_id: i64) -> Result<Option<PositionState>, DomainError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT asset_id, quantity, average_price, cost_basis, realized_pnl,
                    accrued_dividends_net, adjusted_average_price, fractional_remainder,
                    first_position_date, notes
             FROM positions WHERE asset_id = ?1",
            params![asset_id],
            |r| {
                let qty: String = r.get(1)?;
                let pm: Option<String> = r.get(2)?;
                let cost: String = r.get(3)?;
                let rpnl: String = r.get(4)?;
                let div: String = r.get(5)?;
                let adj_pm: Option<String> = r.get(6)?;
                let frac: String = r.get(7)?;
                let fdate: Option<String> = r.get(8)?;
                Ok(PositionState {
                    asset_id: r.get(0)?,
                    quantity: parse_dec(&qty),
                    average_price: parse_opt_dec(pm),
                    cost_basis: parse_dec(&cost),
                    realized_pnl: parse_dec(&rpnl),
                    accrued_dividends_net: parse_dec(&div),
                    adjusted_average_price: parse_opt_dec(adj_pm),
                    fractional_remainder: parse_dec(&frac),
                    first_position_date: parse_opt_date(fdate),
                    notes: r.get(9)?,
                })
            },
        )
        .optional()
        .map_err(map_sql)
    }

    fn save_position(&self, s: &PositionState) -> Result<(), DomainError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO positions (
                asset_id, quantity, average_price, cost_basis, realized_pnl,
                accrued_dividends_net, adjusted_average_price, fractional_remainder,
                first_position_date, notes, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, datetime('now'))
             ON CONFLICT(asset_id) DO UPDATE SET
                quantity = excluded.quantity,
                average_price = excluded.average_price,
                cost_basis = excluded.cost_basis,
                realized_pnl = excluded.realized_pnl,
                accrued_dividends_net = excluded.accrued_dividends_net,
                adjusted_average_price = excluded.adjusted_average_price,
                fractional_remainder = excluded.fractional_remainder,
                first_position_date = excluded.first_position_date,
                notes = excluded.notes,
                updated_at = datetime('now')",
            params![
                s.asset_id,
                s.quantity.to_string(),
                s.average_price.map(|v| v.to_string()),
                s.cost_basis.to_string(),
                s.realized_pnl.to_string(),
                s.accrued_dividends_net.to_string(),
                s.adjusted_average_price.map(|v| v.to_string()),
                s.fractional_remainder.to_string(),
                s.first_position_date.map(|d| d.format("%Y-%m-%d").to_string()),
                s.notes,
            ],
        )
        .map_err(map_sql)?;
        Ok(())
    }

    fn list_transactions(&self, asset_id: i64) -> Result<Vec<PortfolioTransaction>, DomainError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, asset_id, tx_type, trade_date, quantity, unit_price, fees, notes, created_at
                 FROM portfolio_transactions WHERE asset_id = ?1
                 ORDER BY trade_date ASC, id ASC",
            )
            .map_err(map_sql)?;
        let rows = stmt
            .query_map(params![asset_id], |r| {
                let ty: String = r.get(2)?;
                let dt: String = r.get(3)?;
                let qty: String = r.get(4)?;
                let up: Option<String> = r.get(5)?;
                let fees: String = r.get(6)?;
                Ok(PortfolioTransaction {
                    id: r.get(0)?,
                    asset_id: r.get(1)?,
                    tx_type: TransactionType::from_db(&ty),
                    trade_date: parse_date(&dt),
                    quantity: parse_dec(&qty),
                    unit_price: parse_opt_dec(up),
                    fees: parse_dec(&fees),
                    notes: r.get(7)?,
                    created_at: r.get(8)?,
                })
            })
            .map_err(map_sql)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql)
    }

    fn replace_baseline(&self, rec: &NewTransactionRecord) -> Result<PortfolioTransaction, DomainError> {
        let conn = self.lock()?;
        conn.execute(
            "DELETE FROM portfolio_transactions WHERE asset_id = ?1 AND tx_type = 'BASELINE'",
            params![rec.asset_id],
        )
        .map_err(map_sql)?;
        conn.execute(
            "INSERT INTO portfolio_transactions (asset_id, tx_type, trade_date, quantity, unit_price, fees, notes)
             VALUES (?1, 'BASELINE', ?2, ?3, ?4, ?5, ?6)",
            params![
                rec.asset_id,
                rec.trade_date.format("%Y-%m-%d").to_string(),
                rec.quantity.to_string(),
                rec.unit_price.map(|v| v.to_string()),
                rec.fees.to_string(),
                rec.notes,
            ],
        )
        .map_err(map_sql)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, asset_id, tx_type, trade_date, quantity, unit_price, fees, notes, created_at
             FROM portfolio_transactions WHERE id = ?1",
            params![id],
            |r| {
                let ty: String = r.get(2)?;
                let dt: String = r.get(3)?;
                let qty: String = r.get(4)?;
                let up: Option<String> = r.get(5)?;
                let fees: String = r.get(6)?;
                Ok(PortfolioTransaction {
                    id: r.get(0)?,
                    asset_id: r.get(1)?,
                    tx_type: TransactionType::from_db(&ty),
                    trade_date: parse_date(&dt),
                    quantity: parse_dec(&qty),
                    unit_price: parse_opt_dec(up),
                    fees: parse_dec(&fees),
                    notes: r.get(7)?,
                    created_at: r.get(8)?,
                })
            },
        )
        .map_err(map_sql)
    }

    fn insert_transaction(&self, rec: &NewTransactionRecord) -> Result<PortfolioTransaction, DomainError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO portfolio_transactions (asset_id, tx_type, trade_date, quantity, unit_price, fees, notes)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                rec.asset_id,
                rec.tx_type.as_str(),
                rec.trade_date.format("%Y-%m-%d").to_string(),
                rec.quantity.to_string(),
                rec.unit_price.map(|v| v.to_string()),
                rec.fees.to_string(),
                rec.notes,
            ],
        )
        .map_err(map_sql)?;
        let id = conn.last_insert_rowid();
        conn.query_row(
            "SELECT id, asset_id, tx_type, trade_date, quantity, unit_price, fees, notes, created_at
             FROM portfolio_transactions WHERE id = ?1",
            params![id],
            |r| {
                let ty: String = r.get(2)?;
                let dt: String = r.get(3)?;
                let qty: String = r.get(4)?;
                let up: Option<String> = r.get(5)?;
                let fees: String = r.get(6)?;
                Ok(PortfolioTransaction {
                    id: r.get(0)?,
                    asset_id: r.get(1)?,
                    tx_type: TransactionType::from_db(&ty),
                    trade_date: parse_date(&dt),
                    quantity: parse_dec(&qty),
                    unit_price: parse_opt_dec(up),
                    fees: parse_dec(&fees),
                    notes: r.get(7)?,
                    created_at: r.get(8)?,
                })
            },
        )
        .map_err(map_sql)
    }

    fn delete_transaction(&self, tx_id: i64) -> Result<i64, DomainError> {
        let conn = self.lock()?;
        let asset_id: i64 = conn
            .query_row(
                "SELECT asset_id FROM portfolio_transactions WHERE id = ?1",
                params![tx_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(map_sql)?
            .ok_or_else(|| DomainError::NotFound(format!("Transação id={tx_id}")))?;
        conn.execute("DELETE FROM portfolio_transactions WHERE id = ?1", params![tx_id])
            .map_err(map_sql)?;
        Ok(asset_id)
    }
}

impl CandleRepository for SqliteStore {
    fn upsert_candles(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        candles: &[Candle],
    ) -> Result<usize, DomainError> {
        let mut conn = self.lock()?;
        let tx = conn.transaction().map_err(map_sql)?;
        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO candles (asset_id, interval, timestamp, open, high, low, close, volume, financial_volume, adj_close)
                     VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)
                     ON CONFLICT(asset_id, interval, timestamp) DO UPDATE SET
                        open = excluded.open,
                        high = excluded.high,
                        low = excluded.low,
                        close = excluded.close,
                        volume = excluded.volume,
                        financial_volume = excluded.financial_volume,
                        adj_close = excluded.adj_close",
                )
                .map_err(map_sql)?;
            for c in candles {
                stmt.execute(params![
                    asset_id,
                    interval.as_str(),
                    c.timestamp,
                    c.open,
                    c.high,
                    c.low,
                    c.close,
                    c.volume,
                    c.financial_volume,
                    c.adj_close,
                ])
                .map_err(map_sql)?;
            }
        }
        tx.commit().map_err(map_sql)?;
        Ok(candles.len())
    }

    fn list_candles(
        &self,
        asset_id: i64,
        interval: CandleInterval,
    ) -> Result<Vec<Candle>, DomainError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT timestamp, open, high, low, close, volume, financial_volume, adj_close
                 FROM candles WHERE asset_id = ?1 AND interval = ?2 ORDER BY timestamp ASC",
            )
            .map_err(map_sql)?;
        let rows = stmt
            .query_map(params![asset_id, interval.as_str()], |r| {
                Ok(Candle {
                    timestamp: r.get(0)?,
                    open: r.get(1)?,
                    high: r.get(2)?,
                    low: r.get(3)?,
                    close: r.get(4)?,
                    volume: r.get(5)?,
                    financial_volume: r.get(6)?,
                    adj_close: r.get(7)?,
                })
            })
            .map_err(map_sql)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql)
    }

    fn get_latest_two_daily(&self, asset_id: i64) -> Result<Vec<Candle>, DomainError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT timestamp, open, high, low, close, volume, financial_volume, adj_close
                 FROM candles WHERE asset_id = ?1 AND interval = '1d'
                 ORDER BY timestamp DESC LIMIT 2",
            )
            .map_err(map_sql)?;
        let mut rows: Vec<Candle> = stmt
            .query_map(params![asset_id], |r| {
                Ok(Candle {
                    timestamp: r.get(0)?,
                    open: r.get(1)?,
                    high: r.get(2)?,
                    low: r.get(3)?,
                    close: r.get(4)?,
                    volume: r.get(5)?,
                    financial_volume: r.get(6)?,
                    adj_close: r.get(7)?,
                })
            })
            .map_err(map_sql)?
            .collect::<Result<Vec<_>, _>>()
            .map_err(map_sql)?;
        rows.reverse();
        Ok(rows)
    }
}

impl CorporateEventRepository for SqliteStore {
    fn upsert_provider_events(
        &self,
        asset_id: i64,
        events: &[NewCorporateEvent],
    ) -> Result<usize, DomainError> {
        let mut conn = self.lock()?;
        let tx = conn.transaction().map_err(map_sql)?;
        let mut count = 0usize;
        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO corporate_events (
                        asset_id, event_type, ex_date, pay_date, amount_per_share,
                        split_factor, tax_rate, is_recurring, source, is_manual_override
                     ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, 0)
                     ON CONFLICT(asset_id, event_type, ex_date, amount_per_share, source) DO NOTHING",
                )
                .map_err(map_sql)?;
            for ev in events {
                let changed = stmt
                    .execute(params![
                        asset_id,
                        ev.event_type.as_str(),
                        ev.ex_date.format("%Y-%m-%d").to_string(),
                        ev.pay_date.map(|d| d.format("%Y-%m-%d").to_string()),
                        ev.amount_per_share.to_string(),
                        ev.split_factor.map(|v| v.to_string()),
                        ev.tax_rate.to_string(),
                        if ev.is_recurring { 1 } else { 0 },
                        ev.source,
                    ])
                    .map_err(map_sql)?;
                count += changed;
            }
        }
        tx.commit().map_err(map_sql)?;
        Ok(count)
    }

    fn upsert_manual_event(
        &self,
        rec: &UpsertCorporateEventRecord,
    ) -> Result<CorporateEvent, DomainError> {
        let conn = self.lock()?;
        let id = if let Some(existing_id) = rec.id {
            conn.execute(
                "UPDATE corporate_events SET
                    event_type = ?1, ex_date = ?2, pay_date = ?3, amount_per_share = ?4,
                    split_factor = ?5, tax_rate = ?6, is_recurring = ?7, is_manual_override = 1
                 WHERE id = ?8",
                params![
                    rec.event_type.as_str(),
                    rec.ex_date.format("%Y-%m-%d").to_string(),
                    rec.pay_date.map(|d| d.format("%Y-%m-%d").to_string()),
                    rec.amount_per_share.to_string(),
                    rec.split_factor.map(|v| v.to_string()),
                    rec.tax_rate.to_string(),
                    if rec.is_recurring { 1 } else { 0 },
                    existing_id,
                ],
            )
            .map_err(map_sql)?;
            existing_id
        } else {
            conn.execute(
                "INSERT INTO corporate_events (
                    asset_id, event_type, ex_date, pay_date, amount_per_share,
                    split_factor, tax_rate, is_recurring, source, is_manual_override
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'manual', 1)",
                params![
                    rec.asset_id,
                    rec.event_type.as_str(),
                    rec.ex_date.format("%Y-%m-%d").to_string(),
                    rec.pay_date.map(|d| d.format("%Y-%m-%d").to_string()),
                    rec.amount_per_share.to_string(),
                    rec.split_factor.map(|v| v.to_string()),
                    rec.tax_rate.to_string(),
                    if rec.is_recurring { 1 } else { 0 },
                ],
            )
            .map_err(map_sql)?;
            conn.last_insert_rowid()
        };

        conn.query_row(
            "SELECT id, asset_id, event_type, ex_date, pay_date, amount_per_share,
                    split_factor, tax_rate, is_recurring, source, is_manual_override
             FROM corporate_events WHERE id = ?1",
            params![id],
            map_event_row,
        )
        .map_err(map_sql)
    }

    fn list_events(&self, asset_id: i64) -> Result<Vec<CorporateEvent>, DomainError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, asset_id, event_type, ex_date, pay_date, amount_per_share,
                        split_factor, tax_rate, is_recurring, source, is_manual_override
                 FROM corporate_events WHERE asset_id = ?1 ORDER BY ex_date ASC, id ASC",
            )
            .map_err(map_sql)?;
        let rows = stmt
            .query_map(params![asset_id], map_event_row)
            .map_err(map_sql)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql)
    }
}

fn map_event_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<CorporateEvent> {
    let ty: String = r.get(2)?;
    let ex: String = r.get(3)?;
    let pay: Option<String> = r.get(4)?;
    let amt: String = r.get(5)?;
    let sf: Option<String> = r.get(6)?;
    let tax: String = r.get(7)?;
    Ok(CorporateEvent {
        id: r.get(0)?,
        asset_id: r.get(1)?,
        event_type: CorporateEventType::from_db(&ty),
        ex_date: parse_date(&ex),
        pay_date: parse_opt_date(pay),
        amount_per_share: parse_dec(&amt),
        split_factor: parse_opt_dec(sf),
        tax_rate: parse_dec(&tax),
        is_recurring: r.get::<_, i64>(8)? != 0,
        source: r.get(9)?,
        is_manual_override: r.get::<_, i64>(10)? != 0,
    })
}

impl DrawingRepository for SqliteStore {
    fn list_drawings(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        snapshot_id: Option<i64>,
    ) -> Result<Vec<ChartDrawing>, DomainError> {
        let conn = self.lock()?;
        let sql = if snapshot_id.is_some() {
            "SELECT id, asset_id, period, snapshot_id, tool_type, points_json, style_json,
                    label, visible, locked, created_at, updated_at
             FROM chart_drawings WHERE asset_id = ?1 AND period = ?2 AND snapshot_id = ?3
             ORDER BY id ASC"
        } else {
            "SELECT id, asset_id, period, snapshot_id, tool_type, points_json, style_json,
                    label, visible, locked, created_at, updated_at
             FROM chart_drawings WHERE asset_id = ?1 AND period = ?2 AND snapshot_id IS NULL
             ORDER BY id ASC"
        };
        let mut stmt = conn.prepare(sql).map_err(map_sql)?;
        let rows = if let Some(sid) = snapshot_id {
            stmt.query_map(params![asset_id, interval.as_str(), sid], map_drawing_row)
                .map_err(map_sql)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(map_sql)?
        } else {
            stmt.query_map(params![asset_id, interval.as_str()], map_drawing_row)
                .map_err(map_sql)?
                .collect::<Result<Vec<_>, _>>()
                .map_err(map_sql)?
        };
        Ok(rows)
    }

    fn save_drawing(&self, rec: &UpsertDrawingRecord) -> Result<ChartDrawing, DomainError> {
        let conn = self.lock()?;
        let pts_json = serde_json::to_string(&rec.points)
            .map_err(|e| DomainError::Validation(e.to_string()))?;
        let style_json = serde_json::to_string(&rec.style)
            .map_err(|e| DomainError::Validation(e.to_string()))?;

        let id = if let Some(existing_id) = rec.id {
            conn.execute(
                "UPDATE chart_drawings SET
                    tool_type = ?1, points_json = ?2, style_json = ?3,
                    label = ?4, visible = ?5, locked = ?6, updated_at = datetime('now')
                 WHERE id = ?7",
                params![
                    rec.tool_type.as_str(),
                    pts_json,
                    style_json,
                    rec.label,
                    if rec.visible { 1 } else { 0 },
                    if rec.locked { 1 } else { 0 },
                    existing_id,
                ],
            )
            .map_err(map_sql)?;
            existing_id
        } else {
            conn.execute(
                "INSERT INTO chart_drawings (
                    asset_id, period, snapshot_id, tool_type, points_json, style_json,
                    label, visible, locked
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9)",
                params![
                    rec.asset_id,
                    rec.interval.as_str(),
                    rec.snapshot_id,
                    rec.tool_type.as_str(),
                    pts_json,
                    style_json,
                    rec.label,
                    if rec.visible { 1 } else { 0 },
                    if rec.locked { 1 } else { 0 },
                ],
            )
            .map_err(map_sql)?;
            conn.last_insert_rowid()
        };

        conn.query_row(
            "SELECT id, asset_id, period, snapshot_id, tool_type, points_json, style_json,
                    label, visible, locked, created_at, updated_at
             FROM chart_drawings WHERE id = ?1",
            params![id],
            map_drawing_row,
        )
        .map_err(map_sql)
    }

    fn clone_active_to_snapshot(
        &self,
        asset_id: i64,
        interval: CandleInterval,
        snapshot_id: i64,
    ) -> Result<usize, DomainError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO chart_drawings (
                asset_id, period, snapshot_id, tool_type, points_json, style_json,
                label, visible, locked
             )
             SELECT asset_id, period, ?3, tool_type, points_json, style_json,
                    label, visible, 1
             FROM chart_drawings
             WHERE asset_id = ?1 AND period = ?2 AND snapshot_id IS NULL",
            params![asset_id, interval.as_str(), snapshot_id],
        )
        .map_err(map_sql)
    }

    fn delete_drawing(&self, drawing_id: i64) -> Result<(), DomainError> {
        let conn = self.lock()?;
        conn.execute("DELETE FROM chart_drawings WHERE id = ?1", params![drawing_id])
            .map_err(map_sql)?;
        Ok(())
    }
}

fn map_drawing_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ChartDrawing> {
    let period_s: String = r.get(2)?;
    let tool_s: String = r.get(4)?;
    let pts_s: String = r.get(5)?;
    let style_s: String = r.get(6)?;
    let points: Vec<AnchorPoint> = serde_json::from_str(&pts_s).unwrap_or_default();
    let style: DrawingStyle = serde_json::from_str(&style_s).unwrap_or_default();
    Ok(ChartDrawing {
        id: r.get(0)?,
        asset_id: r.get(1)?,
        interval: CandleInterval::from_db(&period_s),
        snapshot_id: r.get(3)?,
        tool_type: DrawingToolType::from_db(&tool_s),
        points,
        style,
        label: r.get(7)?,
        visible: r.get::<_, i64>(8)? != 0,
        locked: r.get::<_, i64>(9)? != 0,
        created_at: r.get(10)?,
        updated_at: r.get(11)?,
    })
}

impl SnapshotRepository for SqliteStore {
    fn create_snapshot(&self, rec: &NewSnapshotRecord) -> Result<ChartSnapshot, DomainError> {
        let id = {
            let conn = self.lock()?;
            conn.execute(
                "INSERT INTO chart_snapshots (
                    asset_id, period, title, thesis, direction, ref_price,
                    target_price, stop_price, visible_from, visible_to,
                    indicators_state_json, preview_image_path
                 ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12)",
                params![
                    rec.asset_id,
                    rec.interval.as_str(),
                    rec.title,
                    rec.thesis,
                    rec.direction.as_str(),
                    rec.ref_price,
                    rec.target_price,
                    rec.stop_price,
                    rec.visible_from,
                    rec.visible_to,
                    rec.indicators_state_json,
                    rec.preview_image_path,
                ],
            )
            .map_err(map_sql)?;
            conn.last_insert_rowid()
        };
        self.get_snapshot(id)
    }

    fn get_snapshot(&self, snapshot_id: i64) -> Result<ChartSnapshot, DomainError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT s.id, s.asset_id, a.ticker, s.period, s.title, s.thesis, s.direction,
                    s.ref_price, s.target_price, s.stop_price, s.visible_from, s.visible_to,
                    s.indicators_state_json, s.outcome_status, s.outcome_price, s.evaluated_at,
                    s.preview_image_path, s.created_at
             FROM chart_snapshots s
             JOIN assets a ON a.id = s.asset_id
             WHERE s.id = ?1",
            params![snapshot_id],
            map_snapshot_row,
        )
        .optional()
        .map_err(map_sql)?
        .ok_or_else(|| DomainError::NotFound(format!("Snapshot id={snapshot_id}")))
    }

    fn list_snapshots(
        &self,
        asset_id: Option<i64>,
        status: Option<SnapshotStatus>,
    ) -> Result<Vec<ChartSnapshot>, DomainError> {
        let conn = self.lock()?;
        let mut sql = String::from(
            "SELECT s.id, s.asset_id, a.ticker, s.period, s.title, s.thesis, s.direction,
                    s.ref_price, s.target_price, s.stop_price, s.visible_from, s.visible_to,
                    s.indicators_state_json, s.outcome_status, s.outcome_price, s.evaluated_at,
                    s.preview_image_path, s.created_at
             FROM chart_snapshots s
             JOIN assets a ON a.id = s.asset_id
             WHERE 1=1",
        );
        let mut bind: Vec<Box<dyn rusqlite::ToSql>> = Vec::new();
        if let Some(aid) = asset_id {
            sql.push_str(" AND s.asset_id = ?");
            bind.push(Box::new(aid));
        }
        if let Some(st) = status {
            sql.push_str(" AND s.outcome_status = ?");
            bind.push(Box::new(st.as_str().to_string()));
        }
        sql.push_str(" ORDER BY s.created_at DESC, s.id DESC");
        let mut stmt = conn.prepare(&sql).map_err(map_sql)?;
        let params_refs: Vec<&dyn rusqlite::ToSql> = bind.iter().map(|b| b.as_ref()).collect();
        let rows = stmt
            .query_map(params_refs.as_slice(), map_snapshot_row)
            .map_err(map_sql)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql)
    }

    fn update_evaluation(
        &self,
        snapshot_id: i64,
        status: SnapshotStatus,
        outcome_price: Option<f64>,
    ) -> Result<ChartSnapshot, DomainError> {
        {
            let conn = self.lock()?;
            conn.execute(
                "UPDATE chart_snapshots SET
                    outcome_status = ?1, outcome_price = ?2, evaluated_at = datetime('now')
                 WHERE id = ?3",
                params![status.as_str(), outcome_price, snapshot_id],
            )
            .map_err(map_sql)?;
        }
        self.get_snapshot(snapshot_id)
    }

    fn count_open_by_asset(&self, asset_id: i64) -> Result<i64, DomainError> {
        let conn = self.lock()?;
        conn.query_row(
            "SELECT COUNT(*) FROM chart_snapshots WHERE asset_id = ?1 AND outcome_status = 'OPEN'",
            params![asset_id],
            |r| r.get(0),
        )
        .map_err(map_sql)
    }

    fn delete_snapshot(&self, snapshot_id: i64) -> Result<Option<String>, DomainError> {
        let conn = self.lock()?;
        let preview: Option<String> = conn
            .query_row(
                "SELECT preview_image_path FROM chart_snapshots WHERE id = ?1",
                params![snapshot_id],
                |r| r.get(0),
            )
            .optional()
            .map_err(map_sql)?
            .flatten();
        conn.execute("DELETE FROM chart_snapshots WHERE id = ?1", params![snapshot_id])
            .map_err(map_sql)?;
        Ok(preview)
    }
}

fn map_snapshot_row(r: &rusqlite::Row<'_>) -> rusqlite::Result<ChartSnapshot> {
    let period_s: String = r.get(3)?;
    let dir_s: String = r.get(6)?;
    let st_s: String = r.get(13)?;
    Ok(ChartSnapshot {
        id: r.get(0)?,
        asset_id: r.get(1)?,
        ticker: r.get(2)?,
        interval: CandleInterval::from_db(&period_s),
        title: r.get(4)?,
        thesis: r.get(5)?,
        direction: SnapshotDirection::from_db(&dir_s),
        ref_price: r.get(7)?,
        target_price: r.get(8)?,
        stop_price: r.get(9)?,
        visible_from: r.get(10)?,
        visible_to: r.get(11)?,
        indicators_state_json: r.get(12)?,
        outcome_status: SnapshotStatus::from_db(&st_s),
        outcome_price: r.get(14)?,
        evaluated_at: r.get(15)?,
        preview_image_path: r.get(16)?,
        created_at: r.get(17)?,
    })
}

impl ScenarioRepository for SqliteStore {
    fn list_scenarios(&self, asset_id: i64) -> Result<Vec<ProfitScenario>, DomainError> {
        let conn = self.lock()?;
        let mut stmt = conn
            .prepare(
                "SELECT id, asset_id, scenario_name, target_price, expected_annual_dps,
                        growth_rate_pct, horizon_months
                 FROM profit_scenarios WHERE asset_id = ?1 ORDER BY scenario_name ASC",
            )
            .map_err(map_sql)?;
        let rows = stmt
            .query_map(params![asset_id], |r| {
                let tp: Option<String> = r.get(3)?;
                let dps: Option<String> = r.get(4)?;
                let gr: String = r.get(5)?;
                Ok(ProfitScenario {
                    id: r.get(0)?,
                    asset_id: r.get(1)?,
                    scenario_name: r.get(2)?,
                    target_price: parse_opt_dec(tp),
                    expected_annual_dps: parse_opt_dec(dps),
                    growth_rate_pct: parse_dec(&gr),
                    horizon_months: r.get::<_, i64>(6)? as u32,
                })
            })
            .map_err(map_sql)?;
        rows.collect::<Result<Vec<_>, _>>().map_err(map_sql)
    }

    fn upsert_scenario(&self, rec: &UpsertScenarioRecord) -> Result<ProfitScenario, DomainError> {
        let conn = self.lock()?;
        conn.execute(
            "INSERT INTO profit_scenarios (
                asset_id, scenario_name, target_price, expected_annual_dps,
                growth_rate_pct, horizon_months, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, datetime('now'))
             ON CONFLICT(asset_id, scenario_name) DO UPDATE SET
                target_price = excluded.target_price,
                expected_annual_dps = excluded.expected_annual_dps,
                growth_rate_pct = excluded.growth_rate_pct,
                horizon_months = excluded.horizon_months,
                updated_at = datetime('now')",
            params![
                rec.asset_id,
                rec.scenario_name,
                rec.target_price.map(|v| v.to_string()),
                rec.expected_annual_dps.map(|v| v.to_string()),
                rec.growth_rate_pct.to_string(),
                rec.horizon_months as i64,
            ],
        )
        .map_err(map_sql)?;

        conn.query_row(
            "SELECT id, asset_id, scenario_name, target_price, expected_annual_dps,
                    growth_rate_pct, horizon_months
             FROM profit_scenarios WHERE asset_id = ?1 AND scenario_name = ?2",
            params![rec.asset_id, rec.scenario_name],
            |r| {
                let tp: Option<String> = r.get(3)?;
                let dps: Option<String> = r.get(4)?;
                let gr: String = r.get(5)?;
                Ok(ProfitScenario {
                    id: r.get(0)?,
                    asset_id: r.get(1)?,
                    scenario_name: r.get(2)?,
                    target_price: parse_opt_dec(tp),
                    expected_annual_dps: parse_opt_dec(dps),
                    growth_rate_pct: parse_dec(&gr),
                    horizon_months: r.get::<_, i64>(6)? as u32,
                })
            },
        )
        .map_err(map_sql)
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rust_decimal_macros::dec;

    #[test]
    fn sqlite_roundtrip_asset_transactions_drawings_and_snapshots() {
        let store = SqliteStore::open_in_memory().unwrap();
        let ticker = B3Ticker::new("PETR4").unwrap();
        let asset = store
            .upsert_asset(&ticker, "Petrobras PN", AssetType::Stock, Some("Petróleo"))
            .unwrap();

        let _ = store
            .replace_baseline(&NewTransactionRecord {
                asset_id: asset.id,
                tx_type: TransactionType::Baseline,
                trade_date: NaiveDate::from_ymd_opt(2025, 1, 10).unwrap(),
                quantity: dec!(0),
                unit_price: None,
                fees: dec!(0),
                notes: Some("Acompanhamento".into()),
            })
            .unwrap();
        assert_eq!(store.list_transactions(asset.id).unwrap().len(), 1);

        let drawing = store
            .save_drawing(&UpsertDrawingRecord {
                id: None,
                asset_id: asset.id,
                interval: CandleInterval::Daily,
                snapshot_id: None,
                tool_type: DrawingToolType::Hline,
                points: vec![AnchorPoint { time: 1700000000, price: 36.5 }],
                style: DrawingStyle::default(),
                label: Some("Suporte".into()),
                visible: true,
                locked: false,
            })
            .unwrap();
        assert_eq!(drawing.label.as_deref(), Some("Suporte"));

        let snap = store
            .create_snapshot(&NewSnapshotRecord {
                asset_id: asset.id,
                interval: CandleInterval::Daily,
                title: "Rompimento".into(),
                thesis: "Teste acima da resistência".into(),
                direction: SnapshotDirection::Bullish,
                ref_price: 36.5,
                target_price: Some(42.0),
                stop_price: Some(34.0),
                visible_from: None,
                visible_to: None,
                indicators_state_json: "{}".into(),
                preview_image_path: None,
            })
            .unwrap();
        assert_eq!(
            store
                .clone_active_to_snapshot(asset.id, CandleInterval::Daily, snap.id)
                .unwrap(),
            1
        );
        assert_eq!(
            store
                .list_drawings(asset.id, CandleInterval::Daily, Some(snap.id))
                .unwrap()
                .len(),
            1
        );
    }

    #[test]
    fn migrates_v1_schema_preserving_data_and_enabling_intraday() {
        let conn = Connection::open_in_memory().unwrap();
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
             CREATE TABLE assets (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 ticker TEXT NOT NULL UNIQUE,
                 name TEXT NOT NULL DEFAULT '',
                 asset_type TEXT NOT NULL DEFAULT 'STOCK',
                 sector TEXT,
                 currency TEXT NOT NULL DEFAULT 'BRL',
                 is_active INTEGER NOT NULL DEFAULT 1,
                 created_at TEXT NOT NULL DEFAULT (datetime('now')),
                 updated_at TEXT NOT NULL DEFAULT (datetime('now'))
             );
             CREATE TABLE candles (
                 asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
                 interval TEXT NOT NULL CHECK (interval IN ('1d', '1wk', '1mo')),
                 timestamp INTEGER NOT NULL,
                 open REAL NOT NULL, high REAL NOT NULL, low REAL NOT NULL, close REAL NOT NULL,
                 volume REAL NOT NULL, financial_volume REAL, adj_close REAL,
                 PRIMARY KEY (asset_id, interval, timestamp)
             );
             CREATE TABLE chart_snapshots (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
                 period TEXT NOT NULL CHECK (period IN ('1D', '1W', '1M', '1A', 'TOTAL')),
                 title TEXT NOT NULL, thesis TEXT NOT NULL DEFAULT '',
                 direction TEXT NOT NULL DEFAULT 'NEUTRAL', ref_price REAL NOT NULL,
                 target_price REAL, stop_price REAL, visible_from INTEGER, visible_to INTEGER,
                 indicators_state_json TEXT NOT NULL, outcome_status TEXT NOT NULL DEFAULT 'OPEN',
                 outcome_price REAL, evaluated_at TEXT, preview_image_path TEXT,
                 created_at TEXT NOT NULL DEFAULT (datetime('now'))
             );
             CREATE TABLE chart_drawings (
                 id INTEGER PRIMARY KEY AUTOINCREMENT,
                 asset_id INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
                 period TEXT NOT NULL CHECK (period IN ('1D', '1W', '1M', '1A', 'TOTAL')),
                 snapshot_id INTEGER REFERENCES chart_snapshots(id) ON DELETE CASCADE,
                 tool_type TEXT NOT NULL CHECK (tool_type IN ('HLINE', 'HZONE', 'TRENDLINE', 'RAY', 'CHANNEL', 'FIB_RETRACE', 'FREE_LINE')),
                 points_json TEXT NOT NULL, style_json TEXT NOT NULL, label TEXT,
                 visible INTEGER NOT NULL DEFAULT 1, locked INTEGER NOT NULL DEFAULT 0,
                 created_at TEXT NOT NULL DEFAULT (datetime('now')),
                 updated_at TEXT NOT NULL DEFAULT (datetime('now'))
             );
             INSERT INTO assets (ticker, name) VALUES ('VALE3', 'Vale ON');
             INSERT INTO candles (asset_id, interval, timestamp, open, high, low, close, volume)
                 VALUES (1, '1d', 1700000000, 60.0, 62.0, 59.0, 61.5, 1000.0);
             INSERT INTO chart_snapshots (asset_id, period, title, ref_price, indicators_state_json)
                 VALUES (1, '1W', 'Estudo Semanal', 61.5, '{}');
             INSERT INTO chart_drawings (asset_id, period, snapshot_id, tool_type, points_json, style_json)
                 VALUES (1, '1D', NULL, 'HLINE', '[{\"time\":1700000000,\"price\":60.0}]', '{\"color\":\"#f59e0b\",\"line_width\":2,\"line_style\":\"solid\",\"fill_color\":null,\"show_labels\":true,\"show_extensions\":false}');
             INSERT INTO chart_drawings (asset_id, period, snapshot_id, tool_type, points_json, style_json)
                 VALUES (1, '1W', 1, 'HLINE', '[{\"time\":1700000000,\"price\":61.0}]', '{\"color\":\"#2962ff\",\"line_width\":2,\"line_style\":\"solid\",\"fill_color\":null,\"show_labels\":true,\"show_extensions\":false}');",
        )
        .unwrap();

        let store = SqliteStore::init(conn).unwrap();
        assert_eq!(store.list_candles(1, CandleInterval::Daily).unwrap().len(), 1);
        assert_eq!(store.list_drawings(1, CandleInterval::Daily, None).unwrap().len(), 1);
        assert_eq!(store.list_drawings(1, CandleInterval::Weekly, Some(1)).unwrap().len(), 1);

        // Confirma que novos candles intradiários (1h e 15m) são aceitos sem erro de CHECK constraint
        let saved = store
            .upsert_candles(
                1,
                CandleInterval::OneHour,
                &[Candle {
                    timestamp: 1700050000,
                    open: 61.5,
                    high: 62.0,
                    low: 61.0,
                    close: 61.8,
                    volume: 500.0,
                    financial_volume: None,
                    adj_close: None,
                }],
            )
            .unwrap();
        assert_eq!(saved, 1);
        assert_eq!(store.list_candles(1, CandleInterval::OneHour).unwrap().len(), 1);
    }
}
