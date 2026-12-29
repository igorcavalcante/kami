import type { Candle, DrawingToolType } from "../../types/kami";

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
export const FIB_EXTENSIONS = [1.272, 1.618] as const;

export function requiredPointsForTool(tool: DrawingToolType): number {
  switch (tool) {
    case "HLINE":
      return 1;
    case "HZONE":
    case "TRENDLINE":
    case "RAY":
    case "FIB_RETRACE":
    case "FREE_LINE":
      return 2;
    case "CHANNEL":
      return 3;
  }
}

export function computeFibonacciPrices(
  startPrice: number,
  endPrice: number,
  includeExtensions = false,
): Array<{ level: number; label: string; price: number }> {
  const diff = endPrice - startPrice;
  const levels: number[] = [...FIB_LEVELS, ...(includeExtensions ? FIB_EXTENSIONS : [])];
  return levels.map((lvl) => ({
    level: lvl,
    label: `${(lvl * 100).toFixed(1).replace(/\.0$/, "")}%`,
    price: Number((endPrice - diff * lvl).toFixed(4)),
  }));
}

export function snapPriceToOhlc(candle: Candle | undefined, rawPrice: number): number {
  if (!candle) return rawPrice;
  const candidates = [candle.open, candle.high, candle.low, candle.close];
  let best = rawPrice;
  let bestDist = Infinity;
  for (const c of candidates) {
    const d = Math.abs(c - rawPrice);
    if (d < bestDist) {
      bestDist = d;
      best = c;
    }
  }
  return best;
}

export function formatBrl(val: string | number | null | undefined): string {
  if (val == null || val === "") return "—";
  const num = typeof val === "string" ? Number(val) : val;
  if (!Number.isFinite(num)) return "—";
  return num.toLocaleString("pt-BR", {
    style: "currency",
    currency: "BRL",
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

export function formatNumber(val: string | number | null | undefined, digits = 2): string {
  if (val == null || val === "") return "—";
  const num = typeof val === "string" ? Number(val) : val;
  if (!Number.isFinite(num)) return "—";
  return num.toLocaleString("pt-BR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });
}

export function formatPct(val: number | null | undefined): string {
  if (val == null || !Number.isFinite(val)) return "—";
  const sign = val > 0 ? "+" : "";
  return `${sign}${val.toFixed(2).replace(".", ",")}%`;
}

export function formatCompactVolume(val: number): string {
  if (Math.abs(val) >= 1e9) return `${(val / 1e9).toFixed(2)}B`;
  if (Math.abs(val) >= 1e6) return `${(val / 1e6).toFixed(2)}M`;
  if (Math.abs(val) >= 1e3) return `${(val / 1e3).toFixed(1)}K`;
  return val.toFixed(0);
}
