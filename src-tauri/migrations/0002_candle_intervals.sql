CREATE TABLE candles_v2 (
    asset_id         INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    interval         TEXT NOT NULL CHECK (interval IN ('5m', '15m', '30m', '1h', '1d', '1wk', '1mo')),
    timestamp        INTEGER NOT NULL,
    open             REAL NOT NULL,
    high             REAL NOT NULL,
    low              REAL NOT NULL,
    close            REAL NOT NULL,
    volume           REAL NOT NULL,
    financial_volume REAL,
    adj_close        REAL,
    PRIMARY KEY (asset_id, interval, timestamp)
);

INSERT INTO candles_v2 (
    asset_id, interval, timestamp, open, high, low, close, volume, financial_volume, adj_close
)
SELECT
    asset_id, interval, timestamp, open, high, low, close, volume, financial_volume, adj_close
FROM candles;

DROP TABLE candles;
ALTER TABLE candles_v2 RENAME TO candles;

CREATE TABLE chart_snapshots_v2 (
    id                    INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id              INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    period                TEXT NOT NULL CHECK (period IN ('5m', '15m', '30m', '1h', '1d', '1wk', '1mo', '1D', '1W', '1M', '1A', 'TOTAL')),
    title                 TEXT NOT NULL,
    thesis                TEXT NOT NULL DEFAULT '',
    direction             TEXT NOT NULL DEFAULT 'NEUTRAL' CHECK (direction IN ('BULLISH', 'BEARISH', 'NEUTRAL')),
    ref_price             REAL NOT NULL,
    target_price          REAL,
    stop_price            REAL,
    visible_from          INTEGER,
    visible_to            INTEGER,
    indicators_state_json TEXT NOT NULL,
    outcome_status        TEXT NOT NULL DEFAULT 'OPEN' CHECK (outcome_status IN ('OPEN', 'HIT', 'INVALIDATED', 'EXPIRED')),
    outcome_price         REAL,
    evaluated_at          TEXT,
    preview_image_path    TEXT,
    created_at            TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO chart_snapshots_v2 (
    id, asset_id, period, title, thesis, direction, ref_price, target_price, stop_price,
    visible_from, visible_to, indicators_state_json, outcome_status, outcome_price,
    evaluated_at, preview_image_path, created_at
)
SELECT
    id,
    asset_id,
    CASE period
        WHEN '1D' THEN '1d'
        WHEN '1W' THEN '1wk'
        WHEN '1M' THEN '1mo'
        WHEN '1A' THEN '1mo'
        WHEN 'TOTAL' THEN '1mo'
        ELSE period
    END,
    title, thesis, direction, ref_price, target_price, stop_price,
    visible_from, visible_to, indicators_state_json, outcome_status, outcome_price,
    evaluated_at, preview_image_path, created_at
FROM chart_snapshots;

DROP TABLE chart_snapshots;
ALTER TABLE chart_snapshots_v2 RENAME TO chart_snapshots;

CREATE TABLE chart_drawings_v2 (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id    INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    period      TEXT NOT NULL CHECK (period IN ('5m', '15m', '30m', '1h', '1d', '1wk', '1mo', '1D', '1W', '1M', '1A', 'TOTAL')),
    snapshot_id INTEGER REFERENCES chart_snapshots(id) ON DELETE CASCADE,
    tool_type   TEXT NOT NULL CHECK (tool_type IN ('HLINE', 'HZONE', 'TRENDLINE', 'RAY', 'CHANNEL', 'FIB_RETRACE', 'FREE_LINE')),
    points_json TEXT NOT NULL,
    style_json  TEXT NOT NULL,
    label       TEXT,
    visible     INTEGER NOT NULL DEFAULT 1,
    locked      INTEGER NOT NULL DEFAULT 0,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

INSERT INTO chart_drawings_v2 (
    id, asset_id, period, snapshot_id, tool_type, points_json, style_json,
    label, visible, locked, created_at, updated_at
)
SELECT
    id,
    asset_id,
    CASE period
        WHEN '1D' THEN '1d'
        WHEN '1W' THEN '1wk'
        WHEN '1M' THEN '1mo'
        WHEN '1A' THEN '1mo'
        WHEN 'TOTAL' THEN '1mo'
        ELSE period
    END,
    snapshot_id, tool_type, points_json, style_json,
    label, visible, locked, created_at, updated_at
FROM chart_drawings;

DROP TABLE chart_drawings;
ALTER TABLE chart_drawings_v2 RENAME TO chart_drawings;

CREATE INDEX IF NOT EXISTS idx_candles_lookup ON candles(asset_id, interval, timestamp);
CREATE INDEX IF NOT EXISTS idx_drawings_active ON chart_drawings(asset_id, period, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_snapshots_asset ON chart_snapshots(asset_id, created_at DESC);
