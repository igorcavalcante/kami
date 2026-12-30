import type {
  AnchorPoint,
  Candle,
  CandleInterval,
  ChartDrawing,
  ChartRange,
  DrawingToolType,
} from "../../types/kami";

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

export const CANDLE_INTERVAL_OPTIONS: ReadonlyArray<{
  value: CandleInterval;
  label: string;
  title: string;
}> = [
  { value: "15m", label: "15m", title: "Candles de 15 minutos (até 60 dias)" },
  { value: "1h", label: "1H", title: "Candles de 1 hora (até 2 anos)" },
  { value: "1d", label: "1D", title: "Candles diários (1 dia)" },
  { value: "1wk", label: "1S", title: "Candles semanais (1 semana)" },
  { value: "1mo", label: "1M", title: "Candles mensais (1 mês)" },
];

export const CHART_RANGE_OPTIONS: ReadonlyArray<{
  value: ChartRange;
  label: string;
  title: string;
}> = [
  { value: "1D", label: "1D", title: "Período analisado: 1 dia (último pregão)" },
  { value: "1W", label: "1S", title: "Período analisado: 1 semana" },
  { value: "1M", label: "1M", title: "Período analisado: 1 mês" },
  { value: "3M", label: "3M", title: "Período analisado: 3 meses" },
  { value: "1A", label: "1A", title: "Período analisado: 1 ano" },
  { value: "3A", label: "3A", title: "Período analisado: 3 anos" },
  { value: "MAX", label: "Máx", title: "Período analisado: histórico máximo" },
];

export function formatCandleIntervalLabel(interval: CandleInterval): string {
  const found = CANDLE_INTERVAL_OPTIONS.find((o) => o.value === interval);
  return found ? found.label : interval;
}

export function formatChartRangeLabel(range: ChartRange): string {
  const found = CHART_RANGE_OPTIONS.find((o) => o.value === range);
  return found ? found.label : range;
}

export function isIntradayInterval(interval: CandleInterval): boolean {
  return interval === "15m" || interval === "1h";
}

export function isIntervalRangeCompatible(
  interval: CandleInterval,
  range: ChartRange,
): boolean {
  switch (range) {
    case "1D":
      return interval === "15m" || interval === "1h";
    case "1W":
      return interval === "15m" || interval === "1h" || interval === "1d";
    case "1M":
      return (
        interval === "15m" ||
        interval === "1h" ||
        interval === "1d" ||
        interval === "1wk"
      );
    case "3M":
      return interval === "1h" || interval === "1d" || interval === "1wk";
    case "1A":
      return (
        interval === "1h" ||
        interval === "1d" ||
        interval === "1wk" ||
        interval === "1mo"
      );
    case "3A":
    case "MAX":
      return interval === "1d" || interval === "1wk" || interval === "1mo";
  }
}

export function resolveRangeChange(
  nextRange: ChartRange,
  currentInterval: CandleInterval,
): { interval: CandleInterval; range: ChartRange; notice: string | null } {
  if (isIntervalRangeCompatible(currentInterval, nextRange)) {
    return { interval: currentInterval, range: nextRange, notice: null };
  }
  switch (nextRange) {
    case "1D":
      return {
        interval: "15m",
        range: nextRange,
        notice: "Vela ajustada para 15m para visualizar o período de 1 Dia.",
      };
    case "1W":
      return {
        interval: "1h",
        range: nextRange,
        notice: "Vela ajustada para 1H para visualizar o período de 1 Semana.",
      };
    case "1M":
      return {
        interval: "1d",
        range: nextRange,
        notice: "Vela ajustada para 1D para visualizar o período de 1 Mês.",
      };
    case "3M":
      return currentInterval === "15m"
        ? {
            interval: "1h",
            range: nextRange,
            notice:
              "Vela ajustada para 1H (limite de 60 dias do Yahoo para 15m).",
          }
        : {
            interval: "1d",
            range: nextRange,
            notice:
              "Vela ajustada para 1D para visualizar o período de 3 Meses.",
          };
    case "1A":
      return {
        interval: "1h",
        range: nextRange,
        notice: "Vela ajustada para 1H (limite de 60 dias do Yahoo para 15m).",
      };
    case "3A":
    case "MAX":
      return {
        interval: "1d",
        range: nextRange,
        notice:
          "Vela ajustada para 1D (limite histórico intradiário do Yahoo Finance).",
      };
  }
}

