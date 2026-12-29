import { invoke } from "@tauri-apps/api/core";
import type {
  AssetType,
  CandleInterval,
  ChartDrawing,
  ChartPayload,
  ChartSnapshot,
  CorporateEvent,
  CorporateEventType,
  DrawingStyle,
  DrawingToolType,
  IndicatorParams,
  PortfolioProjectionReport,
  PortfolioRow,
  PortfolioTransaction,
  SimulationResult,
  SnapshotDetail,
  SnapshotDirection,
  SnapshotEvaluation,
  SnapshotStatus,
  SyncReport,
  TransactionType,
  VolumeProfileResult,
  AnchorPoint,
} from "../types/kami";

export const kamiApi = {
  listPortfolio: () => invoke<PortfolioRow[]>("list_portfolio"),

  upsertWatchlistOrBaseline: (input: {
    ticker: string;
    name?: string;
    asset_type?: AssetType;
    sector?: string;
    quantity: string;
    average_price?: string | null;
    baseline_date?: string;
    notes?: string;
  }) => invoke<PortfolioRow>("upsert_watchlist_or_baseline", { input }),

  addTransaction: (input: {
    asset_id: number;
    tx_type: TransactionType;
    trade_date: string;
    quantity: string;
    unit_price: string;
    fees?: string;
    notes?: string;
  }) => invoke<PortfolioRow>("add_transaction", { input }),

  listTransactions: (assetId: number) =>
    invoke<PortfolioTransaction[]>("list_transactions", { assetId }),

  deleteTransaction: (txId: number) =>
    invoke<PortfolioRow>("delete_transaction", { txId }),

  deleteAsset: (assetId: number) => invoke<void>("delete_asset", { assetId }),

  syncAssetData: (assetId: number, fullHistory = false) =>
    invoke<SyncReport>("sync_asset_data", { assetId, fullHistory }),

  syncAssetInterval: (assetId: number, interval: CandleInterval) =>
    invoke<SyncReport>("sync_asset_interval", { assetId, interval }),

  syncAllPortfolio: () => invoke<SyncReport[]>("sync_all_portfolio"),

  getChartPayload: (req: {
    asset_id: number;
    interval: CandleInterval;
    adjusted: boolean;
    params?: IndicatorParams;
  }) => invoke<ChartPayload>("get_chart_payload", { req }),

  getVolumeProfile: (req: {
    asset_id: number;
    interval: CandleInterval;
    adjusted: boolean;
    from_ts?: number;
    to_ts?: number;
    num_bins?: number;
    use_financial_volume: boolean;
  }) => invoke<VolumeProfileResult>("get_volume_profile", { req }),

  listDrawings: (
    assetId: number,
    interval: CandleInterval,
    snapshotId?: number | null,
  ) =>
    invoke<ChartDrawing[]>("list_drawings", {
      assetId,
      interval,
      snapshotId: snapshotId ?? null,
    }),

  saveDrawing: (drawing: {
    id?: number | null;
    asset_id: number;
    interval: CandleInterval;
    snapshot_id?: number | null;
    tool_type: DrawingToolType;
    points: AnchorPoint[];
    style: DrawingStyle;
    label?: string | null;
    visible: boolean;
    locked: boolean;
  }) => invoke<ChartDrawing>("save_drawing", { drawing }),

  deleteDrawing: (drawingId: number) =>
    invoke<void>("delete_drawing", { drawingId }),

  createSnapshot: (input: {
    asset_id: number;
    interval: CandleInterval;
    title: string;
    thesis: string;
    direction: SnapshotDirection;
    ref_price: number;
    target_price?: number | null;
    stop_price?: number | null;
    visible_from?: number | null;
    visible_to?: number | null;
    indicators_state_json: string;
    png_base64?: string | null;
  }) => invoke<ChartSnapshot>("create_snapshot", { input }),

  listSnapshots: (assetId?: number | null, status?: SnapshotStatus | null) =>
    invoke<ChartSnapshot[]>("list_snapshots", {
      assetId: assetId ?? null,
      status: status ?? null,
    }),

  getSnapshotDetail: (snapshotId: number) =>
    invoke<SnapshotDetail>("get_snapshot_detail", { snapshotId }),

  evaluateSnapshot: (snapshotId: number, newStatus?: SnapshotStatus | null) =>
    invoke<SnapshotEvaluation>("evaluate_snapshot", {
      snapshotId,
      newStatus: newStatus ?? null,
    }),

  deleteSnapshot: (snapshotId: number) =>
    invoke<void>("delete_snapshot", { snapshotId }),

  listCorporateEvents: (assetId: number) =>
    invoke<CorporateEvent[]>("list_corporate_events", { assetId }),

  upsertCorporateEvent: (input: {
    id?: number | null;
    asset_id: number;
    event_type: CorporateEventType;
    ex_date: string;
    pay_date?: string | null;
    amount_per_share: string;
    split_factor?: string | null;
    tax_rate?: string | null;
    is_recurring: boolean;
  }) => invoke<PortfolioRow>("upsert_corporate_event", { input }),

  getPortfolioProjections: (horizonMonths: number) =>
    invoke<PortfolioProjectionReport>("get_portfolio_projections", {
      horizonMonths,
    }),

  upsertProfitScenario: (input: {
    asset_id: number;
    scenario_name: string;
    target_price?: string | null;
    expected_annual_dps?: string | null;
    growth_rate_pct?: string | null;
    horizon_months: number;
  }) => invoke("upsert_profit_scenario", { input }),

  simulateWatchlistBuy: (assetId: number, quantity: string, price: string) =>
    invoke<SimulationResult>("simulate_watchlist_buy", {
      assetId,
      quantity,
      price,
    }),
};
