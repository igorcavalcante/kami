CREATE TABLE IF NOT EXISTS assets (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    ticker      TEXT NOT NULL UNIQUE,
    name        TEXT NOT NULL DEFAULT '',
    asset_type  TEXT NOT NULL DEFAULT 'STOCK',
    sector      TEXT,
    currency    TEXT NOT NULL DEFAULT 'BRL',
    is_active   INTEGER NOT NULL DEFAULT 1,
    created_at  TEXT NOT NULL DEFAULT (datetime('now')),
    updated_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS portfolio_transactions (
    id          INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id    INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    tx_type     TEXT NOT NULL CHECK (tx_type IN ('BASELINE', 'BUY', 'SELL')),
    trade_date  TEXT NOT NULL,
    quantity    TEXT NOT NULL,
    unit_price  TEXT,
    fees        TEXT NOT NULL DEFAULT '0',
    notes       TEXT,
    created_at  TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS positions (
    id                     INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id               INTEGER NOT NULL UNIQUE REFERENCES assets(id) ON DELETE CASCADE,
    quantity               TEXT NOT NULL DEFAULT '0',
    average_price          TEXT,
    cost_basis             TEXT NOT NULL DEFAULT '0',
    realized_pnl           TEXT NOT NULL DEFAULT '0',
    accrued_dividends_net  TEXT NOT NULL DEFAULT '0',
    adjusted_average_price TEXT,
    fractional_remainder   TEXT NOT NULL DEFAULT '0',
    first_position_date    TEXT,
    notes                  TEXT,
    updated_at             TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS candles (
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

CREATE TABLE IF NOT EXISTS corporate_events (
    id                 INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id           INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    event_type         TEXT NOT NULL CHECK (event_type IN ('DIVIDEND', 'JCP', 'FII_INCOME', 'BONUS', 'SPLIT', 'REVERSE_SPLIT')),
    ex_date            TEXT NOT NULL,
    pay_date           TEXT,
    amount_per_share   TEXT NOT NULL DEFAULT '0',
    split_factor       TEXT,
    tax_rate           TEXT NOT NULL DEFAULT '0',
    is_recurring       INTEGER NOT NULL DEFAULT 1,
    source             TEXT NOT NULL DEFAULT 'yahoo_finance',
    is_manual_override INTEGER NOT NULL DEFAULT 0,
    UNIQUE (asset_id, event_type, ex_date, amount_per_share, source)
);

CREATE TABLE IF NOT EXISTS chart_drawings (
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

CREATE TABLE IF NOT EXISTS chart_snapshots (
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

CREATE TABLE IF NOT EXISTS profit_scenarios (
    id                  INTEGER PRIMARY KEY AUTOINCREMENT,
    asset_id            INTEGER NOT NULL REFERENCES assets(id) ON DELETE CASCADE,
    scenario_name       TEXT NOT NULL,
    target_price        TEXT,
    expected_annual_dps TEXT,
    growth_rate_pct     TEXT NOT NULL DEFAULT '0',
    horizon_months      INTEGER NOT NULL DEFAULT 12,
    updated_at          TEXT NOT NULL DEFAULT (datetime('now')),
    UNIQUE (asset_id, scenario_name)
);

CREATE TABLE IF NOT EXISTS app_settings (
    key        TEXT PRIMARY KEY,
    value_json TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_tx_asset_date ON portfolio_transactions(asset_id, trade_date, id);
CREATE INDEX IF NOT EXISTS idx_candles_lookup ON candles(asset_id, interval, timestamp);
CREATE INDEX IF NOT EXISTS idx_events_asset_date ON corporate_events(asset_id, ex_date);
CREATE INDEX IF NOT EXISTS idx_drawings_active ON chart_drawings(asset_id, period, snapshot_id);
CREATE INDEX IF NOT EXISTS idx_snapshots_asset ON chart_snapshots(asset_id, created_at DESC);
