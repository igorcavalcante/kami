export type AssetType = "STOCK" | "FII" | "ETF" | "BDR";
export type TransactionType = "BASELINE" | "BUY" | "SELL";
export type CandleInterval = "15m" | "1h" | "1d" | "1wk" | "1mo";
export type ChartRange = "1D" | "1W" | "1M" | "3M" | "1A" | "3A" | "MAX";
export type CorporateEventType =
  | "DIVIDEND"
  | "JCP"
  | "FII_INCOME"
  | "BONUS"
  | "SPLIT"
  | "REVERSE_SPLIT";
export type DrawingToolType =
  | "HLINE"
  | "HZONE"
  | "TRENDLINE"
  | "RAY"
  | "CHANNEL"
  | "FIB_RETRACE"
  | "FREE_LINE";
export type SnapshotDirection = "BULLISH" | "BEARISH" | "NEUTRAL";
export type SnapshotStatus = "OPEN" | "HIT" | "INVALIDATED" | "EXPIRED";
export type PatternBias = "BULLISH" | "BEARISH" | "NEUTRAL";

export interface Asset {
  id: number;
  ticker: string;
  name: string;
  asset_type: AssetType;
  sector: string | null;
  currency: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
}

export interface PositionState {
  asset_id: number;
  quantity: string;
  average_price: string | null;
  cost_basis: string;
  realized_pnl: string;
  accrued_dividends_net: string;
  adjusted_average_price: string | null;
  fractional_remainder: string;
  first_position_date: string | null;
  notes: string | null;
}

export interface PortfolioRow {
  asset: Asset;
  position: PositionState;
  last_price: number | null;
  day_change_pct: number | null;
  market_value: string;
  unrealized_pnl: string;
  unrealized_pnl_pct: number | null;
  total_return: string;
  weight_pct: number | null;
  dy_12m_pct: number | null;
  yoc_12m_pct: number | null;
  open_snapshots_count: number;
  latest_pattern: string | null;
}

export interface PortfolioTransaction {
  id: number;
  asset_id: number;
  tx_type: TransactionType;
  trade_date: string;
  quantity: string;
  unit_price: string | null;
  fees: string;
  notes: string | null;
  created_at: string;
}

export interface Candle {
  timestamp: number;
  open: number;
  high: number;
  low: number;
  close: number;
  volume: number;
  financial_volume: number | null;
  adj_close: number | null;
}

export interface CorporateEvent {
  id: number;
  asset_id: number;
  event_type: CorporateEventType;
  ex_date: string;
  pay_date: string | null;
  amount_per_share: string;
  split_factor: string | null;
  tax_rate: string;
  is_recurring: boolean;
  source: string;
  is_manual_override: boolean;
}

export interface IndicatorPoint {
  time: number;
  value: number;
}

export interface MacdPoint {
  time: number;
  macd: number;
  signal: number | null;
  histogram: number | null;
}

export interface BollingerPoint {
  time: number;
  upper: number;
  middle: number;
  lower: number;
}

export interface CandlePatternHit {
  time: number;
  pattern: string;
  label: string;
  bias: PatternBias;
  description: string;
}

export interface IndicatorParams {
  ema_fast: number;
  ema_slow: number;
  sma_long: number;
  rsi_period: number;
  macd_fast: number;
  macd_slow: number;
  macd_signal: number;
  bb_period: number;
  bb_std_dev: number;
}

export interface ChartPayload {
  asset_id: number;
  ticker: string;
  name: string;
  interval: CandleInterval;
  adjusted: boolean;
  candles: Candle[];
  ema_fast: IndicatorPoint[];
  ema_slow: IndicatorPoint[];
  sma_long: IndicatorPoint[];
  rsi: IndicatorPoint[];
  macd: MacdPoint[];
  bollinger: BollingerPoint[];
  patterns: CandlePatternHit[];
  events: CorporateEvent[];
}

export interface VolumeProfileBin {
  price_low: number;
  price_high: number;
  price_mid: number;
  up_volume: number;
  down_volume: number;
  total_volume: number;
  is_value_area: boolean;
  is_poc: boolean;
}

