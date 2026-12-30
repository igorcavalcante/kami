import { describe, expect, it } from "vitest";
import { useKamiStore } from "../../store/useKamiStore";
import type { ChartDrawing, DrawingToolType } from "../../types/kami";
import {
  CHART_RANGE_OPTIONS,
  DRAWING_THEME_COLORS,
  FIB_MULTICOLOR_VALUE,
  computeFibonacciPrices,
  computeFreeLineEndpointBadgeRects,
  computeFreeLinePctDiff,
  computeMinBarSpacing,
  computeVisibleLogicalRange,
  distanceToSegment,
  estimateFreeLineBadgeWidth,
  findDrawingAtPoint,
  formatCandleIntervalLabel,
  formatChartRangeLabel,
  formatDrawingToolLabel,
  formatFreeLinePrice,
  formatPct,
  getContrastTextColor,
  hexToRgba,
  hitTestDrawing,
  isIntervalRangeCompatible,
  resolveIntervalChange,
  resolveRangeChange,
  requiredPointsForTool,
  snapPriceToOhlc,
} from "./geometry";

const linearConverters = {
  // time t -> x = t * 10, price p -> y = 300 - p * 5
  toX: (t: number) => t * 10,
  toY: (p: number) => 300 - p * 5,
};

function makeDrawing(
  id: number,
  tool_type: DrawingToolType,
  points: Array<{ time: number; price: number }>,
  overrides: Partial<ChartDrawing> = {},
): ChartDrawing {
  return {
    id,
    asset_id: 1,
    interval: "1d",
    snapshot_id: null,
    tool_type,
    points,
    style: {
      color: "#2962ff",
      line_width: 2,
      line_style: "solid",
      fill_color: "rgba(41, 98, 255, 0.12)",
      show_labels: true,
      show_extensions: false,
    },
    label: tool_type === "HLINE" ? "S/R" : null,
    visible: true,
    locked: false,
    created_at: "2026-01-01 00:00:00",
    updated_at: "2026-01-01 00:00:00",
    ...overrides,
  };
}

