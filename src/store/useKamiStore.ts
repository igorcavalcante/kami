import { create } from "zustand";
import type {
  CandleInterval,
  ChartRange,
  DrawingToolType,
  IndicatorParams,
  IndicatorVisibility,
  PortfolioRow,
  SnapshotDetail,
} from "../types/kami";
import { kamiApi } from "../api/kamiApi";
import {
  resolveIntervalChange,
  resolveRangeChange,
} from "../components/chart/geometry";

export type AppTab = "chart" | "portfolio" | "projections" | "snapshots";
export type IndicatorPreset = "clean" | "trend" | "full";

const PREFS_STORAGE_KEY = "kami.chart.preferences.v1";

const DEFAULT_INDICATOR_PARAMS: IndicatorParams = {
  ema_fast: 9,
  ema_slow: 21,
  sma_long: 200,
  rsi_period: 14,
  macd_fast: 12,
  macd_slow: 26,
  macd_signal: 9,
  bb_period: 20,
  bb_std_dev: 2,
};

const CLEAN_INDICATOR_VIS: IndicatorVisibility = {
  emaFast: false,
  emaSlow: false,
  smaLong: false,
  bollinger: false,
  rsi: false,
  macd: false,
  volumeProfile: false,
  financialVolume: false,
  patterns: false,
  patternsBullish: true,
  patternsBearish: true,
  patternsNeutral: false,
  showPatternLabels: false,
};

function loadChartPrefs(): {
  indicatorParams: IndicatorParams;
  indicatorVis: IndicatorVisibility;
} {
  try {
    const raw = window.localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) {
      return {
        indicatorParams: DEFAULT_INDICATOR_PARAMS,
        indicatorVis: CLEAN_INDICATOR_VIS,
      };
    }
    const parsed = JSON.parse(raw) as Partial<{
      indicatorParams: Partial<IndicatorParams>;
      indicatorVis: Partial<IndicatorVisibility>;
    }>;
    return {
      indicatorParams: { ...DEFAULT_INDICATOR_PARAMS, ...parsed.indicatorParams },
      indicatorVis: { ...CLEAN_INDICATOR_VIS, ...parsed.indicatorVis },
    };
  } catch {
    return {
      indicatorParams: DEFAULT_INDICATOR_PARAMS,
      indicatorVis: CLEAN_INDICATOR_VIS,
    };
  }
}

function saveChartPrefs(
  indicatorParams: IndicatorParams,
  indicatorVis: IndicatorVisibility,
): void {
  try {
    window.localStorage.setItem(
      PREFS_STORAGE_KEY,
      JSON.stringify({ indicatorParams, indicatorVis }),
    );
  } catch {
    // ignora erro de storage (ex.: cota ou ambiente sem localStorage)
  }
}

const initialPrefs = loadChartPrefs();

interface KamiState {
  activeTab: AppTab;
  portfolio: PortfolioRow[];
  selectedAssetId: number | null;
  candleInterval: CandleInterval;
  chartRange: ChartRange;
  zoomResetNonce: number;
  adjusted: boolean;
  activeTool: DrawingToolType | "CURSOR";
  magnetEnabled: boolean;
  indicatorParams: IndicatorParams;
  indicatorVis: IndicatorVisibility;
  overlaySnapshot: SnapshotDetail | null;
  loadingPortfolio: boolean;
  syncMessage: string | null;
  errorMessage: string | null;

  setActiveTab: (tab: AppTab) => void;
  setSelectedAssetId: (id: number | null) => void;
  setCandleInterval: (interval: CandleInterval) => void;
  setChartRange: (range: ChartRange) => void;
  setTimeframeDirect: (interval: CandleInterval, range?: ChartRange) => void;
  requestZoomReset: () => void;
  setAdjusted: (adjusted: boolean) => void;
  setActiveTool: (tool: DrawingToolType | "CURSOR") => void;
  toggleMagnet: () => void;
  updateIndicatorParams: (partial: Partial<IndicatorParams>) => void;
  toggleIndicator: (key: keyof IndicatorVisibility) => void;
  applyIndicatorPreset: (preset: IndicatorPreset) => void;
  setOverlaySnapshot: (detail: SnapshotDetail | null) => void;
  setSyncMessage: (msg: string | null) => void;
  setErrorMessage: (msg: string | null) => void;
  refreshPortfolio: () => Promise<void>;
}

