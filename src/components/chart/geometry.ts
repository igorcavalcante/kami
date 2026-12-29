import type { Candle, ChartDrawing, DrawingToolType } from "../../types/kami";

export const FIB_LEVELS = [0, 0.236, 0.382, 0.5, 0.618, 0.786, 1] as const;
export const FIB_EXTENSIONS = [1.272, 1.618] as const;

export const FIB_MULTICOLOR_VALUE = "multi";

export const DRAWING_THEME_COLORS = [
  { value: "#2962ff", label: "Azul" },
  { value: "#42a5f5", label: "Azul Claro" },
  { value: "#26a69a", label: "Verde Alta" },
  { value: "#f59e0b", label: "Âmbar" },
  { value: "#ef5350", label: "Vermelho Baixa" },
  { value: "#ab47bc", label: "Roxo" },
  { value: "#9099ad", label: "Cinza" },
  { value: "#e5e9f0", label: "Branco" },
] as const;

function parseHexRgb(hex: string): { r: number; g: number; b: number } | null {
  const clean = hex.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return {
      r: parseInt(clean[0] + clean[0], 16),
      g: parseInt(clean[1] + clean[1], 16),
      b: parseInt(clean[2] + clean[2], 16),
    };
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return {
      r: parseInt(clean.slice(0, 2), 16),
      g: parseInt(clean.slice(2, 4), 16),
      b: parseInt(clean.slice(4, 6), 16),
    };
  }
  return null;
}

export function hexToRgba(hex: string, alpha = 0.14): string {
  const rgb = parseHexRgb(hex);
  const clampedAlpha = Math.max(0, Math.min(1, alpha));
  if (!rgb) {
    return `rgba(41, 98, 255, ${clampedAlpha})`;
  }
  return `rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, ${clampedAlpha})`;
}

export function getContrastTextColor(hex: string): "#0f131d" | "#ffffff" {
  const rgb = parseHexRgb(hex);
  if (!rgb) return "#ffffff";
  const luminance = (0.2126 * rgb.r + 0.7152 * rgb.g + 0.0722 * rgb.b) / 255;
  return luminance > 0.62 ? "#0f131d" : "#ffffff";
}

export const DRAWING_TOOL_LABELS: Record<DrawingToolType, string> = {
  HLINE: "Suporte / Resistência",
  HZONE: "Zona S/R",
  TRENDLINE: "Linha de Tendência",
  RAY: "Raio",
  CHANNEL: "Canal Paralelo",
  FIB_RETRACE: "Retração de Fibonacci",
  FREE_LINE: "Linha Livre",
};

export function formatDrawingToolLabel(tool: DrawingToolType): string {
  return DRAWING_TOOL_LABELS[tool] ?? tool;
}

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

export interface CoordinateConverters {
  toX: (time: number) => number | null;
  toY: (price: number) => number | null;
}

export type DrawingHitPriority = 0 | 1 | 2;

export interface DrawingHitResult {
  drawing: ChartDrawing;
  distance: number;
  priority: DrawingHitPriority;
}

export function distanceToSegment(
  px: number,
  py: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
): number {
  const dx = x1 - x0;
  const dy = y1 - y0;
  const lenSq = dx * dx + dy * dy;
  if (lenSq <= 1e-9) {
    return Math.hypot(px - x0, py - y0);
  }
  const t = Math.max(0, Math.min(1, ((px - x0) * dx + (py - y0) * dy) / lenSq));
  const projX = x0 + t * dx;
  const projY = y0 + t * dy;
  return Math.hypot(px - projX, py - projY);
}