describe("chart geometry helpers", () => {
  it("computes fibonacci retracement levels accurately", () => {
    const levels = computeFibonacciPrices(10, 20, false);
    const byLvl = Object.fromEntries(levels.map((l) => [l.level, l.price]));
    expect(byLvl[0]).toBe(20);
    expect(byLvl[0.5]).toBe(15);
    expect(byLvl[0.618]).toBe(13.82);
    expect(byLvl[1]).toBe(10);
  });

  it("includes extensions when enabled", () => {
    const levels = computeFibonacciPrices(10, 20, true);
    expect(levels.length).toBe(9);
    expect(levels[8].level).toBe(1.618);
  });

  it("snaps cursor price to nearest OHLC value", () => {
    const candle = {
      timestamp: 1,
      open: 30,
      high: 35,
      low: 28,
      close: 34,
      volume: 100,
      financial_volume: null,
      adj_close: null,
    };
    expect(snapPriceToOhlc(candle, 34.4)).toBe(34);
    expect(snapPriceToOhlc(candle, 28.2)).toBe(28);
  });

  it("returns expected point count per drawing tool", () => {
    expect(requiredPointsForTool("HLINE")).toBe(1);
    expect(requiredPointsForTool("TRENDLINE")).toBe(2);
    expect(requiredPointsForTool("CHANNEL")).toBe(3);
  });

  it("computes point-to-segment distance accurately", () => {
    expect(distanceToSegment(50, 15, 0, 10, 100, 10)).toBeCloseTo(5);
    expect(distanceToSegment(-10, 10, 0, 10, 100, 10)).toBeCloseTo(10);
    expect(distanceToSegment(20, 20, 20, 20, 20, 20)).toBe(0);
  });

  it("formats drawing tool labels in Portuguese", () => {
    expect(formatDrawingToolLabel("HLINE")).toBe("Suporte / Resistência");
    expect(formatDrawingToolLabel("FIB_RETRACE")).toBe("Retração de Fibonacci");
  });

  it("hit-tests HLINE, TRENDLINE, FREE_LINE, RAY, HZONE, CHANNEL and FIB_RETRACE", () => {
    const paneW = 800;

    // HLINE at price 40 -> y = 100
    const hline = makeDrawing(1, "HLINE", [{ time: 5, price: 40 }]);
    expect(hitTestDrawing(hline, { x: 420, y: 103 }, linearConverters, paneW)?.drawing.id).toBe(1);
    expect(hitTestDrawing(hline, { x: 420, y: 130 }, linearConverters, paneW)).toBeNull();

    // TRENDLINE from (10, 20)->(x=100,y=200) to (30, 40)->(x=300,y=100), midpoint (200, 150)
    const trend = makeDrawing(2, "TRENDLINE", [
      { time: 10, price: 20 },
      { time: 30, price: 40 },
    ]);
    expect(hitTestDrawing(trend, { x: 200, y: 152 }, linearConverters, paneW)?.drawing.id).toBe(2);
    // Past endpoint x=400 should not hit TRENDLINE
    expect(hitTestDrawing(trend, { x: 400, y: 50 }, linearConverters, paneW)).toBeNull();

    // RAY with same points extends right to paneW=800 -> at x=400, y=50
    const ray = makeDrawing(3, "RAY", [
      { time: 10, price: 20 },
      { time: 30, price: 40 },
    ]);
    expect(hitTestDrawing(ray, { x: 400, y: 52 }, linearConverters, paneW)?.drawing.id).toBe(3);

    // HZONE between price 20 (y=200) and price 30 (y=150)
    const hzone = makeDrawing(4, "HZONE", [
      { time: 5, price: 20 },
      { time: 15, price: 30 },
    ]);
    const zoneInterior = hitTestDrawing(hzone, { x: 350, y: 175 }, linearConverters, paneW);
    expect(zoneInterior?.drawing.id).toBe(4);
    expect(zoneInterior?.priority).toBe(0);

    // CHANNEL: base (x=100,y=200)->(x=300,y=200), parallel offset to price 30 (y=150)
    const channel = makeDrawing(5, "CHANNEL", [
      { time: 10, price: 20 },
      { time: 30, price: 20 },
      { time: 20, price: 30 },
    ]);
    // Midline at y=175
    expect(hitTestDrawing(channel, { x: 200, y: 175 }, linearConverters, paneW)?.priority).toBe(1);
    // Interior at y=188
    expect(hitTestDrawing(channel, { x: 200, y: 188 }, linearConverters, paneW)?.priority).toBe(0);

    // FIB_RETRACE between price 20 (y=200) and price 40 (y=100) -> 50% at price 30 (y=150)
    const fib = makeDrawing(6, "FIB_RETRACE", [
      { time: 10, price: 20 },
      { time: 40, price: 40 },
    ]);
    expect(hitTestDrawing(fib, { x: 250, y: 151 }, linearConverters, paneW)?.drawing.id).toBe(6);

    // FREE_LINE
    const free = makeDrawing(7, "FREE_LINE", [
      { time: 5, price: 10 },
      { time: 15, price: 10 },
    ]);
    expect(hitTestDrawing(free, { x: 100, y: 250 }, linearConverters, paneW)?.drawing.id).toBe(7);
  });

  it("ignores invisible drawings and prioritizes lines over zone fills", () => {
    const paneW = 800;
    const hzone = makeDrawing(10, "HZONE", [
      { time: 5, price: 10 },
      { time: 25, price: 50 },
    ]);
    const trendInsideZone = makeDrawing(11, "TRENDLINE", [
      { time: 10, price: 30 },
      { time: 30, price: 30 },
    ]);
    const hiddenLine = makeDrawing(
      12,
      "HLINE",
      [{ time: 10, price: 30 }],
      { visible: false },
    );

    // At (200, 150) -> price 30, trendline stroke (priority 1) beats HZONE fill (priority 0), hiddenLine ignored
    const hitOnLine = findDrawingAtPoint(
      [hzone, trendInsideZone, hiddenLine],
      { x: 200, y: 150 },
      linearConverters,
      paneW,
    );
    expect(hitOnLine?.drawing.id).toBe(11);

    // Away from trendline but still inside HZONE (price 20 -> y=200), HZONE wins
    const hitInZone = findDrawingAtPoint(
      [hzone, trendInsideZone, hiddenLine],
      { x: 200, y: 200 },
      linearConverters,
      paneW,
    );
    expect(hitInZone?.drawing.id).toBe(10);
  });

  it("converts theme hex colors to rgba and picks readable contrast text", () => {
    expect(DRAWING_THEME_COLORS.length).toBeGreaterThanOrEqual(8);
    expect(hexToRgba("#26a69a", 0.14)).toBe("rgba(38, 166, 154, 0.14)");
    expect(hexToRgba("#fff", 0.2)).toBe("rgba(255, 255, 255, 0.2)");
    expect(hexToRgba(FIB_MULTICOLOR_VALUE, 0.12)).toBe("rgba(41, 98, 255, 0.12)");

    expect(getContrastTextColor("#2962ff")).toBe("#ffffff");
    expect(getContrastTextColor("#ef5350")).toBe("#ffffff");
    expect(getContrastTextColor("#e5e9f0")).toBe("#0f131d");
    expect(getContrastTextColor("#f59e0b")).toBe("#0f131d");
  });

  it("formats FREE_LINE endpoint prices and computes chronological percentage differences", () => {
    expect(formatFreeLinePrice(34.5)).toBe("R$ 34,50");

    const upLeftToRight = computeFreeLinePctDiff(
      { time: 10, price: 20 },
      { time: 30, price: 25 },
    );
    expect(upLeftToRight).toBeCloseTo(25);
    expect(formatPct(upLeftToRight)).toBe("+25,00%");

    // Desenhada da direita para a esquerda: continua cronológica (t=10 -> t=30)
    expect(
      computeFreeLinePctDiff({ time: 30, price: 25 }, { time: 10, price: 20 }),
    ).toBeCloseTo(25);

    const down = computeFreeLinePctDiff(
      { time: 30, price: 30 },
      { time: 10, price: 40 },
    );
    expect(down).toBeCloseTo(-25);
    expect(formatPct(down)).toBe("-25,00%");

    // Mesmo candle respeita a ordem dos cliques
    expect(
      computeFreeLinePctDiff({ time: 10, price: 20 }, { time: 10, price: 22 }),
    ).toBeCloseTo(10);

    expect(
      computeFreeLinePctDiff({ time: 10, price: 0 }, { time: 20, price: 15 }),
    ).toBeNull();
  });

  it("positions FREE_LINE endpoint badges away from the line and hit-tests them", () => {
    const paneW = 800;
    const paneH = 400;
    const w0 = estimateFreeLineBadgeWidth(formatFreeLinePrice(40));
    const w1 = estimateFreeLineBadgeWidth(formatFreeLinePrice(20));

    // p0=(t10, R$40) -> (100, 100) mais alto; p1=(t30, R$20) -> (300, 200) mais baixo
    const { first, second } = computeFreeLineEndpointBadgeRects({
      x0: 100,
      y0: 100,
      w0,
      x1: 300,
      y1: 200,
      w1,
      paneWidth: paneW,
      paneHeight: paneH,
    });
    expect(first.y + first.height).toBeLessThan(100);
    expect(second).not.toBeNull();
    expect(second!.y).toBeGreaterThan(200);

    // Linha horizontal curta: legendas não se sobrepõem
    const short = computeFreeLineEndpointBadgeRects({
      x0: 200,
      y0: 150,
      w0,
      x1: 215,
      y1: 150,
      w1,
      paneWidth: paneW,
      paneHeight: paneH,
    });
    expect(
      short.first.y + short.first.height <= short.second!.y ||
        short.second!.y + short.second!.height <= short.first.y,
    ).toBe(true);

    // Flip no topo do painel
    const nearTop = computeFreeLineEndpointBadgeRects({
      x0: 100,
      y0: 6,
      w0,
      paneWidth: paneW,
      paneHeight: paneH,
    });
    expect(nearTop.first.y).toBeGreaterThan(6);

    const freeLine = makeDrawing(20, "FREE_LINE", [
      { time: 10, price: 40 },
      { time: 30, price: 20 },
    ]);
    const trendLine = makeDrawing(21, "TRENDLINE", [
      { time: 10, price: 40 },
      { time: 30, price: 20 },
    ]);
    const probe = { x: first.x + first.width / 2, y: first.y + first.height / 2 };
    expect(
      hitTestDrawing(freeLine, probe, linearConverters, paneW, 8, paneH)?.drawing.id,
    ).toBe(20);
    expect(hitTestDrawing(trendLine, probe, linearConverters, paneW, 8, paneH)).toBeNull();
  });

  it("adapts incompatible candle interval and chart range selections", () => {
    expect(formatCandleIntervalLabel("1wk")).toBe("1S");
    expect(formatCandleIntervalLabel("1h")).toBe("1H");

    // Período 1D sobre vela 1d -> adapta vela para 15m
    const toOneDay = resolveRangeChange("1D", "1d");
    expect(toOneDay.interval).toBe("15m");
    expect(toOneDay.range).toBe("1D");
    expect(toOneDay.notice).toBeTruthy();

    // Período 1D sobre vela 1h -> já é compatível, mantém 1h
    expect(resolveRangeChange("1D", "1h")).toEqual({
      interval: "1h",
      range: "1D",
      notice: null,
    });

    // Período 3M: aparece entre 1M e 1A, compatível com 1h/1d/1wk e adapta 15m->1h, 1mo->1d
    expect(CHART_RANGE_OPTIONS.map((o) => o.value)).toEqual([
      "1D",
      "1W",
      "1M",
      "3M",
      "1A",
      "3A",
      "MAX",
    ]);
    expect(isIntervalRangeCompatible("15m", "3M")).toBe(false);
    expect(isIntervalRangeCompatible("1h", "3M")).toBe(true);
    expect(isIntervalRangeCompatible("1d", "3M")).toBe(true);
    expect(isIntervalRangeCompatible("1wk", "3M")).toBe(true);
    expect(isIntervalRangeCompatible("1mo", "3M")).toBe(false);

    expect(resolveRangeChange("3M", "1d")).toEqual({
      interval: "1d",
      range: "3M",
      notice: null,
    });
    expect(resolveRangeChange("3M", "1h")).toEqual({
      interval: "1h",
      range: "3M",
      notice: null,
    });
    expect(resolveRangeChange("3M", "1wk")).toEqual({
      interval: "1wk",
      range: "3M",
      notice: null,
    });
    const m15To3M = resolveRangeChange("3M", "15m");
    expect(m15To3M.interval).toBe("1h");
    expect(m15To3M.range).toBe("3M");
    expect(m15To3M.notice).toBeTruthy();

    const moTo3M = resolveRangeChange("3M", "1mo");
    expect(moTo3M.interval).toBe("1d");
    expect(moTo3M.range).toBe("3M");
    expect(moTo3M.notice).toBeTruthy();

    expect(resolveIntervalChange("1h", "3M")).toEqual({
      interval: "1h",
      range: "3M",
      notice: null,
    });
    expect(resolveIntervalChange("1wk", "3M")).toEqual({
      interval: "1wk",
      range: "3M",
      notice: null,
    });
    expect(resolveIntervalChange("15m", "3M").range).toBe("1W");
    expect(resolveIntervalChange("1mo", "3M").range).toBe("MAX");

    // Período 3A/MAX sobre vela intradiária -> adapta vela para 1d
    expect(resolveRangeChange("3A", "1h").interval).toBe("1d");
    expect(resolveRangeChange("MAX", "15m").interval).toBe("1d");

    // Vela 15m estando em período 1A -> adapta período para 1W
    expect(resolveIntervalChange("15m", "1A").range).toBe("1W");
    // Vela 1h estando em período 3A -> adapta período para 1M
    expect(resolveIntervalChange("1h", "3A").range).toBe("1M");
    // Vela 1mo estando em período 1M -> adapta período para MAX
    expect(resolveIntervalChange("1mo", "1M").range).toBe("MAX");
  });

  it("computes visible logical range anchored to the latest trading session", () => {
    const day1Base = Date.UTC(2026, 4, 14, 13, 0, 0) / 1000; // 10:00 BRT
    const day2Base = Date.UTC(2026, 4, 15, 13, 0, 0) / 1000; // 10:00 BRT
    const intraday = [
      ...Array.from({ length: 7 }, (_, i) => ({ timestamp: day1Base + i * 3600 })),
      ...Array.from({ length: 7 }, (_, i) => ({ timestamp: day2Base + i * 3600 })),
    ];

    const r1d = computeVisibleLogicalRange(intraday, "1D");
    expect(r1d).not.toBeNull();
    // Day 2 starts at index 7 -> logical from = 6.5
    expect(r1d?.from).toBeCloseTo(6.5);

    const rMax = computeVisibleLogicalRange(intraday, "MAX");
    expect(rMax?.from).toBe(-0.5);

    // Série diária de 200 dias: janela de 3M recorta os últimos 92 dias corridos
    const dailyStart = Date.UTC(2026, 0, 1, 18, 0, 0) / 1000;
    const daily = Array.from({ length: 200 }, (_, i) => ({
      timestamp: dailyStart + i * 86_400,
    }));
    // lastTs = dailyStart + 199 * 86_400; cutoff = dailyStart + (199 - 92) * 86_400 -> startIdx = 107 -> from = 106.5
    const r3m = computeVisibleLogicalRange(daily, "3M");
    expect(r3m).not.toBeNull();
    expect(r3m?.from).toBeCloseTo(106.5);
  });

  it("formats chart range labels and scales minBarSpacing to fit long periods without clamping", () => {
    expect(formatChartRangeLabel("1W")).toBe("1S");
    expect(formatChartRangeLabel("1A")).toBe("1A");
    expect(formatChartRangeLabel("MAX")).toBe("Máx");

    // Casos degenerados ou séries curtas preservam o padrão 0.5px do lightweight-charts
    expect(computeMinBarSpacing(0, 900)).toBe(0.5);
    expect(computeMinBarSpacing(120, 900)).toBe(0.5);

    // Série intradiária de 1H em 1A (~1.900 candles em container de 900px) reduz abaixo de 0.5px
    const hourly1y = computeMinBarSpacing(1900, 900);
    expect(hourly1y).toBeLessThan(0.5);
    expect(hourly1y * 1900).toBeLessThanOrEqual(810);

    // Série diária Máx de 26 anos (~6.500 candles em container de 900px) cabe inteira na área útil
    const dailyMax = computeMinBarSpacing(6500, 900);
    expect(dailyMax).toBeLessThan(0.15);
    expect(dailyMax).toBeGreaterThanOrEqual(0.01);
    expect(dailyMax * 6500).toBeLessThanOrEqual(810);

    // Fallback seguro quando largura ainda é 0/NaN e piso mínimo 0.01
    expect(computeMinBarSpacing(6500, 0)).toBeLessThan(0.15);
    expect(computeMinBarSpacing(500_000, 600)).toBe(0.01);
  });

  it("increments zoomResetNonce on every period change, active period re-click, and explicit zoom reset", () => {
    useKamiStore.setState({
      candleInterval: "1d",
      chartRange: "1A",
      zoomResetNonce: 0,
    });

    // Troca de período compatível (1A -> 3M)
    useKamiStore.getState().setChartRange("3M");
    expect(useKamiStore.getState().chartRange).toBe("3M");
    expect(useKamiStore.getState().zoomResetNonce).toBe(1);

    // Reclicar no mesmo período ativo (3M -> 3M) ainda força reset de zoom
    useKamiStore.getState().setChartRange("3M");
    expect(useKamiStore.getState().zoomResetNonce).toBe(2);

    // Troca de período com adaptação automática de vela (3M/1d -> 1D/15m)
    useKamiStore.getState().setChartRange("1D");
    expect(useKamiStore.getState().candleInterval).toBe("15m");
    expect(useKamiStore.getState().chartRange).toBe("1D");
    expect(useKamiStore.getState().zoomResetNonce).toBe(3);

    // Botão explícito "Resetar Zoom"
    useKamiStore.getState().requestZoomReset();
    expect(useKamiStore.getState().zoomResetNonce).toBe(4);

    // Restauração direta de timeframe (ex.: sobreposição de estudo salvo)
    useKamiStore.getState().setTimeframeDirect("1d", "MAX");
    expect(useKamiStore.getState().candleInterval).toBe("1d");
    expect(useKamiStore.getState().chartRange).toBe("MAX");
    expect(useKamiStore.getState().zoomResetNonce).toBe(5);
  });
});