export function resolveIntervalChange(
  nextInterval: CandleInterval,
  currentRange: ChartRange,
): { interval: CandleInterval; range: ChartRange; notice: string | null } {
  if (isIntervalRangeCompatible(nextInterval, currentRange)) {
    return { interval: nextInterval, range: currentRange, notice: null };
  }
  switch (nextInterval) {
    case "15m":
      return {
        interval: nextInterval,
        range: "1W",
        notice: "Período ajustado para 1S (limite de 60 dias para velas de 15m).",
      };
    case "1h":
      return {
        interval: nextInterval,
        range: "1M",
        notice: "Período ajustado para 1M (limite de 2 anos para velas de 1H).",
      };
    case "1d":
      return {
        interval: nextInterval,
        range: "1A",
        notice: "Período ajustado para 1A para velas diárias.",
      };
    case "1wk":
      return {
        interval: nextInterval,
        range: "1A",
        notice: "Período ajustado para 1A para velas semanais.",
      };
    case "1mo":
      return {
        interval: nextInterval,
        range: "MAX",
        notice: "Período ajustado para Máx para velas mensais.",
      };
  }
}

export function computeVisibleLogicalRange(
  candles: readonly Pick<Candle, "timestamp">[],
  range: ChartRange,
): { from: number; to: number } | null {
  const n = candles.length;
  if (n === 0) return null;

  const defaultRightPad = Math.min(6, Math.max(2, Math.round(n * 0.03)));
  if (range === "MAX") {
    return { from: -0.5, to: n - 1 + defaultRightPad };
  }

  const lastTs = candles[n - 1].timestamp;
  const B3_OFFSET_SEC = 3 * 3600; // America/Sao_Paulo (UTC-3)
  const DAY_SEC = 86_400;

  if (range === "1D") {
    const targetDay = Math.floor((lastTs - B3_OFFSET_SEC) / DAY_SEC);
    let startIdx = n - 1;
    while (
      startIdx > 0 &&
      Math.floor((candles[startIdx - 1].timestamp - B3_OFFSET_SEC) / DAY_SEC) ===
        targetDay
    ) {
      startIdx -= 1;
    }
    if (n - startIdx < 4) {
      startIdx = Math.min(startIdx, Math.max(0, n - 8));
    }
    return { from: Math.max(-0.5, startIdx - 0.5), to: n - 1 + 3 };
  }

  const windowSeconds =
    range === "1W"
      ? 7 * DAY_SEC
      : range === "1M"
        ? 31 * DAY_SEC
        : range === "3M"
          ? 92 * DAY_SEC
          : range === "1A"
            ? 366 * DAY_SEC
            : 3 * 365 * DAY_SEC + DAY_SEC;

  const cutoff = lastTs - windowSeconds;
  let startIdx = candles.findIndex((c) => c.timestamp >= cutoff);
  if (startIdx < 0) startIdx = 0;
  if (startIdx === n - 1 && n > 1) {
    startIdx = Math.max(0, n - 2);
  }
  const visibleBars = n - startIdx;
  const rightPad = Math.min(6, Math.max(2, Math.round(visibleBars * 0.04)));
  return { from: Math.max(-0.5, startIdx - 0.5), to: n - 1 + rightPad };
}

/**
 * Calcula o `minBarSpacing` do eixo de tempo para permitir enquadrar 100% da série
 * em períodos longos (ex.: Máx com 6.500+ velas diárias ou 1A em velas de 1H),
 * mantendo o limite padrão (0.5px) em séries curtas.
 */