export function hitTestDrawing(
  d: ChartDrawing,
  point: { x: number; y: number },
  converters: CoordinateConverters,
  paneWidth: number,
  tolerance = 8,
): DrawingHitResult | null {
  if (!d.visible || d.points.length === 0 || paneWidth <= 0) return null;

  const { x: px, y: py } = point;
  const halfStroke = Math.max(0, ((d.style.line_width || 2) - 1) / 2);
  const lineTol = tolerance + halfStroke;
  const anchorTol = tolerance + 3;
  const anchorDist = (ax: number, ay: number) => Math.hypot(px - ax, py - ay);

  const p0 = d.points[0];
  const p1 = d.points[1];
  const p2 = d.points[2];

  switch (d.tool_type) {
    case "HLINE": {
      const y = converters.toY(p0.price);
      if (y === null) return null;
      if (d.style.show_labels) {
        const txt = `${d.label ? `${d.label} ` : ""}R$ ${p0.price.toFixed(2)}`;
        const approxWidth = txt.length * 6.5 + 10;
        if (px >= 8 && px <= 8 + approxWidth && py >= y - 17 && py <= y) {
          return { drawing: d, distance: 0, priority: 1 };
        }
      }
      const dist = distanceToSegment(px, py, 0, y, paneWidth, y);
      return dist <= lineTol ? { drawing: d, distance: dist, priority: 1 } : null;
    }

    case "HZONE": {
      if (!p1) return null;
      const y0 = converters.toY(p0.price);
      const y1 = converters.toY(p1.price);
      if (y0 === null || y1 === null) return null;
      const top = Math.min(y0, y1);
      const h = Math.max(2, Math.abs(y1 - y0));
      const bottom = top + h;
      const topDist = distanceToSegment(px, py, 0, top, paneWidth, top);
      const botDist = distanceToSegment(px, py, 0, bottom, paneWidth, bottom);
      const borderDist = Math.min(topDist, botDist);
      if (borderDist <= lineTol) {
        return { drawing: d, distance: borderDist, priority: 1 };
      }
      if (px >= 0 && px <= paneWidth && py >= top && py <= bottom) {
        return { drawing: d, distance: borderDist, priority: 0 };
      }
      return null;
    }

    case "TRENDLINE":
    case "FREE_LINE": {
      if (!p1) return null;
      const x0 = converters.toX(p0.time);
      const y0 = converters.toY(p0.price);
      const x1 = converters.toX(p1.time);
      const y1 = converters.toY(p1.price);
      if (x0 === null || y0 === null || x1 === null || y1 === null) return null;
      const aDist = Math.min(anchorDist(x0, y0), anchorDist(x1, y1));
      if (aDist <= anchorTol) {
        return { drawing: d, distance: aDist, priority: 2 };
      }
      const segDist = distanceToSegment(px, py, x0, y0, x1, y1);
      return segDist <= lineTol ? { drawing: d, distance: segDist, priority: 1 } : null;
    }

    case "RAY": {
      if (!p1) return null;
      const x0 = converters.toX(p0.time);
      const y0 = converters.toY(p0.price);
      const x1 = converters.toX(p1.time);
      const y1 = converters.toY(p1.price);
      if (x0 === null || y0 === null || x1 === null || y1 === null) return null;
      const aDist = Math.min(anchorDist(x0, y0), anchorDist(x1, y1));
      if (aDist <= anchorTol) {
        return { drawing: d, distance: aDist, priority: 2 };
      }
      const dx = x1 - x0;
      const dy = y1 - y0;
      const scale = Math.abs(dx) > 0.1 ? (paneWidth - x0) / dx : 0;
      const ex = Math.abs(dx) > 0.1 ? paneWidth : x1;
      const ey = Math.abs(dx) > 0.1 ? y0 + dy * scale : y1;
      const segDist = distanceToSegment(px, py, x0, y0, ex, ey);
      return segDist <= lineTol ? { drawing: d, distance: segDist, priority: 1 } : null;
    }

    case "CHANNEL": {
      if (!p1 || !p2) return null;
      const x0 = converters.toX(p0.time);
      const y0 = converters.toY(p0.price);
      const x1 = converters.toX(p1.time);
      const y1 = converters.toY(p1.price);
      const y2 = converters.toY(p2.price);
      if (x0 === null || y0 === null || x1 === null || y1 === null || y2 === null) {
        return null;
      }
      const x2 = converters.toX(p2.time) ?? x1;
      const tFrac = Math.abs(x1 - x0) > 1 ? (x2 - x0) / (x1 - x0) : 0;
      const baseAtX2 = y0 + (y1 - y0) * tFrac;
      const dyOff = y2 - baseAtX2;

      const aDist = Math.min(anchorDist(x0, y0), anchorDist(x1, y1), anchorDist(x2, y2));
      if (aDist <= anchorTol) {
        return { drawing: d, distance: aDist, priority: 2 };
      }

      const baseDist = distanceToSegment(px, py, x0, y0, x1, y1);
      const parDist = distanceToSegment(px, py, x0, y0 + dyOff, x1, y1 + dyOff);
      const midDist = distanceToSegment(px, py, x0, y0 + dyOff / 2, x1, y1 + dyOff / 2);
      const lineDist = Math.min(baseDist, parDist, midDist);
      if (lineDist <= lineTol) {
        return { drawing: d, distance: lineDist, priority: 1 };
      }

      const minX = Math.min(x0, x1);
      const maxX = Math.max(x0, x1);
      if (Math.abs(x1 - x0) > 1 && px >= minX && px <= maxX) {
        const u = (px - x0) / (x1 - x0);
        const yBaseAtPx = y0 + (y1 - y0) * u;
        const yParAtPx = yBaseAtPx + dyOff;
        const lowY = Math.min(yBaseAtPx, yParAtPx);
        const highY = Math.max(yBaseAtPx, yParAtPx);
        if (py >= lowY && py <= highY) {
          return { drawing: d, distance: Math.min(baseDist, parDist), priority: 0 };
        }
      }
      return null;
    }

    case "FIB_RETRACE": {
      if (!p1) return null;
      const x0 = converters.toX(p0.time) ?? 0;
      const x1 = converters.toX(p1.time) ?? paneWidth;
      const left = Math.min(x0, x1);
      const right = Math.min(Math.max(Math.max(x0, x1), left + 120), paneWidth);
      if (right < left) return null;
      const levels = computeFibonacciPrices(
        p0.price,
        p1.price,
        Boolean(d.style.show_extensions),
      );
      let bestDist = Infinity;
      for (const lvl of levels) {
        const y = converters.toY(lvl.price);
        if (y === null) continue;
        const dist = distanceToSegment(px, py, left, y, right, y);
        if (dist < bestDist) bestDist = dist;
        const labelText = `${lvl.label} (R$ ${lvl.price.toFixed(2)})`;
        const labelRight = Math.min(right, left + 4 + labelText.length * 6.2);
        if (px >= left && px <= labelRight && py >= y - 14 && py <= y) {
          bestDist = 0;
          break;
        }
      }
      return bestDist <= lineTol
        ? { drawing: d, distance: bestDist, priority: 1 }
        : null;
    }
  }
}

export function findDrawingAtPoint(
  drawings: readonly ChartDrawing[],
  point: { x: number; y: number },
  converters: CoordinateConverters,
  paneWidth: number,
  tolerance = 8,
): DrawingHitResult | null {
  let best: DrawingHitResult | null = null;
  for (const d of drawings) {
    const hit = hitTestDrawing(d, point, converters, paneWidth, tolerance);
    if (!hit) continue;
    if (
      best === null ||
      hit.priority > best.priority ||
      (hit.priority === best.priority && hit.distance <= best.distance)
    ) {
      best = hit;
    }
  }
  return best;
}
