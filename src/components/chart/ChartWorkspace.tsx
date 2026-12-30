import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  CandlestickSeries,
  ColorType,
  CrosshairMode,
  HistogramSeries,
  LineSeries,
  LineStyle,
  createChart,
  createSeriesMarkers,
  type IChartApi,
  type ISeriesApi,
  type SeriesMarker,
  type TickMarkType,
  type Time,
} from "lightweight-charts";
import {
  Activity,
  Camera,
  Check,
  Copy,
  FileText,
  GitBranch,
  Layers,
  Magnet,
  Minus,
  MousePointer2,
  MoveUpRight,
  RefreshCw,
  RotateCcw,
  SlidersHorizontal,
  Square,
  Trash2,
  TrendingUp,
  X,
} from "lucide-react";

import { kamiApi } from "../../api/kamiApi";
import { useKamiStore } from "../../store/useKamiStore";
import type {
  AnchorPoint,
  Candle,
  CandlePatternHit,
  ChartDrawing,
  ChartPayload,
  ChartRange,
  DrawingToolType,
  IndicatorVisibility,
  SnapshotDirection,
  VolumeProfileResult,
} from "../../types/kami";
import { buildChartAnalysisDump, type VisibleTimeWindow } from "./analysisDump";
import {
  CANDLE_INTERVAL_OPTIONS,
  CHART_RANGE_OPTIONS,
  DRAWING_THEME_COLORS,
  FIB_MULTICOLOR_VALUE,
  computeMinBarSpacing,
  computeVisibleLogicalRange,
  formatBrl,
  formatCandleIntervalLabel,
  formatChartRangeLabel,
  formatCompactVolume,
  formatDrawingToolLabel,
  hexToRgba,
  isIntradayInterval,
  requiredPointsForTool,
  snapPriceToOhlc,
} from "./geometry";
import { DrawingOverlayPrimitive } from "./primitives/DrawingOverlayPrimitive";
import { VolumeProfilePrimitive } from "./primitives/VolumeProfilePrimitive";

const MULTICOLOR_SWATCH_BG =
  "conic-gradient(#ef5350, #f59e0b, #26a69a, #2962ff, #ab47bc, #ef5350)";

const B3_TIME_FMT = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  hour: "2-digit",
  minute: "2-digit",
});

const B3_DAY_FMT = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
});

const B3_CROSSHAIR_FMT = new Intl.DateTimeFormat("pt-BR", {
  timeZone: "America/Sao_Paulo",
  day: "2-digit",
  month: "2-digit",
  year: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
});

function formatB3TickMark(time: Time, tickMarkType: TickMarkType): string | null {
  if (typeof time !== "number") return null;
  const dt = new Date(time * 1000);
  // TickMarkType.Time = 3, TimeWithSeconds = 4
  if (tickMarkType >= 3) return B3_TIME_FMT.format(dt);
  // TickMarkType.DayOfMonth = 2
  if (tickMarkType === 2) return B3_DAY_FMT.format(dt);
  return null;
}

function formatB3CrosshairTime(time: Time): string {
  if (typeof time !== "number") return String(time);
  return B3_CROSSHAIR_FMT.format(new Date(time * 1000));
}

function applyPeriodZoom(
  chart: IChartApi,
  candles: readonly Pick<Candle, "timestamp">[],
  range: ChartRange,
  containerWidth: number,
): void {
  if (candles.length === 0) return;
  chart.applyOptions({
    timeScale: {
      minBarSpacing: computeMinBarSpacing(candles.length, containerWidth),
    },
  });
  for (const pane of chart.panes()) {
    for (const series of pane.getSeries()) {
      series.priceScale().setAutoScale(true);
    }
  }
  const logical = computeVisibleLogicalRange(candles, range);
  if (logical) {
    chart.timeScale().setVisibleLogicalRange(logical);
  } else {
    chart.timeScale().fitContent();
  }
}

const TOOL_BUTTONS: Array<{
  tool: DrawingToolType | "CURSOR";
  label: string;
  icon: React.ReactNode;
}> = [
  { tool: "CURSOR", label: "Cursor / Navegar", icon: <MousePointer2 size={16} /> },
  { tool: "HLINE", label: "Suporte / Resistência", icon: <Minus size={16} /> },
  { tool: "HZONE", label: "Zona S/R", icon: <Square size={16} /> },
  { tool: "TRENDLINE", label: "Linha de Tendência", icon: <TrendingUp size={16} /> },
  { tool: "RAY", label: "Raio (extensão à direita)", icon: <MoveUpRight size={16} /> },
  { tool: "CHANNEL", label: "Canal Paralelo (3 cliques)", icon: <Layers size={16} /> },
  { tool: "FIB_RETRACE", label: "Retração de Fibonacci", icon: <GitBranch size={16} /> },
  { tool: "FREE_LINE", label: "Linha Livre", icon: <Activity size={16} /> },
];

