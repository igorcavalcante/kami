use std::sync::Arc;

use chrono::{DateTime, Utc};

use crate::domain::entities::market::CandleInterval;
use crate::domain::entities::snapshot::{
    ChartSnapshot, SnapshotDetail, SnapshotDirection, SnapshotEvaluation, SnapshotStatus,
};
use crate::domain::error::DomainError;
use crate::domain::services::price_adjuster::adjust_candles;
use crate::ports::repositories::{
    CandleRepository, CorporateEventRepository, DrawingRepository, NewSnapshotRecord,
    SnapshotRepository,
};
use crate::ports::snapshot_storage_port::SnapshotStoragePort;

pub struct SnapshotService {
    snapshots: Arc<dyn SnapshotRepository>,
    drawings: Arc<dyn DrawingRepository>,
    candles: Arc<dyn CandleRepository>,
    events: Arc<dyn CorporateEventRepository>,
    storage: Arc<dyn SnapshotStoragePort>,
}

impl SnapshotService {
    pub fn new(
        snapshots: Arc<dyn SnapshotRepository>,
        drawings: Arc<dyn DrawingRepository>,
        candles: Arc<dyn CandleRepository>,
        events: Arc<dyn CorporateEventRepository>,
        storage: Arc<dyn SnapshotStoragePort>,
    ) -> Self {
        Self {
            snapshots,
            drawings,
            candles,
            events,
            storage,
        }
    }

    pub fn create_snapshot(
        &self,
        mut record: NewSnapshotRecord,
        png_base64: Option<String>,
    ) -> Result<ChartSnapshot, DomainError> {
        if record.title.trim().is_empty() {
            return Err(DomainError::Validation(
                "O estudo precisa de um título.".into(),
            ));
        }

        if let Some(b64) = png_base64 {
            if !b64.trim().is_empty() {
                let stem = format!(
                    "snap_{}_{}",
                    record.asset_id,
                    Utc::now().timestamp_millis()
                );
                let saved_path = self.storage.save_png(&stem, &b64)?;
                record.preview_image_path = Some(saved_path);
            }
        }

        let created = self.snapshots.create_snapshot(&record)?;
        self.drawings
            .clone_active_to_snapshot(created.asset_id, created.interval, created.id)?;
        Ok(created)
    }

    pub fn list_snapshots(
        &self,
        asset_id: Option<i64>,
        status: Option<SnapshotStatus>,
    ) -> Result<Vec<ChartSnapshot>, DomainError> {
        self.snapshots.list_snapshots(asset_id, status)
    }

    pub fn get_snapshot_detail(&self, snapshot_id: i64) -> Result<SnapshotDetail, DomainError> {
        let snapshot = self.snapshots.get_snapshot(snapshot_id)?;
        let drawings = self
            .drawings
            .list_drawings(snapshot.asset_id, snapshot.interval, Some(snapshot.id))?;
        let preview_base64 = match snapshot.preview_image_path.as_deref() {
            Some(path) => self.storage.load_png_base64(path)?,
            None => None,
        };
        Ok(SnapshotDetail {
            snapshot,
            drawings,
            preview_base64,
        })
    }

    pub fn evaluate_snapshot(
        &self,
        snapshot_id: i64,
        manual_status: Option<SnapshotStatus>,
    ) -> Result<SnapshotEvaluation, DomainError> {
        let snapshot = self.snapshots.get_snapshot(snapshot_id)?;
        let daily = self
            .candles
            .list_candles(snapshot.asset_id, CandleInterval::Daily)?;
        let events = self.events.list_events(snapshot.asset_id)?;
        let adjusted = adjust_candles(&daily, &events, true);

        let created_ts = DateTime::parse_from_rfc3339(&snapshot.created_at)
            .map(|d| d.timestamp())
            .or_else(|_| {
                chrono::NaiveDateTime::parse_from_str(&snapshot.created_at, "%Y-%m-%d %H:%M:%S")
                    .map(|nd| nd.and_utc().timestamp())
            })
            .unwrap_or(0);

        let current_price = adjusted.last().map(|c| c.close);
        let since_candles: Vec<_> = adjusted
            .iter()
            .filter(|c| c.timestamp >= created_ts)
            .collect();

        let change_pct = current_price.and_then(|cp| {
            if snapshot.ref_price > 0.0 {
                Some((((cp - snapshot.ref_price) / snapshot.ref_price) * 10_000.0).round() / 100.0)
            } else {
                None
            }
        });

        let (mfe, mae, target_touched, stop_touched) = if !since_candles.is_empty() && snapshot.ref_price > 0.0 {
            let max_high = since_candles.iter().map(|c| c.high).fold(f64::NEG_INFINITY, f64::max);
            let min_low = since_candles.iter().map(|c| c.low).fold(f64::INFINITY, f64::min);

            match snapshot.direction {
                SnapshotDirection::Bearish => {
                    let mfe = ((snapshot.ref_price - min_low) / snapshot.ref_price * 10000.0).round() / 100.0;
                    let mae = ((snapshot.ref_price - max_high) / snapshot.ref_price * 10000.0).round() / 100.0;
                    let tgt = snapshot.target_price.is_some_and(|t| min_low <= t);
                    let stp = snapshot.stop_price.is_some_and(|s| max_high >= s);
                    (Some(mfe), Some(mae), tgt, stp)
                }
                _ => {
                    let mfe = ((max_high - snapshot.ref_price) / snapshot.ref_price * 10000.0).round() / 100.0;
                    let mae = ((min_low - snapshot.ref_price) / snapshot.ref_price * 10000.0).round() / 100.0;
                    let tgt = snapshot.target_price.is_some_and(|t| max_high >= t);
                    let stp = snapshot.stop_price.is_some_and(|s| min_low <= s);
                    (Some(mfe), Some(mae), tgt, stp)
                }
            }
        } else {
            (None, None, false, false)
        };

        let resolved_status = manual_status.unwrap_or_else(|| {
            if snapshot.outcome_status != SnapshotStatus::Open {
                snapshot.outcome_status
            } else if target_touched {
                SnapshotStatus::Hit
            } else if stop_touched {
                SnapshotStatus::Invalidated
            } else {
                SnapshotStatus::Open
            }
        });

        let updated = self
            .snapshots
            .update_evaluation(snapshot.id, resolved_status, current_price)?;

        Ok(SnapshotEvaluation {
            snapshot: updated,
            current_price,
            change_pct,
            max_favorable_excursion_pct: mfe,
            max_adverse_excursion_pct: mae,
            target_touched,
            stop_touched,
        })
    }

    pub fn delete_snapshot(&self, snapshot_id: i64) -> Result<(), DomainError> {
        if let Some(path) = self.snapshots.delete_snapshot(snapshot_id)? {
            let _ = self.storage.delete_png(&path);
        }
        Ok(())
    }
}
