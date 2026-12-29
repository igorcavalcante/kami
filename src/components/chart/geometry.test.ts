import { describe, expect, it } from "vitest";
import type { ChartDrawing, DrawingToolType } from "../../types/kami";
import {
  DRAWING_THEME_COLORS,
  FIB_MULTICOLOR_VALUE,
  computeFibonacciPrices,
  computeVisibleLogicalRange,
  distanceToSegment,
  findDrawingAtPoint,
  formatCandleIntervalLabel,
  formatDrawingToolLabel,
  getContrastTextColor,
  hexToRgba,
  hitTestDrawing,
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
  });
});