export const useKamiStore = create<KamiState>((set, get) => ({
  activeTab: "chart",
  portfolio: [],
  selectedAssetId: null,
  candleInterval: "1d",
  chartRange: "1A",
  zoomResetNonce: 0,
  adjusted: true,
  activeTool: "CURSOR",
  magnetEnabled: true,
  indicatorParams: initialPrefs.indicatorParams,
  indicatorVis: initialPrefs.indicatorVis,
  overlaySnapshot: null,
  loadingPortfolio: false,
  syncMessage: null,
  errorMessage: null,

  setActiveTab: (activeTab) => set({ activeTab }),
  setSelectedAssetId: (selectedAssetId) =>
    set({ selectedAssetId, overlaySnapshot: null }),
  setCandleInterval: (nextInterval) =>
    set((s) => {
      const resolved = resolveIntervalChange(nextInterval, s.chartRange);
      return {
        candleInterval: resolved.interval,
        chartRange: resolved.range,
        zoomResetNonce: s.zoomResetNonce + 1,
        ...(resolved.notice ? { syncMessage: resolved.notice } : {}),
      };
    }),
  setChartRange: (nextRange) =>
    set((s) => {
      const resolved = resolveRangeChange(nextRange, s.candleInterval);
      return {
        candleInterval: resolved.interval,
        chartRange: resolved.range,
        zoomResetNonce: s.zoomResetNonce + 1,
        ...(resolved.notice ? { syncMessage: resolved.notice } : {}),
      };
    }),
  setTimeframeDirect: (candleInterval, range) =>
    set((s) => {
      const resolved = range
        ? resolveRangeChange(range, candleInterval)
        : resolveIntervalChange(candleInterval, s.chartRange);
      return {
        candleInterval,
        chartRange: range ?? resolved.range,
        zoomResetNonce: s.zoomResetNonce + 1,
      };
    }),
  requestZoomReset: () =>
    set((s) => ({ zoomResetNonce: s.zoomResetNonce + 1 })),
  setAdjusted: (adjusted) => set({ adjusted }),
  setActiveTool: (activeTool) => set({ activeTool }),
  toggleMagnet: () => set((s) => ({ magnetEnabled: !s.magnetEnabled })),
  updateIndicatorParams: (partial) =>
    set((s) => {
      const indicatorParams = { ...s.indicatorParams, ...partial };
      saveChartPrefs(indicatorParams, s.indicatorVis);
      return { indicatorParams };
    }),
  toggleIndicator: (key) =>
    set((s) => {
      const indicatorVis = { ...s.indicatorVis, [key]: !s.indicatorVis[key] };
      saveChartPrefs(s.indicatorParams, indicatorVis);
      return { indicatorVis };
    }),
  applyIndicatorPreset: (preset) =>
    set((s) => {
      let indicatorVis: IndicatorVisibility;
      if (preset === "clean") {
        indicatorVis = { ...CLEAN_INDICATOR_VIS, financialVolume: s.indicatorVis.financialVolume };
      } else if (preset === "trend") {
        indicatorVis = {
          ...CLEAN_INDICATOR_VIS,
          financialVolume: s.indicatorVis.financialVolume,
          emaFast: true,
          emaSlow: true,
          smaLong: true,
        };
      } else {
        indicatorVis = {
          ...CLEAN_INDICATOR_VIS,
          financialVolume: s.indicatorVis.financialVolume,
          emaFast: true,
          emaSlow: true,
          smaLong: true,
          bollinger: true,
          rsi: true,
          macd: true,
          volumeProfile: true,
          patterns: true,
          showPatternLabels: false,
        };
      }
      saveChartPrefs(s.indicatorParams, indicatorVis);
      return { indicatorVis };
    }),
  setOverlaySnapshot: (overlaySnapshot) => set({ overlaySnapshot }),
  setSyncMessage: (syncMessage) => set({ syncMessage }),
  setErrorMessage: (errorMessage) => set({ errorMessage }),

  refreshPortfolio: async () => {
    set({ loadingPortfolio: true, errorMessage: null });
    try {
      const rows = await kamiApi.listPortfolio();
      const current = get().selectedAssetId;
      const stillExists = current != null && rows.some((r) => r.asset.id === current);
      set({
        portfolio: rows,
        selectedAssetId: stillExists ? current : rows[0]?.asset.id ?? null,
        loadingPortfolio: false,
      });
    } catch (err) {
      set({
        loadingPortfolio: false,
        errorMessage: err instanceof Error ? err.message : String(err),
      });
    }
  },
}));