export const ChartWorkspace: React.FC = () => {
  const {
    selectedAssetId,
    portfolio,
    candleInterval,
    chartRange,
    zoomResetNonce,
    adjusted,
    activeTool,
    magnetEnabled,
    indicatorParams,
    indicatorVis,
    overlaySnapshot,
    setCandleInterval,
    setChartRange,
    requestZoomReset,
    setAdjusted,
    setActiveTool,
    toggleMagnet,
    toggleIndicator,
    updateIndicatorParams,
    applyIndicatorPreset,
    setOverlaySnapshot,
    setSyncMessage,
    setErrorMessage,
    refreshPortfolio,
  } = useKamiStore();

  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const contextMenuRef = useRef<HTMLDivElement | null>(null);
  const chartRef = useRef<IChartApi | null>(null);
  const candleSeriesRef = useRef<ISeriesApi<"Candlestick", Time> | null>(null);
  const vpPrimitiveRef = useRef<VolumeProfilePrimitive | null>(null);
  const drawPrimitiveRef = useRef<DrawingOverlayPrimitive | null>(null);
  const autoSyncedKeysRef = useRef<Set<string>>(new Set());

  const [payload, setPayload] = useState<ChartPayload | null>(null);
  const [volumeProfile, setVolumeProfile] = useState<VolumeProfileResult | null>(null);
  const [drawings, setDrawings] = useState<ChartDrawing[]>([]);
  const [draftPoints, setDraftPoints] = useState<AnchorPoint[]>([]);
  const [contextMenu, setContextMenu] = useState<{
    drawing: ChartDrawing;
    x: number;
    y: number;
  } | null>(null);
  const [labelDraft, setLabelDraft] = useState("");
  const [showIndMenu, setShowIndMenu] = useState(false);
  const [showDrawList, setShowDrawList] = useState(false);
  const [showSnapModal, setShowSnapModal] = useState(false);
  const [showDumpModal, setShowDumpModal] = useState(false);
  const [dumpPrompt, setDumpPrompt] = useState("");
  const [dumpVisibleWindow, setDumpVisibleWindow] =
    useState<VisibleTimeWindow | null>(null);
  const [dumpCopied, setDumpCopied] = useState(false);
  const [syncing, setSyncing] = useState(false);
  const [loadingChart, setLoadingChart] = useState(false);
  const [hoveredCandle, setHoveredCandle] = useState<Candle | null>(null);
  const [hoveredPattern, setHoveredPattern] = useState<CandlePatternHit | null>(null);

  // Snapshot modal form
  const [snapTitle, setSnapTitle] = useState("");
  const [snapThesis, setSnapThesis] = useState("");
  const [snapDir, setSnapDir] = useState<SnapshotDirection>("BULLISH");
  const [snapTarget, setSnapTarget] = useState("");
  const [snapStop, setSnapStop] = useState("");

  const activeAsset = useMemo(
    () => portfolio.find((r) => r.asset.id === selectedAssetId) ?? null,
    [portfolio, selectedAssetId],
  );

  // Refs para callbacks do chart sem recriar instância
  const toolRef = useRef(activeTool);
  const magnetRef = useRef(magnetEnabled);
  const draftRef = useRef(draftPoints);
  const payloadRef = useRef(payload);
  const chartRangeRef = useRef(chartRange);
  toolRef.current = activeTool;
  magnetRef.current = magnetEnabled;
  draftRef.current = draftPoints;
  payloadRef.current = payload;
  chartRangeRef.current = chartRange;

  // Carrega payload gráfico + desenhos ao mudar ativo, intervalo da vela, ajuste ou parâmetros
  useEffect(() => {
    if (!selectedAssetId) {
      setPayload(null);
      setVolumeProfile(null);
      setDrawings([]);
      setContextMenu(null);
      return;
    }
    let cancelled = false;
    setLoadingChart(true);

    const loadIntervalData = async () => {
      try {
        let [p, d] = await Promise.all([
          kamiApi.getChartPayload({
            asset_id: selectedAssetId,
            interval: candleInterval,
            adjusted,
            params: indicatorParams,
          }),
          kamiApi.listDrawings(selectedAssetId, candleInterval, null),
        ]);

        const syncKey = `${selectedAssetId}:${candleInterval}`;
        if (
          p.candles.length === 0 &&
          !autoSyncedKeysRef.current.has(syncKey)
        ) {
          autoSyncedKeysRef.current.add(syncKey);
          try {
            await kamiApi.syncAssetInterval(selectedAssetId, candleInterval);
            p = await kamiApi.getChartPayload({
              asset_id: selectedAssetId,
              interval: candleInterval,
              adjusted,
              params: indicatorParams,
            });
          } catch {
            // Mantém fallback de empty-state caso esteja offline
          }
        }

        if (cancelled) return;
        setPayload(p);
        setDrawings(d);
        setDraftPoints([]);
        setContextMenu(null);
      } catch (err) {
        if (!cancelled) setErrorMessage(String(err));
      } finally {
        if (!cancelled) setLoadingChart(false);
      }
    };

    loadIntervalData();

    return () => {
      cancelled = true;
    };
  }, [selectedAssetId, candleInterval, adjusted, indicatorParams, setErrorMessage]);

  // Se o ativo tinha apenas 2 anos diários antigos em cache e o usuário pedir 3A/MAX, expande histórico em background
  useEffect(() => {
    if (
      !selectedAssetId ||
      candleInterval !== "1d" ||
      (chartRange !== "3A" && chartRange !== "MAX") ||
      !payload ||
      payload.interval !== "1d" ||
      payload.candles.length < 2
    ) {
      return;
    }
    const spanSeconds =
      payload.candles[payload.candles.length - 1].timestamp -
      payload.candles[0].timestamp;
    const deepKey = `${selectedAssetId}:1d:max`;
    if (spanSeconds >= 760 * 86_400 || autoSyncedKeysRef.current.has(deepKey)) {
      return;
    }
    autoSyncedKeysRef.current.add(deepKey);
    let cancelled = false;
    kamiApi
      .syncAssetInterval(selectedAssetId, "1d")
      .then(() =>
        kamiApi.getChartPayload({
          asset_id: selectedAssetId,
          interval: "1d",
          adjusted,
          params: indicatorParams,
        }),
      )
      .then((refreshed) => {
        if (!cancelled && refreshed.candles.length > payload.candles.length) {
          setPayload(refreshed);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [selectedAssetId, candleInterval, chartRange, payload, adjusted, indicatorParams]);

  // Monta e atualiza gráfico TradingView lightweight-charts v5
  useEffect(() => {
    const el = containerRef.current;
    if (!el || !payload || payload.candles.length === 0) return;

    const intraday = isIntradayInterval(payload.interval);

    const chart = createChart(el, {
      layout: {
        background: { type: ColorType.Solid, color: "#0f131d" },
        textColor: "#9099ad",
        fontFamily: "JetBrains Mono, ui-monospace, monospace",
        // Mantido ativo em conformidade com a licença Apache-2.0 do TradingView Lightweight Charts™
        attributionLogo: true,
      },
      localization: {
        locale: "pt-BR",
        ...(intraday ? { timeFormatter: formatB3CrosshairTime } : {}),
      },
      grid: {
        vertLines: { color: "#1a2030" },
        horzLines: { color: "#1a2030" },
      },
      crosshair: { mode: CrosshairMode.Normal },
      rightPriceScale: { borderColor: "#262d3d" },
      timeScale: {
        borderColor: "#262d3d",
        timeVisible: intraday,
        secondsVisible: false,
        rightOffset: 6,
        minBarSpacing: computeMinBarSpacing(payload.candles.length, el.clientWidth),
        ...(intraday ? { tickMarkFormatter: formatB3TickMark } : {}),
      },
      width: el.clientWidth,
      height: el.clientHeight,
    });
    chartRef.current = chart;

    // Pane 0: Candlestick
    const candleSeries = chart.addSeries(
      CandlestickSeries,
      {
        upColor: "#26a69a",
        downColor: "#ef5350",
        borderUpColor: "#26a69a",
        borderDownColor: "#ef5350",
        wickUpColor: "#26a69a",
        wickDownColor: "#ef5350",
      },
      0,
    );
    candleSeries.setData(
      payload.candles.map((c) => ({
        time: c.timestamp as Time,
        open: c.open,
        high: c.high,
        low: c.low,
        close: c.close,
      })),
    );
    candleSeriesRef.current = candleSeries;

    // Primitives (Volume Profile + Ferramentas de Desenho)
    const vpPrimitive = new VolumeProfilePrimitive();
    candleSeries.attachPrimitive(vpPrimitive);
    vpPrimitiveRef.current = vpPrimitive;

    const drawPrimitive = new DrawingOverlayPrimitive();
    candleSeries.attachPrimitive(drawPrimitive);
    drawPrimitiveRef.current = drawPrimitive;
    drawPrimitive.setState({
      drawings,
      selectedId: contextMenu?.drawing.id ?? null,
      snapshotOverlay: overlaySnapshot
        ? { snapshot: overlaySnapshot.snapshot, drawings: overlaySnapshot.drawings }
        : null,
    });

    // Médias Móveis (overlay sem poluir escala de preço)
    const auxLineOpts = {
      lastValueVisible: false,
      priceLineVisible: false,
    };
    if (indicatorVis.emaFast && payload.ema_fast.length > 0) {
      const s = chart.addSeries(
        LineSeries,
        { color: "#f59e0b", lineWidth: 1, ...auxLineOpts },
        0,
      );
      s.setData(payload.ema_fast.map((p) => ({ time: p.time as Time, value: p.value })));
    }
    if (indicatorVis.emaSlow && payload.ema_slow.length > 0) {
      const s = chart.addSeries(
        LineSeries,
        { color: "#2962ff", lineWidth: 1, ...auxLineOpts },
        0,
      );
      s.setData(payload.ema_slow.map((p) => ({ time: p.time as Time, value: p.value })));
    }
    if (indicatorVis.smaLong && payload.sma_long.length > 0) {
      const s = chart.addSeries(
        LineSeries,
        { color: "#e040fb", lineWidth: 2, ...auxLineOpts },
        0,
      );
      s.setData(payload.sma_long.map((p) => ({ time: p.time as Time, value: p.value })));
    }

    // Bandas de Bollinger (20, 2)
    if (indicatorVis.bollinger && payload.bollinger.length > 0) {
      const upper = chart.addSeries(
        LineSeries,
        { color: "rgba(100, 181, 246, 0.55)", lineWidth: 1, ...auxLineOpts },
        0,
      );
      const mid = chart.addSeries(
        LineSeries,
        {
          color: "rgba(100, 181, 246, 0.35)",
          lineWidth: 1,
          lineStyle: LineStyle.Dashed,
          ...auxLineOpts,
        },
        0,
      );
      const lower = chart.addSeries(
        LineSeries,
        { color: "rgba(100, 181, 246, 0.55)", lineWidth: 1, ...auxLineOpts },
        0,
      );
      upper.setData(payload.bollinger.map((b) => ({ time: b.time as Time, value: b.upper })));
      mid.setData(payload.bollinger.map((b) => ({ time: b.time as Time, value: b.middle })));
      lower.setData(payload.bollinger.map((b) => ({ time: b.time as Time, value: b.lower })));
    }

    // Padrões de Candle (marcadores discretos por padrão; texto só se showPatternLabels = true)
    const filteredPatterns = payload.patterns.filter((p) => {
      if (p.bias === "BULLISH") return indicatorVis.patternsBullish;
      if (p.bias === "BEARISH") return indicatorVis.patternsBearish;
      return indicatorVis.patternsNeutral;
    });
    if (indicatorVis.patterns && filteredPatterns.length > 0) {
      const markers: SeriesMarker<Time>[] = filteredPatterns.map((p) => ({
        time: p.time as Time,
        position: p.bias === "BEARISH" ? "aboveBar" : "belowBar",
        color:
          p.bias === "BULLISH"
            ? "#26a69a"
            : p.bias === "BEARISH"
              ? "#ef5350"
              : "#9099ad",
        shape:
          p.bias === "BULLISH"
            ? "arrowUp"
            : p.bias === "BEARISH"
              ? "arrowDown"
              : "circle",
        ...(indicatorVis.showPatternLabels ? { text: p.label } : {}),
      }));
      createSeriesMarkers(candleSeries, markers);
    }

    // Pane 1: Volume (Cotas ou Financeiro)
    const volSeries = chart.addSeries(
      HistogramSeries,
      {
        priceFormat: { type: "volume" },
        lastValueVisible: false,
        priceLineVisible: false,
      },
      1,
    );
    volSeries.setData(
      payload.candles.map((c) => {
        const finVal =
          c.financial_volume ?? ((c.high + c.low + c.close) / 3) * c.volume;
        return {
          time: c.timestamp as Time,
          value: indicatorVis.financialVolume ? finVal : c.volume,
          color:
            c.close >= c.open
              ? "rgba(38, 166, 154, 0.45)"
              : "rgba(239, 83, 80, 0.45)",
        };
      }),
    );

    let nextPane = 2;

    // Pane IFR (RSI 14)
    const hasRsi = indicatorVis.rsi && payload.rsi.length > 0;
    if (hasRsi) {
      const rsiSeries = chart.addSeries(
        LineSeries,
        { color: "#ab47bc", lineWidth: 2, priceLineVisible: false },
        nextPane,
      );
      rsiSeries.setData(payload.rsi.map((p) => ({ time: p.time as Time, value: p.value })));
      rsiSeries.createPriceLine({
        price: 70,
        color: "rgba(239, 83, 80, 0.45)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
      });
      rsiSeries.createPriceLine({
        price: 50,
        color: "rgba(144, 153, 173, 0.25)",
        lineWidth: 1,
        lineStyle: LineStyle.Dotted,
        axisLabelVisible: false,
      });
      rsiSeries.createPriceLine({
        price: 30,
        color: "rgba(38, 166, 154, 0.45)",
        lineWidth: 1,
        lineStyle: LineStyle.Dashed,
        axisLabelVisible: true,
      });
      nextPane += 1;
    }

    // Pane MACD (12, 26, 9)
    const hasMacd = indicatorVis.macd && payload.macd.length > 0;
    if (hasMacd) {
      const macdHist = chart.addSeries(
        HistogramSeries,
        { lastValueVisible: false, priceLineVisible: false },
        nextPane,
      );
      macdHist.setData(
        payload.macd
          .filter((p) => p.histogram !== null)
          .map((p, idx, arr) => {
            const h = p.histogram as number;
            const prevH = idx > 0 ? (arr[idx - 1].histogram as number) : 0;
            const color =
              h >= 0
                ? h >= prevH
                  ? "#26a69a"
                  : "rgba(38, 166, 154, 0.45)"
                : h <= prevH
                  ? "#ef5350"
                  : "rgba(239, 83, 80, 0.45)";
            return { time: p.time as Time, value: h, color };
          }),
      );
      const macdLine = chart.addSeries(
        LineSeries,
        { color: "#2962ff", lineWidth: 1, ...auxLineOpts },
        nextPane,
      );
      macdLine.setData(payload.macd.map((p) => ({ time: p.time as Time, value: p.macd })));
      const sigLine = chart.addSeries(
        LineSeries,
        { color: "#f59e0b", lineWidth: 1, ...auxLineOpts },
        nextPane,
      );
      sigLine.setData(
        payload.macd
          .filter((p) => p.signal !== null)
          .map((p) => ({ time: p.time as Time, value: p.signal as number })),
      );
    }

    // Alturas dinâmicas dos panes conforme quantidade de osciladores ativos
    const panes = chart.panes();
    const oscCount = (hasRsi ? 1 : 0) + (hasMacd ? 1 : 0);
    const totalH = el.clientHeight;
    if (oscCount === 0) {
      if (panes[0]) panes[0].setHeight(Math.max(260, Math.floor(totalH * 0.82)));
      if (panes[1]) panes[1].setHeight(Math.max(60, Math.floor(totalH * 0.16)));
    } else if (oscCount === 1) {
      if (panes[0]) panes[0].setHeight(Math.max(240, Math.floor(totalH * 0.64)));
      if (panes[1]) panes[1].setHeight(Math.max(55, Math.floor(totalH * 0.14)));
      if (panes[2]) panes[2].setHeight(Math.max(85, Math.floor(totalH * 0.20)));
    } else {
      if (panes[0]) panes[0].setHeight(Math.max(220, Math.floor(totalH * 0.54)));
      if (panes[1]) panes[1].setHeight(Math.max(50, Math.floor(totalH * 0.12)));
      if (panes[2]) panes[2].setHeight(Math.max(70, Math.floor(totalH * 0.16)));
      if (panes[3]) panes[3].setHeight(Math.max(70, Math.floor(totalH * 0.16)));
    }

    // Aplica janela inicial correspondente ao Período Analisado atual
    applyPeriodZoom(
      chart,
      payload.candles,
      chartRangeRef.current,
      el.clientWidth,
    );

    // Volume Profile dinâmico por range visível
    let vpTimer: number | null = null;
    const refreshVolumeProfile = () => {
      if (!indicatorVis.volumeProfile) {
        vpPrimitive.setProfile(null);
        setVolumeProfile(null);
        return;
      }
      const vr = chart.timeScale().getVisibleRange();
      const fromTs = vr ? Number(vr.from) : undefined;
      const toTs = vr ? Number(vr.to) : undefined;
      kamiApi
        .getVolumeProfile({
          asset_id: payload.asset_id,
          interval: payload.interval,
          adjusted: payload.adjusted,
          from_ts: Number.isFinite(fromTs) ? fromTs : undefined,
          to_ts: Number.isFinite(toTs) ? toTs : undefined,
          num_bins: 24,
          use_financial_volume: indicatorVis.financialVolume,
        })
        .then((vp) => {
          vpPrimitive.setProfile(vp);
          setVolumeProfile(vp);
        })
        .catch(() => {});
    };

    refreshVolumeProfile();
    chart.timeScale().subscribeVisibleTimeRangeChange(() => {
      if (vpTimer) window.clearTimeout(vpTimer);
      vpTimer = window.setTimeout(refreshVolumeProfile, 180);
    });

    // Interação de desenho (clique no gráfico)
    chart.subscribeClick((param) => {
      const currentTool = toolRef.current;
      if (currentTool === "CURSOR" || !param.point || param.time === undefined) return;
      const rawPrice = candleSeries.coordinateToPrice(param.point.y);
      if (rawPrice === null) return;
      const clickTime = Number(param.time);
      const candle = payloadRef.current?.candles.find((c) => c.timestamp === clickTime);
      const price = magnetRef.current
        ? snapPriceToOhlc(candle, rawPrice)
        : Number(rawPrice.toFixed(4));

      const nextPts = [...draftRef.current, { time: clickTime, price }];
      const needed = requiredPointsForTool(currentTool);

      if (nextPts.length < needed) {
        setDraftPoints(nextPts);
        drawPrimitive.setState({
          draft: { toolType: currentTool, points: nextPts, color: "#2962ff" },
        });
      } else {
        setDraftPoints([]);
        drawPrimitive.setState({ draft: null });
        const curPayload = payloadRef.current;
        if (!curPayload) return;
        const defaultColor =
          currentTool === "HLINE"
            ? "#f59e0b"
            : currentTool === "FIB_RETRACE"
              ? FIB_MULTICOLOR_VALUE
              : "#42a5f5";
        kamiApi
          .saveDrawing({
            asset_id: curPayload.asset_id,
            interval: curPayload.interval,
            snapshot_id: null,
            tool_type: currentTool,
            points: nextPts,
            style: {
              color: defaultColor,
              line_width: 2,
              line_style: "solid",
              fill_color: hexToRgba(defaultColor, 0.14),
              show_labels: true,
              show_extensions: false,
            },
            label: currentTool === "HLINE" ? "S/R" : null,
            visible: true,
            locked: false,
          })
          .then((saved) => {
            setDrawings((prev) => [...prev, saved]);
            setActiveTool("CURSOR");
            setSyncMessage("Desenho salvo no SQLite.");
          })
          .catch((e) => setErrorMessage(String(e)));
      }
    });

    // Hover OHLCV + padrão de candle no HUD e preview de desenho em andamento
    chart.subscribeCrosshairMove((param) => {
      if (param.time !== undefined) {
        const ts = Number(param.time);
        const c = payloadRef.current?.candles.find((bar) => bar.timestamp === ts) ?? null;
        setHoveredCandle(c);
        if (indicatorVis.patterns && c) {
          const hit = filteredPatterns.find((p) => p.time === ts) ?? null;
          setHoveredPattern(hit);
        } else {
          setHoveredPattern(null);
        }
      } else {
        setHoveredCandle(null);
        setHoveredPattern(null);
      }

      const currentTool = toolRef.current;
      if (
        draftRef.current.length === 0 &&
        param.point &&
        (param.paneIndex === undefined || param.paneIndex === 0)
      ) {
        const hovered = drawPrimitive.findDrawingAt(param.point.x, param.point.y);
        drawPrimitive.setHoveredId(hovered?.id ?? null);
      } else {
        drawPrimitive.setHoveredId(null);
      }

      if (currentTool === "CURSOR" || draftRef.current.length === 0 || !param.point || param.time === undefined) {
        return;
      }
      const rawPrice = candleSeries.coordinateToPrice(param.point.y);
      if (rawPrice === null) return;
      const hoverTime = Number(param.time);
      const hoverCandle = payloadRef.current?.candles.find(
        (c) => c.timestamp === hoverTime,
      );
      const previewPrice = magnetRef.current
        ? snapPriceToOhlc(hoverCandle, rawPrice)
        : Number(rawPrice.toFixed(4));
      drawPrimitive.setState({
        draft: {
          toolType: currentTool,
          points: [...draftRef.current, { time: hoverTime, price: previewPrice }],
          color: "#2962ff",
        },
      });
    });

    const resizeObs = new ResizeObserver((entries) => {
      for (const entry of entries) {
        chart.applyOptions({
          width: entry.contentRect.width,
          height: entry.contentRect.height,
          timeScale: {
            minBarSpacing: computeMinBarSpacing(
              payload.candles.length,
              entry.contentRect.width,
            ),
          },
        });
      }
    });
    resizeObs.observe(el);

    return () => {
      if (vpTimer) window.clearTimeout(vpTimer);
      resizeObs.disconnect();
      chart.remove();
      chartRef.current = null;
      candleSeriesRef.current = null;
      vpPrimitiveRef.current = null;
      drawPrimitiveRef.current = null;
    };
  }, [payload, indicatorVis, indicatorParams]);

  // Atualiza desenhos/overlay/seleção sem recriar o gráfico inteiro
  useEffect(() => {
    drawPrimitiveRef.current?.setState({
      drawings,
      selectedId: contextMenu?.drawing.id ?? null,
      snapshotOverlay: overlaySnapshot
        ? { snapshot: overlaySnapshot.snapshot, drawings: overlaySnapshot.drawings }
        : null,
    });
  }, [drawings, overlaySnapshot, contextMenu]);

  useEffect(() => {
    setLabelDraft(contextMenu?.drawing.label ?? "");
  }, [contextMenu?.drawing.id, contextMenu?.drawing.label]);

  // Fecha o menu de contexto ao clicar fora, rolar o gráfico ou pressionar Esc
  useEffect(() => {
    if (!contextMenu) return;
    const handlePointerDown = (ev: PointerEvent) => {
      if (contextMenuRef.current?.contains(ev.target as Node)) return;
      setContextMenu(null);
    };
    const handleWheel = () => setContextMenu(null);
    const handleKeyDown = (ev: KeyboardEvent) => {
      if (ev.key === "Escape") {
        setContextMenu(null);
      }
    };
    window.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("wheel", handleWheel, { passive: true, capture: true });
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown, true);
      window.removeEventListener("wheel", handleWheel, true);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [contextMenu]);

  // Reseta o zoom (horizontal e vertical) para mostrar 100% do Período Analisado
  useEffect(() => {
    const chart = chartRef.current;
    if (!chart || !payload || payload.candles.length === 0) return;
    applyPeriodZoom(
      chart,
      payload.candles,
      chartRange,
      containerRef.current?.clientWidth ?? 800,
    );
    setContextMenu(null);
  }, [chartRange, zoomResetNonce, payload]);

  const handleSyncAsset = async () => {
    if (!selectedAssetId) return;
    setSyncing(true);
    setErrorMessage(null);
    try {
      autoSyncedKeysRef.current.clear();
      const report = await kamiApi.syncAssetData(selectedAssetId, true);
      setSyncMessage(
        `${report.ticker}: ${report.candles_saved} candles e ${report.events_saved} eventos sincronizados.`,
      );
      await refreshPortfolio();
      const refreshed = await kamiApi.getChartPayload({
        asset_id: selectedAssetId,
        interval: candleInterval,
        adjusted,
        params: indicatorParams,
      });
      setPayload(refreshed);
    } catch (err) {
      setErrorMessage(String(err));
    } finally {
      setSyncing(false);
    }
  };

  const handleDeleteDrawing = async (id: number) => {
    try {
      await kamiApi.deleteDrawing(id);
      setDrawings((prev) => prev.filter((d) => d.id !== id));
      setContextMenu((prev) => (prev?.drawing.id === id ? null : prev));
      drawPrimitiveRef.current?.setHoveredId(null);
      setSyncMessage("Desenho removido.");
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleUpdateDrawingColor = async (
    drawing: ChartDrawing,
    nextColor: string,
  ) => {
    if (drawing.style.color.toLowerCase() === nextColor.toLowerCase()) return;
    const nextStyle = {
      ...drawing.style,
      color: nextColor,
      fill_color: hexToRgba(nextColor, 0.14),
    };
    const optimistic: ChartDrawing = { ...drawing, style: nextStyle };
    setDrawings((prev) => prev.map((d) => (d.id === drawing.id ? optimistic : d)));
    setContextMenu((prev) =>
      prev && prev.drawing.id === drawing.id
        ? { ...prev, drawing: optimistic }
        : prev,
    );

    try {
      const saved = await kamiApi.saveDrawing({
        id: drawing.id,
        asset_id: drawing.asset_id,
        interval: drawing.interval,
        snapshot_id: drawing.snapshot_id,
        tool_type: drawing.tool_type,
        points: drawing.points,
        style: nextStyle,
        label: drawing.label,
        visible: drawing.visible,
        locked: drawing.locked,
      });
      setDrawings((prev) => prev.map((d) => (d.id === saved.id ? saved : d)));
      setContextMenu((prev) =>
        prev && prev.drawing.id === saved.id ? { ...prev, drawing: saved } : prev,
      );
    } catch (err) {
      setDrawings((prev) => prev.map((d) => (d.id === drawing.id ? drawing : d)));
      setContextMenu((prev) =>
        prev && prev.drawing.id === drawing.id ? { ...prev, drawing } : prev,
      );
      setErrorMessage(String(err));
    }
  };

  const handleUpdateDrawingLabel = async (
    drawing: ChartDrawing,
    rawLabel: string,
  ) => {
    const normalized = rawLabel.trim() ? rawLabel.trim() : null;
    if ((drawing.label ?? null) === normalized) return;

    const optimistic: ChartDrawing = { ...drawing, label: normalized };
    setDrawings((prev) => prev.map((d) => (d.id === drawing.id ? optimistic : d)));
    setContextMenu((prev) =>
      prev && prev.drawing.id === drawing.id
        ? { ...prev, drawing: optimistic }
        : prev,
    );

    try {
      const saved = await kamiApi.saveDrawing({
        id: drawing.id,
        asset_id: drawing.asset_id,
        interval: drawing.interval,
        snapshot_id: drawing.snapshot_id,
        tool_type: drawing.tool_type,
        points: drawing.points,
        style: drawing.style,
        label: normalized,
        visible: drawing.visible,
        locked: drawing.locked,
      });
      setDrawings((prev) => prev.map((d) => (d.id === saved.id ? saved : d)));
      setContextMenu((prev) =>
        prev && prev.drawing.id === saved.id ? { ...prev, drawing: saved } : prev,
      );
    } catch (err) {
      setDrawings((prev) => prev.map((d) => (d.id === drawing.id ? drawing : d)));
      setContextMenu((prev) =>
        prev && prev.drawing.id === drawing.id ? { ...prev, drawing } : prev,
      );
      setErrorMessage(String(err));
    }
  };

  const handleCanvasContextMenu = (e: React.MouseEvent<HTMLDivElement>) => {
    const wrapEl = canvasWrapRef.current;
    const chart = chartRef.current;
    const drawPrim = drawPrimitiveRef.current;
    if (!wrapEl || !chart || !drawPrim) return;

    e.preventDefault();

    const paneRow = chart.panes()[0]?.getHTMLElement();
    const plotCell = (paneRow?.children[1] as HTMLElement | undefined) ?? null;
    if (!plotCell) {
      setContextMenu(null);
      return;
    }

    const plotRect = plotCell.getBoundingClientRect();
    const localX = e.clientX - plotRect.left;
    const localY = e.clientY - plotRect.top;

    if (
      localX < 0 ||
      localX > plotRect.width ||
      localY < 0 ||
      localY > plotRect.height
    ) {
      setContextMenu(null);
      return;
    }

    const hit = drawPrim.findDrawingAt(localX, localY);
    if (!hit) {
      setContextMenu(null);
      if (draftPoints.length > 0) {
        setDraftPoints([]);
        drawPrim.setState({ draft: null });
      }
      return;
    }

    const wrapRect = wrapEl.getBoundingClientRect();
    const menuWidth = 264;
    const menuHeight = 212;
    const rawX = e.clientX - wrapRect.left;
    const rawY = e.clientY - wrapRect.top;
    const x = Math.max(8, Math.min(rawX, wrapRect.width - menuWidth - 8));
    const y = Math.max(8, Math.min(rawY, wrapRect.height - menuHeight - 8));

    setShowIndMenu(false);
    setShowDrawList(false);
    setContextMenu({ drawing: hit, x, y });
  };

  const handleSaveSnapshot = async () => {
    if (!payload || !snapTitle.trim()) return;
    const lastCandle = payload.candles[payload.candles.length - 1];
    const vr = chartRef.current?.timeScale().getVisibleRange();
    let pngBase64: string | null = null;
    try {
      const canvas = chartRef.current?.takeScreenshot();
      if (canvas) pngBase64 = canvas.toDataURL("image/png");
    } catch {
      pngBase64 = null;
    }

    try {
      await kamiApi.createSnapshot({
        asset_id: payload.asset_id,
        interval: payload.interval,
        title: snapTitle.trim(),
        thesis: snapThesis.trim(),
        direction: snapDir,
        ref_price: lastCandle ? lastCandle.close : 0,
        target_price: snapTarget.trim() ? Number(snapTarget.replace(",", ".")) : null,
        stop_price: snapStop.trim() ? Number(snapStop.replace(",", ".")) : null,
        visible_from: vr ? Number(vr.from) : null,
        visible_to: vr ? Number(vr.to) : null,
        indicators_state_json: JSON.stringify({
          vis: indicatorVis,
          params: indicatorParams,
          range: chartRange,
        }),
        png_base64: pngBase64,
      });
      setShowSnapModal(false);
      setSnapTitle("");
      setSnapThesis("");
      setSnapTarget("");
      setSnapStop("");
      setSyncMessage("Estudo salvo com sucesso para revisão posterior!");
      await refreshPortfolio();
    } catch (err) {
      setErrorMessage(String(err));
    }
  };

  const handleOpenDumpModal = () => {
    const vr = chartRef.current?.timeScale().getVisibleRange();
    if (vr && Number.isFinite(Number(vr.from)) && Number.isFinite(Number(vr.to))) {
      setDumpVisibleWindow({ from: Number(vr.from), to: Number(vr.to) });
    } else {
      setDumpVisibleWindow(null);
    }
    setShowIndMenu(false);
    setShowDrawList(false);
    setContextMenu(null);
    setDumpCopied(false);
    setShowDumpModal(true);
  };

  const dumpResult = useMemo(() => {
    if (!showDumpModal || !payload) return null;
    return buildChartAnalysisDump({
      payload,
      assetType: activeAsset?.asset.asset_type ?? null,
      sector: activeAsset?.asset.sector ?? null,
      chartRange,
      visibleTimeWindow: dumpVisibleWindow,
      indicatorParams,
      indicatorVis,
      volumeProfile,
      drawings,
      overlaySnapshot,
      userPrompt: dumpPrompt,
    });
  }, [
    showDumpModal,
    payload,
    activeAsset,
    chartRange,
    dumpVisibleWindow,
    indicatorParams,
    indicatorVis,
    volumeProfile,
    drawings,
    overlaySnapshot,
    dumpPrompt,
  ]);

  const handleCopyDump = async () => {
    if (!dumpResult) return;
    try {
      if (
        navigator.clipboard &&
        typeof navigator.clipboard.writeText === "function"
      ) {
        await navigator.clipboard.writeText(dumpResult.markdown);
      } else {
        const ta = document.createElement("textarea");
        ta.value = dumpResult.markdown;
        ta.style.position = "fixed";
        ta.style.opacity = "0";
        document.body.appendChild(ta);
        ta.select();
        document.execCommand("copy");
        document.body.removeChild(ta);
      }
      setDumpCopied(true);
      setSyncMessage("Dump da análise copiado para a área de transferência.");
      window.setTimeout(() => setDumpCopied(false), 2000);
    } catch (err) {
      setErrorMessage(
        `Falha ao copiar para a área de transferência: ${String(err)}`,
      );
    }
  };

  const lastCandle = payload?.candles[payload.candles.length - 1];
  const hudCandle = hoveredCandle ?? lastCandle;

  const activeChips: Array<{ key: keyof IndicatorVisibility; label: string; color?: string }> = [];
  if (indicatorVis.emaFast) activeChips.push({ key: "emaFast", label: `EMA ${indicatorParams.ema_fast}`, color: "#f59e0b" });
  if (indicatorVis.emaSlow) activeChips.push({ key: "emaSlow", label: `EMA ${indicatorParams.ema_slow}`, color: "#2962ff" });
  if (indicatorVis.smaLong) activeChips.push({ key: "smaLong", label: `SMA ${indicatorParams.sma_long}`, color: "#e040fb" });
  if (indicatorVis.bollinger) activeChips.push({ key: "bollinger", label: `BB ${indicatorParams.bb_period},${indicatorParams.bb_std_dev}`, color: "#64b5f6" });
  if (indicatorVis.volumeProfile) activeChips.push({ key: "volumeProfile", label: "VPVR", color: "#26a69a" });
  if (indicatorVis.rsi) activeChips.push({ key: "rsi", label: `IFR ${indicatorParams.rsi_period}`, color: "#ab47bc" });
  if (indicatorVis.macd) activeChips.push({ key: "macd", label: `MACD ${indicatorParams.macd_fast},${indicatorParams.macd_slow},${indicatorParams.macd_signal}`, color: "#2962ff" });
  if (indicatorVis.patterns) activeChips.push({ key: "patterns", label: "Padrões", color: "#9099ad" });
  const activeIndCount = activeChips.length;

  return (
    <div className="chart-workspace">
      {/* Barra superior do gráfico */}
      <div className="chart-toolbar">
        <div className="toolbar-group">
          <strong className="ticker" style={{ marginRight: 6 }}>
            {activeAsset ? activeAsset.asset.ticker : "—"}
          </strong>
          {activeAsset && (
            <span className="badge">{activeAsset.asset.asset_type}</span>
          )}
          <div className="divider-v" />
          <span className="toolbar-label" title="Intervalo de cada candle (timeframe)">
            Vela
          </span>
          {CANDLE_INTERVAL_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              className={`period-btn ${candleInterval === opt.value ? "active" : ""}`}
              title={opt.title}
              onClick={() => setCandleInterval(opt.value)}
            >
              {opt.label}
            </button>
          ))}
          <div className="divider-v" />
          <span className="toolbar-label" title="Janela de tempo analisada">
            Período
          </span>
          {CHART_RANGE_OPTIONS.map((opt) => (
            <button
              key={opt.value}
              className={`period-btn ${chartRange === opt.value ? "active" : ""}`}
              title={opt.title}
              onClick={() => setChartRange(opt.value)}
            >
              {opt.label}
            </button>
          ))}
          <button
            type="button"
            className="period-btn period-reset-btn"
            onClick={requestZoomReset}
            disabled={!payload || payload.candles.length === 0}
            title={`Resetar zoom para o total do período (${formatChartRangeLabel(chartRange)})`}
            aria-label="Resetar zoom para o total do período"
          >
            <RotateCcw size={13} />
            <span>Resetar Zoom</span>
          </button>
          <div className="divider-v" />
          <button
            className={`period-btn ${adjusted ? "active" : ""}`}
            onClick={() => setAdjusted(!adjusted)}
            title="Alterna série ajustada por proventos/splits vs nominal"
          >
            {adjusted ? "ADJ" : "NOM"}
          </button>
        </div>

        <div className="toolbar-group">
          <button
            className={`btn btn-sm ${showIndMenu ? "btn-primary" : ""}`}
            onClick={() => {
              setShowIndMenu((v) => !v);
              setShowDrawList(false);
            }}
          >
            <SlidersHorizontal size={14} />{" "}
            {activeIndCount > 0 ? `Indicadores (${activeIndCount})` : "Indicadores"}
          </button>
          <button
            className={`btn btn-sm ${showDrawList ? "btn-primary" : ""}`}
            onClick={() => {
              setShowDrawList((v) => !v);
              setShowIndMenu(false);
            }}
          >
            <Layers size={14} /> Desenhos ({drawings.length})
          </button>
          <button
            className="btn btn-sm"
            onClick={handleOpenDumpModal}
            disabled={!payload || payload.candles.length === 0}
            title="Gerar dump completo da análise em Markdown para colar em uma LLM"
          >
            <FileText size={14} /> Dump LLM
          </button>
          <button
            className="btn btn-sm"
            onClick={() => setShowSnapModal(true)}
            disabled={!payload || payload.candles.length === 0}
          >
            <Camera size={14} /> Salvar Estudo
          </button>
          <button
            className="btn btn-sm btn-primary"
            onClick={handleSyncAsset}
            disabled={!selectedAssetId || syncing}
          >
            <RefreshCw size={14} /> {syncing ? "Sincronizando..." : "Sync Yahoo"}
          </button>
        </div>
      </div>

      {/* Área principal: barra lateral de desenho + canvas */}
      <div className="chart-stage">
        <div className="drawing-bar">
          {TOOL_BUTTONS.map((b) => (
            <button
              key={b.tool}
              className={`btn-icon ${activeTool === b.tool ? "active" : ""}`}
              title={b.label}
              onClick={() => {
                setActiveTool(b.tool);
                setDraftPoints([]);
                drawPrimitiveRef.current?.setState({ draft: null });
                setContextMenu(null);
              }}
            >
              {b.icon}
            </button>
          ))}
          <div style={{ width: 22, height: 1, background: "var(--border)", margin: "4px 0" }} />
          <button
            className={`btn-icon ${magnetEnabled ? "active" : ""}`}
            title="Ímã OHLC (snap magnético nos candles)"
            onClick={toggleMagnet}
          >
            <Magnet size={16} />
          </button>
        </div>

        <div className="chart-canvas-wrap" ref={canvasWrapRef}>
          {!selectedAssetId ? (
            <div className="empty-state">
              <TrendingUp size={36} />
              <strong>Adicione um ativo B3 na aba Carteira</strong>
              <span>Ex.: PETR4, VALE3, ITUB4, HGLG11, BOVA11 (com ou sem cotas).</span>
            </div>
          ) : loadingChart ? (
            <div className="empty-state">Carregando gráfico...</div>
          ) : !payload || payload.candles.length === 0 ? (
            <div className="empty-state">
              <strong>Nenhum histórico carregado para {activeAsset?.asset.ticker}</strong>
              <span>Clique em &ldquo;Sync Yahoo&rdquo; acima para baixar velas, splits e proventos.</span>
              <button className="btn btn-primary" onClick={handleSyncAsset} disabled={syncing}>
                <RefreshCw size={14} /> {syncing ? "Sincronizando..." : "Baixar Histórico da B3"}
              </button>
            </div>
          ) : (
            <>
              <div className="chart-hud">
                <div className="chart-hud-main">
                  <strong>{payload.ticker}</strong>
                  {hudCandle && (
                    <>
                      <span>O {hudCandle.open.toFixed(2)}</span>
                      <span>H {hudCandle.high.toFixed(2)}</span>
                      <span>L {hudCandle.low.toFixed(2)}</span>
                      <span className={hudCandle.close >= hudCandle.open ? "pos" : "neg"}>
                        C {hudCandle.close.toFixed(2)}
                      </span>
                      <span>
                        Vol {formatCompactVolume(
                          indicatorVis.financialVolume
                            ? (hudCandle.financial_volume ??
                                ((hudCandle.high + hudCandle.low + hudCandle.close) / 3) *
                                  hudCandle.volume)
                            : hudCandle.volume,
                        )}
                      </span>
                    </>
                  )}
                  {hoveredPattern && (
                    <span
                      className={`badge ${
                        hoveredPattern.bias === "BULLISH"
                          ? "badge-bull"
                          : hoveredPattern.bias === "BEARISH"
                            ? "badge-bear"
                            : ""
                      }`}
                    >
                      {hoveredPattern.label}
                    </span>
                  )}
                  {activeTool !== "CURSOR" && (
                    <span style={{ color: "#70a5ff" }}>
                      {activeTool} ({draftPoints.length}/{requiredPointsForTool(activeTool)})
                    </span>
                  )}
                </div>
                {activeChips.length > 0 && (
                  <div className="chart-hud-chips">
                    {activeChips.map((chip) => (
                      <span key={chip.key} className="indicator-chip">
                        {chip.color && (
                          <span style={{ color: chip.color }}>●</span>
                        )}
                        {chip.label}
                        <button
                          type="button"
                          title={`Ocultar ${chip.label}`}
                          onClick={() => toggleIndicator(chip.key)}
                        >
                          ×
                        </button>
                      </span>
                    ))}
                  </div>
                )}
              </div>
              <div
                ref={containerRef}
                onContextMenu={handleCanvasContextMenu}
                style={{ width: "100%", height: "100%" }}
              />
            </>
          )}

          {contextMenu && (
            <div
              ref={contextMenuRef}
              className="drawing-context-menu"
              style={{ left: contextMenu.x, top: contextMenu.y }}
              role="menu"
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
            >
              <div className="drawing-context-header">
                <span
                  className="drawing-context-dot"
                  style={{
                    background:
                      contextMenu.drawing.style.color === FIB_MULTICOLOR_VALUE
                        ? MULTICOLOR_SWATCH_BG
                        : contextMenu.drawing.style.color || "#2962ff",
                  }}
                />
                <span className="drawing-context-title">
                  {formatDrawingToolLabel(contextMenu.drawing.tool_type)}
                </span>
                {contextMenu.drawing.points[0] && (
                  <span className="drawing-context-price">
                    R$ {contextMenu.drawing.points[0].price.toFixed(2)}
                  </span>
                )}
              </div>
              <div className="drawing-label-section">
                <span className="drawing-color-label">Anotação / Rótulo</span>
                <input
                  type="text"
                  className="drawing-label-input"
                  maxLength={80}
                  placeholder="Ex.: LTA primária, Zona de compra..."
                  value={labelDraft}
                  onChange={(e) => setLabelDraft(e.target.value)}
                  onBlur={() =>
                    handleUpdateDrawingLabel(contextMenu.drawing, labelDraft)
                  }
                  onKeyDown={(e) => {
                    if (e.key === "Enter") {
                      e.preventDefault();
                      handleUpdateDrawingLabel(contextMenu.drawing, labelDraft);
                      setContextMenu(null);
                    }
                  }}
                />
              </div>
              <div className="drawing-color-section">
                <span className="drawing-color-label">Cor</span>
                <div className="drawing-color-palette">
                  {contextMenu.drawing.tool_type === "FIB_RETRACE" && (
                    <button
                      type="button"
                      className={`drawing-color-swatch ${
                        contextMenu.drawing.style.color === FIB_MULTICOLOR_VALUE
                          ? "active"
                          : ""
                      }`}
                      style={{ background: MULTICOLOR_SWATCH_BG }}
                      title="Multicor (padrão Fibonacci)"
                      aria-label="Cor Multicor"
                      onClick={() =>
                        handleUpdateDrawingColor(
                          contextMenu.drawing,
                          FIB_MULTICOLOR_VALUE,
                        )
                      }
                    />
                  )}
                  {DRAWING_THEME_COLORS.map((c) => {
                    const isActive =
                      contextMenu.drawing.style.color.toLowerCase() ===
                      c.value.toLowerCase();
                    return (
                      <button
                        key={c.value}
                        type="button"
                        className={`drawing-color-swatch ${isActive ? "active" : ""}`}
                        style={{ backgroundColor: c.value }}
                        title={c.label}
                        aria-label={`Cor ${c.label}`}
                        onClick={() =>
                          handleUpdateDrawingColor(contextMenu.drawing, c.value)
                        }
                      />
                    );
                  })}
                </div>
              </div>
              <div className="drawing-context-divider" />
              <button
                type="button"
                className="drawing-context-item danger"
                role="menuitem"
                onClick={() => handleDeleteDrawing(contextMenu.drawing.id)}
              >
                <Trash2 size={14} />
                <span>Apagar desenho</span>
              </button>
            </div>
          )}

          {overlaySnapshot && (
            <div className="overlay-banner">
              <span>
                Estudo sobreposto: {overlaySnapshot.snapshot.title} (Ref{" "}
                {formatBrl(overlaySnapshot.snapshot.ref_price)})
              </span>
              <button
                className="btn-icon"
                style={{ color: "#fff", padding: 2 }}
                onClick={() => setOverlaySnapshot(null)}
                title="Fechar sobreposição"
              >
                <X size={14} />
              </button>
            </div>
          )}

          {/* Popover de Indicadores */}
          {showIndMenu && (
            <div className="popover">
              <h4>Presets</h4>
              <div className="preset-bar">
                <button
                  className="btn btn-sm"
                  onClick={() => applyIndicatorPreset("clean")}
                >
                  Limpo
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => applyIndicatorPreset("trend")}
                >
                  Tendência
                </button>
                <button
                  className="btn btn-sm"
                  onClick={() => applyIndicatorPreset("full")}
                >
                  Completo
                </button>
              </div>
              <h4>Médias e Volatilidade</h4>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.emaFast}
                    onChange={() => toggleIndicator("emaFast")}
                  />
                  EMA {indicatorParams.ema_fast}
                </label>
                <span style={{ color: "#f59e0b" }}>●</span>
              </div>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.emaSlow}
                    onChange={() => toggleIndicator("emaSlow")}
                  />
                  EMA {indicatorParams.ema_slow}
                </label>
                <span style={{ color: "#2962ff" }}>●</span>
              </div>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.smaLong}
                    onChange={() => toggleIndicator("smaLong")}
                  />
                  SMA {indicatorParams.sma_long}
                </label>
                <span style={{ color: "#e040fb" }}>●</span>
              </div>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.bollinger}
                    onChange={() => toggleIndicator("bollinger")}
                  />
                  Bandas de Bollinger ({indicatorParams.bb_period}, {indicatorParams.bb_std_dev})
                </label>
              </div>

              <h4>Volume e Momentum</h4>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.financialVolume}
                    onChange={() => toggleIndicator("financialVolume")}
                  />
                  Usar Volume Financeiro (R$)
                </label>
              </div>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.volumeProfile}
                    onChange={() => toggleIndicator("volumeProfile")}
                  />
                  Volume Profile (VPVR / POC)
                </label>
              </div>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.rsi}
                    onChange={() => toggleIndicator("rsi")}
                  />
                  IFR / RSI ({indicatorParams.rsi_period})
                </label>
              </div>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.macd}
                    onChange={() => toggleIndicator("macd")}
                  />
                  MACD ({indicatorParams.macd_fast},{indicatorParams.macd_slow},
                  {indicatorParams.macd_signal})
                </label>
              </div>

              <div className="form-grid" style={{ gridTemplateColumns: "1fr 1fr 1fr" }}>
                <div className="field">
                  <label>Fast</label>
                  <input
                    type="number"
                    min={2}
                    value={indicatorParams.macd_fast}
                    onChange={(e) =>
                      updateIndicatorParams({ macd_fast: Number(e.target.value) || 12 })
                    }
                  />
                </div>
                <div className="field">
                  <label>Slow</label>
                  <input
                    type="number"
                    min={3}
                    value={indicatorParams.macd_slow}
                    onChange={(e) =>
                      updateIndicatorParams({ macd_slow: Number(e.target.value) || 26 })
                    }
                  />
                </div>
                <div className="field">
                  <label>Signal</label>
                  <input
                    type="number"
                    min={2}
                    value={indicatorParams.macd_signal}
                    onChange={(e) =>
                      updateIndicatorParams({ macd_signal: Number(e.target.value) || 9 })
                    }
                  />
                </div>
              </div>

              <h4>Padrões de Candle</h4>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.patterns}
                    onChange={() => toggleIndicator("patterns")}
                  />
                  Detectar padrões automaticamente
                </label>
              </div>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.patternsBullish}
                    onChange={() => toggleIndicator("patternsBullish")}
                  />
                  Alta
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.patternsBearish}
                    onChange={() => toggleIndicator("patternsBearish")}
                  />
                  Baixa
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.patternsNeutral}
                    onChange={() => toggleIndicator("patternsNeutral")}
                  />
                  Neutro
                </label>
              </div>
              <div className="ind-row">
                <label>
                  <input
                    type="checkbox"
                    checked={indicatorVis.showPatternLabels}
                    onChange={() => toggleIndicator("showPatternLabels")}
                  />
                  Mostrar nomes dos padrões no gráfico
                </label>
              </div>
            </div>
          )}

          {/* Popover de Desenhos Salvos */}
          {showDrawList && (
            <div className="popover">
              <h4>Desenhos ({formatCandleIntervalLabel(candleInterval)})</h4>
              {drawings.length === 0 ? (
                <span style={{ color: "var(--text-secondary)", fontSize: 12 }}>
                  Nenhum desenho salvo neste intervalo de vela.
                </span>
              ) : (
                drawings.map((d) => (
                  <div key={d.id} className="ind-row">
                    <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <span
                        className="drawing-context-dot"
                        style={{
                          background:
                            d.style.color === FIB_MULTICOLOR_VALUE
                              ? MULTICOLOR_SWATCH_BG
                              : d.style.color || "#2962ff",
                        }}
                      />
                      <strong>{formatDrawingToolLabel(d.tool_type)}</strong>{" "}
                      <span style={{ color: "var(--text-secondary)" }}>
                        {d.points[0] ? `R$ ${d.points[0].price.toFixed(2)}` : ""}
                        {d.label?.trim() ? ` · "${d.label.trim()}"` : ""}
                      </span>
                    </span>
                    <button
                      className="btn-icon"
                      onClick={() => handleDeleteDrawing(d.id)}
                      title="Excluir desenho"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}
        </div>
      </div>

      {/* Modal Salvar Estudo / Snapshot */}
      {showSnapModal && payload && (
        <div className="modal-backdrop">
          <div className="modal">
            <div className="modal-header">
              <h3>
                Salvar Estudo — {payload.ticker} (
                {formatCandleIntervalLabel(candleInterval)} · {chartRange})
              </h3>
              <button className="btn-icon" onClick={() => setShowSnapModal(false)}>
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="form-grid">
                <div className="field full">
                  <label>Título do Estudo</label>
                  <input
                    placeholder="Ex.: Rompimento de resistência com volume acima da média"
                    value={snapTitle}
                    onChange={(e) => setSnapTitle(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Direção Esperada</label>
                  <select
                    value={snapDir}
                    onChange={(e) => setSnapDir(e.target.value as SnapshotDirection)}
                  >
                    <option value="BULLISH">Alta</option>
                    <option value="BEARISH">Baixa</option>
                    <option value="NEUTRAL">Neutro</option>
                  </select>
                </div>
                <div className="field">
                  <label>Preço de Referência</label>
                  <input value={lastCandle ? lastCandle.close.toFixed(2) : "—"} disabled />
                </div>
                <div className="field">
                  <label>Preço-Alvo (opcional)</label>
                  <input
                    placeholder="ex.: 42.50"
                    value={snapTarget}
                    onChange={(e) => setSnapTarget(e.target.value)}
                  />
                </div>
                <div className="field">
                  <label>Stop (opcional)</label>
                  <input
                    placeholder="ex.: 34.00"
                    value={snapStop}
                    onChange={(e) => setSnapStop(e.target.value)}
                  />
                </div>
                <div className="field full">
                  <label>Tese / Observações</label>
                  <textarea
                    rows={3}
                    placeholder="Descreva os motivos da entrada, suporte/resistência, padrão de candle ou divergência..."
                    value={snapThesis}
                    onChange={(e) => setSnapThesis(e.target.value)}
                  />
                </div>
              </div>
              <span style={{ fontSize: 11, color: "var(--text-secondary)" }}>
                Será salva uma cópia imutável dos {drawings.length} desenho(s) atuais + captura PNG
                para comparar posteriormente se a análise deu certo.
              </span>
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setShowSnapModal(false)}>
                Cancelar
              </button>
              <button
                className="btn btn-primary"
                onClick={handleSaveSnapshot}
                disabled={!snapTitle.trim()}
              >
                Salvar Estudo
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Modal Dump da Análise para LLM */}
      {showDumpModal && payload && dumpResult && (
        <div className="modal-backdrop">
          <div className="modal wide">
            <div className="modal-header">
              <h3>
                Dump da Análise para LLM — {payload.ticker} (
                {formatCandleIntervalLabel(candleInterval)} · {chartRange})
              </h3>
              <button
                className="btn-icon"
                onClick={() => setShowDumpModal(false)}
                title="Fechar"
              >
                <X size={16} />
              </button>
            </div>
            <div className="modal-body">
              <div className="field full">
                <label>Sua Tese, Contexto ou Pergunta para a LLM (opcional)</label>
                <textarea
                  rows={2}
                  placeholder="Ex.: Estou avaliando entrada no pullback da LTA com stop abaixo da zona de suporte. Avalie confluências e risco/retorno..."
                  value={dumpPrompt}
                  onChange={(e) => setDumpPrompt(e.target.value)}
                />
              </div>

              <div className="dump-meta-bar">
                <span className="badge">
                  {dumpResult.summary.visibleCandlesCount} candles na janela (últimos{" "}
                  {dumpResult.summary.exportedCandlesCount} na tabela)
                </span>
                <span className="badge">
                  {dumpResult.summary.activeIndicatorsCount} indicador(es) ativo(s)
                </span>
                <span className="badge">
                  {dumpResult.summary.visibleDrawingsCount} desenho(s) / anotação(ões)
                </span>
                {overlaySnapshot && (
                  <span className="badge badge-blue">Estudo sobreposto incluído</span>
                )}
                <span className="dump-token-estimate">
                  ~{dumpResult.summary.estimatedTokens.toLocaleString("pt-BR")} tokens
                </span>
              </div>

              <textarea
                readOnly
                className="dump-preview"
                value={dumpResult.markdown}
                aria-label="Preview do dump em Markdown"
              />
            </div>
            <div className="modal-footer">
              <button className="btn" onClick={() => setShowDumpModal(false)}>
                Fechar
              </button>
              <button className="btn btn-primary" onClick={handleCopyDump}>
                {dumpCopied ? (
                  <>
                    <Check size={14} /> Copiado!
                  </>
                ) : (
                  <>
                    <Copy size={14} /> Copiar Markdown
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
