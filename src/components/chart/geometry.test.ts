import { describe, expect, it } from "vitest";
import {
  computeFibonacciPrices,
  requiredPointsForTool,
  snapPriceToOhlc,
} from "./geometry";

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
});