export interface VolumeProfileResult {
  bins: VolumeProfileBin[];
  poc_price: number | null;
  vah_price: number | null;
  val_price: number | null;
  total_volume: number;
  price_min: number;
  price_max: number;
}

export interface AnchorPoint {
  time: number;
  price: number;
}

export interface DrawingStyle {
  color: string;
  line_width: number;
  line_style: "solid" | "dashed" | "dotted";
  fill_color: string | null;
  show_labels: boolean;
  show_extensions: boolean | null;
}

export interface ChartDrawing {
  id: number;
  asset_id: number;
  interval: CandleInterval;
  snapshot_id: number | null;
  tool_type: DrawingToolType;
  points: AnchorPoint[];
  style: DrawingStyle;
  label: string | null;
  visible: boolean;
  locked: boolean;
  created_at: string;
  updated_at: string;
}

export interface ChartSnapshot {
  id: number;
  asset_id: number;
  ticker: string;
  interval: CandleInterval;
  title: string;
  thesis: string;
  direction: SnapshotDirection;
  ref_price: number;
  target_price: number | null;
  stop_price: number | null;
  visible_from: number | null;
  visible_to: number | null;
  indicators_state_json: string;
  outcome_status: SnapshotStatus;
  outcome_price: number | null;
  evaluated_at: string | null;
  preview_image_path: string | null;
  created_at: string;
}

export interface SnapshotDetail {
  snapshot: ChartSnapshot;
  drawings: ChartDrawing[];
  preview_base64: string | null;
}

export interface SnapshotEvaluation {
  snapshot: ChartSnapshot;
  current_price: number | null;
  change_pct: number | null;
  max_favorable_excursion_pct: number | null;
  max_adverse_excursion_pct: number | null;
  target_touched: boolean;
  stop_touched: boolean;
}

export interface SyncReport {
  asset_id: number;
  ticker: string;
  candles_saved: number;
  events_saved: number;
  status: string;
}

export interface ScenarioProjection {
  scenario_name: string;
  target_price: string;
  projected_capital_gain: string;
  projected_capital_gain_pct: number | null;
  projected_annual_income_gross: string;
  projected_annual_income_net: string;
  projected_period_income_net: string;
  projected_total_return: string;
  projected_yoc_pct: number | null;
  projected_dy_pct: number | null;
}

export interface AssetProjectionRow {
  asset_id: number;
  ticker: string;
  name: string;
  asset_type: string;
  quantity: string;
  average_price: string | null;
  last_price: string;
  ttm_dps_gross: string;
  ttm_dps_net: string;
  ttm_dividends_pct: number;
  ttm_jcp_pct: number;
  is_watchlist: boolean;
  scenarios: ScenarioProjection[];
}

export interface MonthlyIncomePoint {
  month: number;
  label: string;
  dividends_net: string;
  jcp_net: string;
  fii_income_net: string;
  total_net: string;
}

export interface PortfolioProjectionReport {
  horizon_months: number;
  total_invested: string;
  total_market_value: string;
  total_unrealized_pnl: string;
  total_realized_pnl: string;
  total_accrued_dividends_net: string;
  projected_annual_income_base_net: string;
  projected_monthly_avg_base_net: string;
  projected_period_capital_gain_base: string;
  projected_period_total_return_base: string;
  monthly_calendar: MonthlyIncomePoint[];
  assets: AssetProjectionRow[];
}

export interface SimulationResult {
  ticker: string;
  simulated_quantity: string;
  simulated_price: string;
  simulated_cost: string;
  estimated_annual_income_net: string;
  estimated_monthly_income_net: string;
  estimated_dy_pct: number | null;
  new_portfolio_weight_pct: number | null;
}

export interface IndicatorVisibility {
  emaFast: boolean;
  emaSlow: boolean;
  smaLong: boolean;
  bollinger: boolean;
  rsi: boolean;
  macd: boolean;
  volumeProfile: boolean;
  financialVolume: boolean;
  patterns: boolean;
  patternsBullish: boolean;
  patternsBearish: boolean;
  patternsNeutral: boolean;
  showPatternLabels: boolean;
}