export function computeMinBarSpacing(
  candleCount: number,
  containerWidth: number,
): number {
  if (candleCount <= 0) return 0.5;
  const safeWidth =
    Number.isFinite(containerWidth) && containerWidth > 0 ? containerWidth : 800;
  const effectiveWidth = Math.max(160, safeWidth - 90);
  const fitAllSpacing = (effectiveWidth / (candleCount + 16)) * 0.85;
  return Math.max(0.01, Math.min(0.5, fitAllSpacing));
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

export interface BadgeRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export const FREE_LINE_BADGE_HEIGHT = 16;
export const FREE_LINE_BADGE_OFFSET_Y = 8;

export function formatFreeLinePrice(price: number): string {
  return formatBrl(price).replace(/\u00a0/g, " ");
}

export function estimateFreeLineBadgeWidth(text: string): number {
  return Math.ceil(text.length * 6.2 + 12);
}

/** Variação percentual em ordem cronológica (ponto mais antigo -> mais recente). */
export function computeFreeLinePctDiff(
  p0: AnchorPoint,
  p1: AnchorPoint,
): number | null {
  if (!Number.isFinite(p0.price) || !Number.isFinite(p1.price)) return null;
  const [start, end] = p0.time <= p1.time ? [p0, p1] : [p1, p0];
  if (Math.abs(start.price) <= 1e-9) return null;
  return ((end.price - start.price) / start.price) * 100;
}

export function computeFreeLineEndpointBadgeRects(params: {
  x0: number;
  y0: number;
  w0: number;
  x1?: number | null;
  y1?: number | null;
  w1?: number;
  paneWidth: number;
  paneHeight?: number;
  badgeHeight?: number;
  offsetY?: number;
}): { first: BadgeRect; second: BadgeRect | null } {
  const height = params.badgeHeight ?? FREE_LINE_BADGE_HEIGHT;
  const offset = params.offsetY ?? FREE_LINE_BADGE_OFFSET_Y;
  const paneW = params.paneWidth;
  const paneH = params.paneHeight ?? Infinity;

  const clampX = (centerX: number, width: number): number => {
    if (paneW <= 0) return centerX - width / 2;
    const maxX = Math.max(4, paneW - width - 4);
    return Math.max(4, Math.min(centerX - width / 2, maxX));
  };

  const placeY = (anchorY: number, preferAbove: boolean): number => {
    const aboveY = anchorY - offset - height;
    const belowY = anchorY + offset;
    if (preferAbove) {
      if (aboveY < 4 && belowY + height <= paneH - 4) return belowY;
      return Math.max(4, aboveY);
    }
    if (belowY + height > paneH - 4 && aboveY >= 4) return aboveY;
    return Number.isFinite(paneH)
      ? Math.min(belowY, Math.max(4, paneH - height - 4))
      : belowY;
  };

  if (params.x1 == null || params.y1 == null) {
    return {
      first: {
        x: clampX(params.x0, params.w0),
        y: placeY(params.y0, true),
        width: params.w0,
        height,
      },
      second: null,
    };
  }

  const w1 = params.w1 ?? params.w0;
  let preferAbove0: boolean;
  let preferAbove1: boolean;
  if (params.y0 < params.y1 - 0.5) {
    preferAbove0 = true;
    preferAbove1 = false;
  } else if (params.y0 > params.y1 + 0.5) {
    preferAbove0 = false;
    preferAbove1 = true;
  } else {
    const minHorizGap = (params.w0 + w1) / 2 + 12;
    preferAbove0 = true;
    preferAbove1 = Math.abs(params.x1 - params.x0) >= minHorizGap;
  }

  const first: BadgeRect = {
    x: clampX(params.x0, params.w0),
    y: placeY(params.y0, preferAbove0),
    width: params.w0,
    height,
  };
  const second: BadgeRect = {
    x: clampX(params.x1, w1),
    y: placeY(params.y1, preferAbove1),
    width: w1,
    height,
  };

  const horizOverlap =
    first.x < second.x + second.width + 4 && first.x + first.width + 4 > second.x;
  const vertOverlap =
    first.y < second.y + second.height + 2 && first.y + first.height + 2 > second.y;
  if (horizOverlap && vertOverlap) {
    if (first.y + first.height + 4 + second.height <= paneH - 4) {
      second.y = first.y + first.height + 4;
    } else if (first.y - second.height - 4 >= 4) {
      second.y = first.y - second.height - 4;
    }
  }

  return { first, second };
}

export function computeFreeLineMidpointBadgeRect(params: {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
  width: number;
  paneWidth: number;
  paneHeight?: number;
  height?: number;
}): BadgeRect {
  const height = params.height ?? 19;
  const paneW = params.paneWidth;
  const paneH = params.paneHeight ?? Infinity;
  const rawX = (params.x0 + params.x1) / 2 - params.width / 2;
  const rawY = (params.y0 + params.y1) / 2 - height / 2;
  const x =
    paneW > 0
      ? Math.max(4, Math.min(rawX, Math.max(4, paneW - params.width - 4)))
      : rawX;
  const y = Number.isFinite(paneH)
    ? Math.max(4, Math.min(rawY, Math.max(4, paneH - height - 4)))
    : Math.max(4, rawY);
  return { x, y, width: params.width, height };
}

export function isPointInRect(px: number, py: number, rect: BadgeRect): boolean {
  return (
    px >= rect.x &&
    px <= rect.x + rect.width &&
    py >= rect.y &&
    py <= rect.y + rect.height
  );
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
  paneHeight = Infinity,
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
      if (d.tool_type === "FREE_LINE" && d.style.show_labels !== false) {
        const { first, second } = computeFreeLineEndpointBadgeRects({
          x0,
          y0,
          w0: estimateFreeLineBadgeWidth(formatFreeLinePrice(p0.price)),
          x1,
          y1,
          w1: estimateFreeLineBadgeWidth(formatFreeLinePrice(p1.price)),
          paneWidth,
          paneHeight,
        });
        if (
          isPointInRect(px, py, first) ||
          (second !== null && isPointInRect(px, py, second))
        ) {
          return { drawing: d, distance: 0, priority: 1 };
        }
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
  paneHeight = Infinity,
): DrawingHitResult | null {
  let best: DrawingHitResult | null = null;
  for (const d of drawings) {
    const hit = hitTestDrawing(d, point, converters, paneWidth, tolerance, paneHeight);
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
