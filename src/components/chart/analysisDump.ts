import type {
  AnchorPoint,
  AssetType,
  BollingerPoint,
  Candle,
  CandleInterval,
  CandlePatternHit,
  ChartDrawing,
  ChartPayload,
  ChartRange,
  CorporateEvent,
  CorporateEventType,
  IndicatorParams,
  IndicatorPoint,
  IndicatorVisibility,
  MacdPoint,
  PatternBias,
  SnapshotDetail,
  SnapshotDirection,
  VolumeProfileResult,
} from "../../types/kami";
import {
  CHART_RANGE_OPTIONS,
  computeFibonacciPrices,
  computeFreeLinePctDiff,
  computeVisibleLogicalRange,
  formatBrl,
  formatCandleIntervalLabel,
  formatCompactVolume,
  formatDrawingToolLabel,
  formatNumber,
  formatPct,
  isIntradayInterval,
} from "./geometry";

export interface VisibleTimeWindow {
  from: number;
  to: number;
}

export interface AnalysisDumpInput {
  payload: ChartPayload;
  assetType?: AssetType | null;
  sector?: string | null;
  chartRange: ChartRange;
  visibleTimeWindow?: VisibleTimeWindow | null;
  indicatorParams: IndicatorParams;
  indicatorVis: IndicatorVisibility;
  volumeProfile?: VolumeProfileResult | null;
  drawings: readonly ChartDrawing[];
  overlaySnapshot?: SnapshotDetail | null;
  userPrompt?: string;
  recentCandlesLimit?: number;
}

export interface AnalysisDumpSummary {
  visibleCandlesCount: number;
  exportedCandlesCount: number;
  activeIndicatorsCount: number;
  visibleDrawingsCount: number;
  estimatedTokens: number;
}

const B3_INTRADAY_PARTS_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "America/Sao_Paulo",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
  hour: "2-digit",
  minute: "2-digit",
  hourCycle: "h23",
});

const UTC_DATE_PARTS_FMT = new Intl.DateTimeFormat("en-CA", {
  timeZone: "UTC",
  year: "numeric",
  month: "2-digit",
  day: "2-digit",
});

export function formatDumpTimestamp(
  timestampSec: number,
  interval: CandleInterval,
): string {
  const dt = new Date(timestampSec * 1000);
  if (!Number.isFinite(dt.getTime())) return String(timestampSec);

  if (isIntradayInterval(interval)) {
    const parts = B3_INTRADAY_PARTS_FMT.formatToParts(dt);
    const map: Record<string, string> = {};
    for (const p of parts) {
      map[p.type] = p.value;
    }
    return `${map.year}-${map.month}-${map.day} ${map.hour}:${map.minute}`;
  }

  const parts = UTC_DATE_PARTS_FMT.formatToParts(dt);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

function formatUtcIsoDate(timestampSec: number): string {
  const dt = new Date(timestampSec * 1000);
  if (!Number.isFinite(dt.getTime())) return "";
  const parts = UTC_DATE_PARTS_FMT.formatToParts(dt);
  const map: Record<string, string> = {};
  for (const p of parts) {
    map[p.type] = p.value;
  }
  return `${map.year}-${map.month}-${map.day}`;
}

export function estimateTokenCount(text: string): number {
  if (!text) return 0;
  return Math.max(1, Math.ceil(text.length / 4));
}

export function resolveVisibleCandles(
  candles: readonly Candle[],
  chartRange: ChartRange,
  visibleTimeWindow?: VisibleTimeWindow | null,
): Candle[] {
  if (candles.length === 0) return [];

  if (
    visibleTimeWindow &&
    Number.isFinite(visibleTimeWindow.from) &&
    Number.isFinite(visibleTimeWindow.to)
  ) {
    const minTs = Math.min(visibleTimeWindow.from, visibleTimeWindow.to);
    const maxTs = Math.max(visibleTimeWindow.from, visibleTimeWindow.to);
    const sliced = candles.filter(
      (c) => c.timestamp >= minTs && c.timestamp <= maxTs,
    );
    if (sliced.length > 0) {
      return sliced;
    }
  }

  const logical = computeVisibleLogicalRange(candles, chartRange);
  if (!logical) return [...candles];

  const startIdx = Math.max(0, Math.ceil(logical.from));
  const endIdx = Math.min(candles.length - 1, Math.floor(logical.to));
  if (endIdx < startIdx) return [...candles];

  const sliced = candles.slice(startIdx, endIdx + 1);
  return sliced.length > 0 ? sliced : [...candles];
}

/**
 * Converte um timestamp Unix na coordenada lógica de barras (0..N-1),
 * espelhando o eixo X por índice de candle usado pelo TradingView Lightweight Charts.
 */
export function resolveBarCoordinate(
  candles: readonly Pick<Candle, "timestamp">[],
  timestampSec: number,
): number {
  const n = candles.length;
  if (n === 0) return 0;
  if (n === 1) return 0;

  const firstTs = candles[0].timestamp;
  const lastTs = candles[n - 1].timestamp;
  const avgStep = Math.max(1, (lastTs - firstTs) / (n - 1));

  if (timestampSec <= firstTs) {
    return (timestampSec - firstTs) / avgStep;
  }
  if (timestampSec >= lastTs) {
    return n - 1 + (timestampSec - lastTs) / avgStep;
  }

  let lo = 0;
  let hi = n - 1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const midTs = candles[mid].timestamp;
    if (midTs === timestampSec) return mid;
    if (midTs < timestampSec) {
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }

  const leftIdx = Math.max(0, hi);
  const rightIdx = Math.min(n - 1, leftIdx + 1);
  const t0 = candles[leftIdx].timestamp;
  const t1 = candles[rightIdx].timestamp;
  if (t1 <= t0) return leftIdx;
  return leftIdx + (timestampSec - t0) / (t1 - t0);
}

export function projectLinePriceAtBar(
  candles: readonly Pick<Candle, "timestamp">[],
  p0: AnchorPoint,
  p1: AnchorPoint,
  targetBarIndex: number,
): {
  price: number;
  x0: number;
  x1: number;
  withinSegment: boolean;
} | null {
  const x0 = resolveBarCoordinate(candles, p0.time);
  const x1 = resolveBarCoordinate(candles, p1.time);
  const dx = x1 - x0;
  if (Math.abs(dx) <= 1e-6) {
    return null;
  }
  const t = (targetBarIndex - x0) / dx;
  const price = p0.price + (p1.price - p0.price) * t;
  const minX = Math.min(x0, x1);
  const maxX = Math.max(x0, x1);
  const withinSegment =
    targetBarIndex >= minX - 1e-6 && targetBarIndex <= maxX + 1e-6;
  return { price, x0, x1, withinSegment };
}

function pctDiffFromRef(targetPrice: number, refPrice: number): number | null {
  if (!Number.isFinite(targetPrice) || !Number.isFinite(refPrice) || Math.abs(refPrice) <= 1e-9) {
    return null;
  }
  return ((targetPrice - refPrice) / refPrice) * 100;
}

function formatDistanceVsRef(levelPrice: number, refPrice: number): string {
  const diff = pctDiffFromRef(levelPrice, refPrice);
  if (diff === null) return "";
  if (Math.abs(diff) < 0.05) return "praticamente sobre o preço atual";
  return diff > 0
    ? `${formatPct(diff)} acima do preço atual`
    : `${formatPct(diff)} abaixo do preço atual`;
}

function findLatestAtOrBefore<T extends { time: number }>(
  points: readonly T[],
  maxTime: number,
): { point: T; index: number } | null {
  for (let i = points.length - 1; i >= 0; i -= 1) {
    if (points[i].time <= maxTime) {
      return { point: points[i], index: i };
    }
  }
  return null;
}

function describeSlope(
  points: readonly IndicatorPoint[],
  currentIndex: number,
  lookback = 5,
): string {
  const prevIdx = Math.max(0, currentIndex - lookback);
  if (prevIdx === currentIndex) return "sem histórico suficiente p/ inclinação";
  const prev = points[prevIdx].value;
  const curr = points[currentIndex].value;
  if (Math.abs(prev) <= 1e-9) return "estável";
  const pct = ((curr - prev) / prev) * 100;
  if (pct > 0.15) return `ascendente (${formatPct(pct)} em ${currentIndex - prevIdx} barras)`;
  if (pct < -0.15) return `descendente (${formatPct(pct)} em ${currentIndex - prevIdx} barras)`;
  return `lateral (${formatPct(pct)} em ${currentIndex - prevIdx} barras)`;
}

function formatPatternBiasLabel(bias: PatternBias): string {
  switch (bias) {
    case "BULLISH":
      return "Alta";
    case "BEARISH":
      return "Baixa";
    case "NEUTRAL":
      return "Neutro";
  }
}

function formatDirectionLabel(dir: SnapshotDirection): string {
  switch (dir) {
    case "BULLISH":
      return "Alta (Bullish)";
    case "BEARISH":
      return "Baixa (Bearish)";
    case "NEUTRAL":
      return "Neutro";
  }
}

function formatEventTypeLabel(eventType: CorporateEventType): string {
  switch (eventType) {
    case "DIVIDEND":
      return "Dividendo";
    case "JCP":
      return "JCP";
    case "FII_INCOME":
      return "Rendimento FII";
    case "BONUS":
      return "Bonificação";
    case "SPLIT":
      return "Desdobramento (Split)";
    case "REVERSE_SPLIT":
      return "Grupamento (Inplit)";
  }
}

function candleVolumeValue(c: Candle, useFinancialVolume: boolean): number {
  if (!useFinancialVolume) return c.volume;
  return c.financial_volume ?? ((c.high + c.low + c.close) / 3) * c.volume;
}

function formatVolumeForDump(val: number, useFinancialVolume: boolean): string {
  return useFinancialVolume
    ? `R$ ${formatCompactVolume(val)}`
    : formatCompactVolume(val);
}

export function describeDrawingForDump(
  drawing: ChartDrawing,
  candles: readonly Candle[],
  refCandle: Candle,
  refBarIndex: number,
  interval: CandleInterval,
): string {
  const toolLabel = formatDrawingToolLabel(drawing.tool_type);
  const customNote = drawing.label?.trim() ? ` — Anotação: "${drawing.label.trim()}"` : "";
  const p0 = drawing.points[0];
  const p1 = drawing.points[1];
  const p2 = drawing.points[2];
  const refPrice = refCandle.close;

  if (!p0) {
    return `- **${toolLabel}**${customNote}`;
  }

  switch (drawing.tool_type) {
    case "HLINE": {
      const diff = pctDiffFromRef(p0.price, refPrice);
      const role =
        diff === null || Math.abs(diff) < 0.05
          ? "nível em teste no preço atual"
          : diff > 0
            ? "acima do preço (atua como resistência)"
            : "abaixo do preço (atua como suporte)";
      const dist = formatDistanceVsRef(p0.price, refPrice);
      return `- **${toolLabel}**${customNote}: nível em **${formatBrl(p0.price)}** (${dist}; ${role}).`;
    }

    case "HZONE": {
      if (!p1) {
        return `- **${toolLabel}**${customNote}: ${formatBrl(p0.price)}.`;
      }
      const low = Math.min(p0.price, p1.price);
      const high = Math.max(p0.price, p1.price);
      const mid = (low + high) / 2;
      const thicknessPct = low > 0 ? ((high - low) / low) * 100 : 0;
      let status: string;
      if (refPrice >= low && refPrice <= high) {
        status = "preço atual está **DENTRO** da zona";
      } else if (refPrice > high) {
        status = `preço atual está **acima** da zona (${formatDistanceVsRef(high, refPrice)} do topo da faixa)`;
      } else {
        status = `preço atual está **abaixo** da zona (${formatDistanceVsRef(low, refPrice)} da base da faixa)`;
      }
      return `- **${toolLabel}**${customNote}: faixa de **${formatBrl(low)}** a **${formatBrl(high)}** (centro ${formatBrl(mid)}, espessura ${formatNumber(thicknessPct)}%) — ${status}.`;
    }

    case "TRENDLINE":
    case "RAY": {
      if (!p1) {
        return `- **${toolLabel}**${customNote}: âncora em ${formatDumpTimestamp(p0.time, interval)} (${formatBrl(p0.price)}).`;
      }
      const [start, end] = p0.time <= p1.time ? [p0, p1] : [p1, p0];
      const slopePct = computeFreeLinePctDiff(start, end);
      const direction =
        slopePct === null || Math.abs(slopePct) < 0.05
          ? "horizontal"
          : slopePct > 0
            ? `ascendente / LTA (${formatPct(slopePct)} entre âncoras)`
            : `descendente / LTB (${formatPct(slopePct)} entre âncoras)`;

      const proj = projectLinePriceAtBar(candles, start, end, refBarIndex);
      let projText = "";
      if (proj && Number.isFinite(proj.price) && proj.price > 0) {
        const scopeNote =
          drawing.tool_type === "TRENDLINE" && !proj.withinSegment
            ? "projeção estendida na barra atual"
            : "valor projetado na barra atual";
        const rel =
          refPrice >= proj.price ? "preço acima da linha" : "preço abaixo da linha";
        projText = ` → ${scopeNote}: **${formatBrl(proj.price)}** (${formatDistanceVsRef(proj.price, refPrice)}; ${rel})`;
      }

      return `- **${toolLabel}**${customNote}: de ${formatDumpTimestamp(start.time, interval)} (**${formatBrl(start.price)}**) até ${formatDumpTimestamp(end.time, interval)} (**${formatBrl(end.price)}**), ${direction}${projText}.`;
    }

    case "CHANNEL": {
      if (!p1 || !p2) {
        return `- **${toolLabel}**${customNote}: pontos insuficientes.`;
      }
      const x0 = resolveBarCoordinate(candles, p0.time);
      const x1 = resolveBarCoordinate(candles, p1.time);
      const x2 = resolveBarCoordinate(candles, p2.time);
      const dx = x1 - x0;
      const tFrac = Math.abs(dx) > 1e-6 ? (x2 - x0) / dx : 0;
      const baseAtX2 = p0.price + (p1.price - p0.price) * tFrac;
      const priceOffset = p2.price - baseAtX2;

      const [start, end] = p0.time <= p1.time ? [p0, p1] : [p1, p0];
      const slopePct = computeFreeLinePctDiff(start, end);
      const slopeDesc =
        slopePct === null || Math.abs(slopePct) < 0.05
          ? "horizontal"
          : slopePct > 0
            ? "canal de alta"
            : "canal de baixa";

      let projDesc = "";
      if (Math.abs(dx) > 1e-6) {
        const u = (refBarIndex - x0) / dx;
        const baseNow = p0.price + (p1.price - p0.price) * u;
        const parallelNow = baseNow + priceOffset;
        const upperNow = Math.max(baseNow, parallelNow);
        const lowerNow = Math.min(baseNow, parallelNow);
        const midNow = (upperNow + lowerNow) / 2;
        const pos =
          refPrice > upperNow
            ? "preço **acima** do topo do canal"
            : refPrice < lowerNow
              ? "preço **abaixo** da base do canal"
              : refPrice >= midNow
                ? "preço na **metade superior** do canal"
                : "preço na **metade inferior** do canal";
        projDesc = ` → na barra atual: Topo **${formatBrl(upperNow)}** | Mediana **${formatBrl(midNow)}** | Base **${formatBrl(lowerNow)}** (${pos})`;
      }

      return `- **${toolLabel}**${customNote}: ${slopeDesc}, linha-base de ${formatDumpTimestamp(p0.time, interval)} (${formatBrl(p0.price)}) a ${formatDumpTimestamp(p1.time, interval)} (${formatBrl(p1.price)}), largura vertical ${formatBrl(Math.abs(priceOffset))}${projDesc}.`;
    }

    case "FIB_RETRACE": {
      if (!p1) {
        return `- **${toolLabel}**${customNote}: âncora em ${formatBrl(p0.price)}.`;
      }
      const includeExt = Boolean(drawing.style.show_extensions);
      const levels = computeFibonacciPrices(p0.price, p1.price, includeExt);
      const swingDir =
        p1.price >= p0.price ? "pernada de alta" : "pernada de baixa";
      const levelsStr = levels
        .map((l) => `${l.label}: ${formatBrl(l.price)}`)
        .join(" | ");

      const sortedByPrice = [...levels].sort((a, b) => a.price - b.price);
      let zoneInfo = "";
      if (refPrice < sortedByPrice[0].price) {
        zoneInfo = `Preço atual abaixo do menor nível (${sortedByPrice[0].label} — ${formatBrl(sortedByPrice[0].price)}).`;
      } else if (refPrice > sortedByPrice[sortedByPrice.length - 1].price) {
        const top = sortedByPrice[sortedByPrice.length - 1];
        zoneInfo = `Preço atual acima do maior nível (${top.label} — ${formatBrl(top.price)}).`;
      } else {
        for (let i = 0; i < sortedByPrice.length - 1; i += 1) {
          const lowL = sortedByPrice[i];
          const highL = sortedByPrice[i + 1];
          if (refPrice >= lowL.price && refPrice <= highL.price) {
            zoneInfo = `Preço atual trabalhando entre **${lowL.label}** (${formatBrl(lowL.price)}) e **${highL.label}** (${formatBrl(highL.price)}).`;
            break;
          }
        }
      }

      return `- **${toolLabel}**${customNote}: ${swingDir} de ${formatDumpTimestamp(p0.time, interval)} (**${formatBrl(p0.price)}**) até ${formatDumpTimestamp(p1.time, interval)} (**${formatBrl(p1.price)}**).\n  - Níveis: ${levelsStr}.\n  - Posição: ${zoneInfo}`;
    }

    case "FREE_LINE": {
      if (!p1) {
        return `- **${toolLabel}**${customNote}: ${formatBrl(p0.price)}.`;
      }
      const [start, end] = p0.time <= p1.time ? [p0, p1] : [p1, p0];
      const pct = computeFreeLinePctDiff(start, end);
      const deltaBrl = end.price - start.price;
      const sign = deltaBrl > 0 ? "+" : "";
      return `- **${toolLabel}**${customNote}: medição de ${formatDumpTimestamp(start.time, interval)} (**${formatBrl(start.price)}**) até ${formatDumpTimestamp(end.time, interval)} (**${formatBrl(end.price)}**) → variação **${formatPct(pct)}** (${sign}${formatBrl(deltaBrl)}).`;
    }
  }
}

export function countActiveIndicators(vis: IndicatorVisibility): number {
  let count = 0;
  if (vis.emaFast) count += 1;
  if (vis.emaSlow) count += 1;
  if (vis.smaLong) count += 1;
  if (vis.bollinger) count += 1;
  if (vis.volumeProfile) count += 1;
  if (vis.rsi) count += 1;
  if (vis.macd) count += 1;
  if (vis.patterns) count += 1;
  return count;
}

function buildActiveIndicatorsSection(params: {
  payload: ChartPayload;
  indicatorParams: IndicatorParams;
  indicatorVis: IndicatorVisibility;
  volumeProfile?: VolumeProfileResult | null;
  visibleStartTs: number;
  refCandle: Candle;
}): string[] {
  const {
    payload,
    indicatorParams,
    indicatorVis,
    volumeProfile,
    visibleStartTs,
    refCandle,
  } = params;
  const lines: string[] = [];
  const refTs = refCandle.timestamp;
  const refPrice = refCandle.close;

  const activeMas: Array<{ label: string; value: number }> = [];

  if (indicatorVis.emaFast) {
    const hit = findLatestAtOrBefore(payload.ema_fast, refTs);
    if (hit) {
      activeMas.push({
        label: `EMA ${indicatorParams.ema_fast}`,
        value: hit.point.value,
      });
      lines.push(
        `- **EMA ${indicatorParams.ema_fast} (rápida):** ${formatBrl(hit.point.value)} (${formatDistanceVsRef(hit.point.value, refPrice)}; inclinação ${describeSlope(payload.ema_fast, hit.index)}).`,
      );
    }
  }

  if (indicatorVis.emaSlow) {
    const hit = findLatestAtOrBefore(payload.ema_slow, refTs);
    if (hit) {
      activeMas.push({
        label: `EMA ${indicatorParams.ema_slow}`,
        value: hit.point.value,
      });
      lines.push(
        `- **EMA ${indicatorParams.ema_slow} (lenta):** ${formatBrl(hit.point.value)} (${formatDistanceVsRef(hit.point.value, refPrice)}; inclinação ${describeSlope(payload.ema_slow, hit.index)}).`,
      );
    }
  }

  if (indicatorVis.smaLong) {
    const hit = findLatestAtOrBefore(payload.sma_long, refTs);
    if (hit) {
      activeMas.push({
        label: `SMA ${indicatorParams.sma_long}`,
        value: hit.point.value,
      });
      lines.push(
        `- **SMA ${indicatorParams.sma_long} (longa):** ${formatBrl(hit.point.value)} (${formatDistanceVsRef(hit.point.value, refPrice)}; inclinação ${describeSlope(payload.sma_long, hit.index)}).`,
      );
    }
  }

  if (activeMas.length >= 2) {
    const ordered = [
      { label: `Preço (${formatBrl(refPrice)})`, value: refPrice },
      ...activeMas.map((m) => ({
        label: `${m.label} (${formatBrl(m.value)})`,
        value: m.value,
      })),
    ].sort((a, b) => b.value - a.value);
    lines.push(
      `  - *Alinhamento atual (do maior p/ menor):* ${ordered.map((o) => o.label).join(" > ")}.`,
    );
  }

  if (indicatorVis.bollinger) {
    const hit = findLatestAtOrBefore<BollingerPoint>(payload.bollinger, refTs);
    if (hit) {
      const { upper, middle, lower } = hit.point;
      const span = upper - lower;
      const bandwidthPct = middle > 0 ? (span / middle) * 100 : null;
      const pctB = span > 1e-9 ? ((refPrice - lower) / span) * 100 : null;
      const posDesc =
        refPrice > upper
          ? "acima da banda superior (rompimento/esticado)"
          : refPrice < lower
            ? "abaixo da banda inferior (rompimento/esticado)"
            : refPrice >= middle
              ? "entre a média central e a banda superior"
              : "entre a banda inferior e a média central";
      lines.push(
        `- **Bandas de Bollinger (${indicatorParams.bb_period}, ${indicatorParams.bb_std_dev}):** Superior ${formatBrl(upper)} | Média ${formatBrl(middle)} | Inferior ${formatBrl(lower)} | Largura ${formatNumber(bandwidthPct)}% | %B ${formatNumber(pctB)}% (${posDesc}).`,
      );
    }
  }

  if (indicatorVis.volumeProfile) {
    if (volumeProfile && volumeProfile.bins.length > 0) {
      const poc = volumeProfile.poc_price;
      const vah = volumeProfile.vah_price;
      const val = volumeProfile.val_price;
      let vaPos = "";
      if (vah !== null && val !== null) {
        if (refPrice > vah) {
          vaPos = "preço atual **acima da VAH** (fora da área de valor, viés comprador)";
        } else if (refPrice < val) {
          vaPos = "preço atual **abaixo da VAL** (fora da área de valor, viés vendedor)";
        } else {
          vaPos = "preço atual **dentro da Value Area (70%)**";
        }
      }
      const topBins = [...volumeProfile.bins]
        .filter((b) => b.total_volume > 0)
        .sort((a, b) => b.total_volume - a.total_volume)
        .slice(0, 3)
        .map((b) => {
          const sharePct =
            volumeProfile.total_volume > 0
              ? (b.total_volume / volumeProfile.total_volume) * 100
              : 0;
          const buyPct =
            b.total_volume > 0 ? (b.up_volume / b.total_volume) * 100 : 0;
          return `${formatBrl(b.price_low)}–${formatBrl(b.price_high)} (${formatNumber(sharePct)}% do vol., ${formatNumber(buyPct, 0)}% compra)`;
        });

      lines.push(
        `- **Volume Profile da Janela Visível (VPVR):** POC **${formatBrl(poc)}** (${poc !== null ? formatDistanceVsRef(poc, refPrice) : "—"}) | VAH **${formatBrl(vah)}** | VAL **${formatBrl(val)}**${vaPos ? ` — ${vaPos}` : ""}.`,
      );
      if (topBins.length > 0) {
        lines.push(`  - *Maiores nós de volume (HVN):* ${topBins.join("; ")}.`);
      }
    } else {
      lines.push(
        "- **Volume Profile (VPVR):** Ativo na tela (dados da janela em carregamento).",
      );
    }
  }

  if (indicatorVis.rsi) {
    const hit = findLatestAtOrBefore(payload.rsi, refTs);
    if (hit) {
      const val = hit.point.value;
      const prev = hit.index > 0 ? payload.rsi[hit.index - 1].value : null;
      const zone =
        val >= 70
          ? "Sobrecomprado (>= 70)"
          : val <= 30
            ? "Sobrevendido (<= 30)"
            : val >= 50
              ? "Neutro / Força compradora (50–70)"
              : "Neutro / Força vendedora (30–50)";
      const windowPts = payload.rsi.filter(
        (p) => p.time >= visibleStartTs && p.time <= refTs,
      );
      let rangeInfo = "";
      if (windowPts.length > 0) {
        const minRsi = Math.min(...windowPts.map((p) => p.value));
        const maxRsi = Math.max(...windowPts.map((p) => p.value));
        rangeInfo = `, faixa na janela [${formatNumber(minRsi)} – ${formatNumber(maxRsi)}]`;
      }
      const deltaStr =
        prev !== null
          ? `, anterior ${formatNumber(prev)} (${val >= prev ? "subindo" : "caindo"})`
          : "";
      lines.push(
        `- **IFR / RSI (${indicatorParams.rsi_period}):** **${formatNumber(val)}** — ${zone}${deltaStr}${rangeInfo}.`,
      );
    }
  }

  if (indicatorVis.macd) {
    const hit = findLatestAtOrBefore<MacdPoint>(payload.macd, refTs);
    if (hit) {
      const curr = hit.point;
      const prev = hit.index > 0 ? payload.macd[hit.index - 1] : null;
      const stateDesc =
        curr.signal === null
          ? "aguardando média de sinal"
          : curr.macd >= curr.signal
            ? "MACD **acima** da linha de Sinal (momentum altista)"
            : "MACD **abaixo** da linha de Sinal (momentum baixista)";

      let histMomentum = "";
      if (curr.histogram !== null && prev && prev.histogram !== null) {
        const expanding = Math.abs(curr.histogram) >= Math.abs(prev.histogram);
        histMomentum = expanding
          ? ", histograma expandindo força"
          : ", histograma desacelerando";
      }

      let crossInfo = "";
      if (curr.signal !== null) {
        const currAbove = curr.macd >= curr.signal;
        for (let i = hit.index - 1; i >= 0; i -= 1) {
          const pt = payload.macd[i];
          if (pt.signal === null) break;
          const above = pt.macd >= pt.signal;
          if (above !== currAbove) {
            const barsAgo = hit.index - i;
            crossInfo = ` (último cruzamento ${currAbove ? "de alta" : "de baixa"} há ${barsAgo} barra${barsAgo === 1 ? "" : "s"})`;
            break;
          }
        }
      }

      lines.push(
        `- **MACD (${indicatorParams.macd_fast}, ${indicatorParams.macd_slow}, ${indicatorParams.macd_signal}):** MACD ${formatNumber(curr.macd, 4)} | Sinal ${curr.signal !== null ? formatNumber(curr.signal, 4) : "—"} | Histograma ${curr.histogram !== null ? formatNumber(curr.histogram, 4) : "—"} — ${stateDesc}${histMomentum}${crossInfo}.`,
      );
    }
  }

  return lines;
}

function filterVisiblePatterns(
  patterns: readonly CandlePatternHit[],
  vis: IndicatorVisibility,
  fromTs: number,
  toTs: number,
): CandlePatternHit[] {
  if (!vis.patterns) return [];
  return patterns.filter((p) => {
    if (p.time < fromTs || p.time > toTs) return false;
    if (p.bias === "BULLISH") return vis.patternsBullish;
    if (p.bias === "BEARISH") return vis.patternsBearish;
    return vis.patternsNeutral;
  });
}

function filterVisibleEvents(
  events: readonly CorporateEvent[],
  fromTs: number,
  toTs: number,
): CorporateEvent[] {
  const fromDate = formatUtcIsoDate(fromTs);
  const toDate = formatUtcIsoDate(toTs);
  if (!fromDate || !toDate) return [];
  return events.filter((ev) => ev.ex_date >= fromDate && ev.ex_date <= toDate);
}

export function buildChartAnalysisDump(input: AnalysisDumpInput): {
  markdown: string;
  summary: AnalysisDumpSummary;
} {
  const {
    payload,
    assetType,
    sector,
    chartRange,
    visibleTimeWindow,
    indicatorParams,
    indicatorVis,
    volumeProfile,
    drawings,
    overlaySnapshot,
    userPrompt,
    recentCandlesLimit = 30,
  } = input;

  const visibleCandles = resolveVisibleCandles(
    payload.candles,
    chartRange,
    visibleTimeWindow,
  );
  const visibleDrawings = drawings.filter((d) => d.visible && d.points.length > 0);
  const activeIndicatorsCount = countActiveIndicators(indicatorVis);

  if (visibleCandles.length === 0) {
    const emptyMd = `# Análise Técnica — ${payload.ticker}\n\nNenhum candle carregado para este intervalo.`;
    return {
      markdown: emptyMd,
      summary: {
        visibleCandlesCount: 0,
        exportedCandlesCount: 0,
        activeIndicatorsCount,
        visibleDrawingsCount: visibleDrawings.length,
        estimatedTokens: estimateTokenCount(emptyMd),
      },
    };
  }

  const firstVisible = visibleCandles[0];
  const refCandle = visibleCandles[visibleCandles.length - 1];
  const refBarIdxInAll = Math.max(
    0,
    payload.candles.findIndex((c) => c.timestamp === refCandle.timestamp),
  );

  const rangeOption = CHART_RANGE_OPTIONS.find((o) => o.value === chartRange);
  const rangeLabel = rangeOption ? `${rangeOption.label} (${chartRange})` : chartRange;
  const intervalLabel = `${formatCandleIntervalLabel(payload.interval)} (${payload.interval})`;

  // Estatísticas de preço e volume na janela visível
  let highCandle = firstVisible;
  let lowCandle = firstVisible;
  let totalVol = 0;
  for (const c of visibleCandles) {
    if (c.high > highCandle.high) highCandle = c;
    if (c.low < lowCandle.low) lowCandle = c;
    totalVol += candleVolumeValue(c, indicatorVis.financialVolume);
  }
  const avgVol = totalVol / visibleCandles.length;
  const lastVol = candleVolumeValue(refCandle, indicatorVis.financialVolume);
  const volVsAvgPct = avgVol > 0 ? ((lastVol - avgVol) / avgVol) * 100 : null;
  const windowChangeBrl = refCandle.close - firstVisible.open;
  const windowChangePct =
    Math.abs(firstVisible.open) > 1e-9
      ? (windowChangeBrl / firstVisible.open) * 100
      : null;
  const amplitudePct =
    lowCandle.low > 1e-9
      ? ((highCandle.high - lowCandle.low) / lowCandle.low) * 100
      : null;

  const sections: string[] = [];

  // 1. Cabeçalho e contexto
  const assetMetaParts = [
    `${payload.ticker}${payload.name && payload.name !== payload.ticker ? ` (${payload.name})` : ""}`,
    assetType ?? null,
    sector ? `Setor: ${sector}` : null,
    "Mercado: B3 (BRL)",
  ].filter(Boolean);

  sections.push(
    [
      `# Dump de Análise Gráfica — ${payload.ticker} (${formatCandleIntervalLabel(payload.interval)} · ${rangeOption?.label ?? chartRange})`,
      "",
      "## 1. Contexto do Gráfico",
      `- **Ativo:** ${assetMetaParts.join(" · ")}`,
      `- **Tempo Gráfico (Vela):** ${intervalLabel}`,
      `- **Período Selecionado:** ${rangeLabel}`,
      `- **Série de Preços:** ${payload.adjusted ? "Ajustada por proventos e splits (ADJ)" : "Nominal sem ajuste (NOM)"}`,
      `- **Janela Visível Analisada:** de \`${formatDumpTimestamp(firstVisible.timestamp, payload.interval)}\` até \`${formatDumpTimestamp(refCandle.timestamp, payload.interval)}\` (${visibleCandles.length} candles visíveis de ${payload.candles.length} carregados)`,
    ].join("\n"),
  );

  // 2. Resumo de preço & volume na janela
  const signChange = windowChangeBrl > 0 ? "+" : "";
  sections.push(
    [
      "## 2. Resumo de Preço e Volume na Janela Visível",
      `- **Fechamento Atual (Referência):** **${formatBrl(refCandle.close)}** (\`${formatDumpTimestamp(refCandle.timestamp, payload.interval)}\`)`,
      `- **Variação na Janela Visível:** **${formatPct(windowChangePct)}** (${signChange}${formatBrl(windowChangeBrl)}, abertura inicial em ${formatBrl(firstVisible.open)})`,
      `- **Máxima da Janela:** ${formatBrl(highCandle.high)} em \`${formatDumpTimestamp(highCandle.timestamp, payload.interval)}\` (${formatDistanceVsRef(highCandle.high, refCandle.close)})`,
      `- **Mínima da Janela:** ${formatBrl(lowCandle.low)} em \`${formatDumpTimestamp(lowCandle.timestamp, payload.interval)}\` (${formatDistanceVsRef(lowCandle.low, refCandle.close)})`,
      `- **Amplitude Máx/Mín na Janela:** ${formatNumber(amplitudePct)}%`,
      `- **Volume (${indicatorVis.financialVolume ? "Financeiro R$" : "Quantidade de Cotas"}):** último candle ${formatVolumeForDump(lastVol, indicatorVis.financialVolume)} vs. média da janela ${formatVolumeForDump(avgVol, indicatorVis.financialVolume)} (${formatPct(volVsAvgPct)} vs. média)`,
    ].join("\n"),
  );

  // 3. Indicadores ativos
  const indLines = buildActiveIndicatorsSection({
    payload,
    indicatorParams,
    indicatorVis,
    volumeProfile,
    visibleStartTs: firstVisible.timestamp,
    refCandle,
  });
  sections.push(
    [
      "## 3. Indicadores Técnicos Ativos na Tela",
      ...(indLines.length > 0
        ? indLines
        : ["- Nenhum indicador auxiliar ativo na tela (gráfico limpo: apenas Preço e Volume)."]),
    ].join("\n"),
  );

  // 4. Desenhos técnicos e anotações do usuário
  const drawingLines =
    visibleDrawings.length > 0
      ? visibleDrawings.map((d) =>
          describeDrawingForDump(
            d,
            payload.candles,
            refCandle,
            refBarIdxInAll,
            payload.interval,
          ),
        )
      : ["- Nenhum desenho técnico ativo neste intervalo de vela."];

  sections.push(
    [
      `## 4. Desenhos Técnicos e Anotações (${visibleDrawings.length})`,
      ...drawingLines,
    ].join("\n"),
  );

  // 5. Estudo salvo sobreposto (opcional)
  if (overlaySnapshot) {
    const snap = overlaySnapshot.snapshot;
    const snapOverlayDrawings = overlaySnapshot.drawings.filter(
      (d) => d.visible && d.points.length > 0,
    );
    const overlayLines = [
      "## 5. Estudo Salvo Sobreposto no Gráfico",
      `- **Título:** ${snap.title}`,
      `- **Criado em:** ${snap.created_at} · **Direção Esperada:** ${formatDirectionLabel(snap.direction)} · **Status:** ${snap.outcome_status}`,
      `- **Níveis do Estudo:** Ref ${formatBrl(snap.ref_price)} | Alvo ${formatBrl(snap.target_price)} | Stop ${formatBrl(snap.stop_price)}`,
      `- **Tese Registrada:** ${snap.thesis?.trim() ? snap.thesis.trim() : "Sem tese textual."}`,
    ];
    if (snapOverlayDrawings.length > 0) {
      overlayLines.push("- **Desenhos congelados do estudo:**");
      for (const sd of snapOverlayDrawings) {
        overlayLines.push(
          `  ${describeDrawingForDump(sd, payload.candles, refCandle, refBarIdxInAll, payload.interval)}`,
        );
      }
    }
    sections.push(overlayLines.join("\n"));
  }

  // 6. Padrões de candle (se ativos) & Eventos corporativos na janela
  const visiblePatterns = filterVisiblePatterns(
    payload.patterns,
    indicatorVis,
    firstVisible.timestamp,
    refCandle.timestamp,
  );
  if (indicatorVis.patterns) {
    const recentPatterns = visiblePatterns.slice(-12);
    sections.push(
      [
        `## Padrões de Candle Detectados na Janela (${visiblePatterns.length})`,
        ...(recentPatterns.length > 0
          ? recentPatterns.map(
              (p) =>
                `- \`${formatDumpTimestamp(p.time, payload.interval)}\` — **${p.label}** (*${formatPatternBiasLabel(p.bias)}*): ${p.description}`,
            )
          : ["- Nenhum padrão de candle correspondente aos filtros ativos na janela visível."]),
      ].join("\n"),
    );
  }

  const visibleEvents = filterVisibleEvents(
    payload.events,
    firstVisible.timestamp,
    refCandle.timestamp,
  );
  if (visibleEvents.length > 0) {
    sections.push(
      [
        `## Eventos Corporativos na Janela Visível (${visibleEvents.length})`,
        ...visibleEvents.map((ev) => {
          const detail =
            ev.event_type === "SPLIT" || ev.event_type === "REVERSE_SPLIT"
              ? `fator ${ev.split_factor ?? "—"}`
              : `${formatBrl(ev.amount_per_share)}/cota`;
          return `- \`${ev.ex_date}\` — **${formatEventTypeLabel(ev.event_type)}**: ${detail}`;
        }),
      ].join("\n"),
    );
  }

  // 7. Tabela OHLCV dos últimos ~30 candles visíveis
  const limit = Math.max(1, Math.floor(recentCandlesLimit));
  const tailCandles = visibleCandles.slice(-limit);
  const firstTailInAllIdx = payload.candles.findIndex(
    (c) => c.timestamp === tailCandles[0].timestamp,
  );

  const tableRows = tailCandles.map((c, idx) => {
    const allIdx = firstTailInAllIdx >= 0 ? firstTailInAllIdx + idx : -1;
    const prevCandle =
      allIdx > 0
        ? payload.candles[allIdx - 1]
        : idx > 0
          ? tailCandles[idx - 1]
          : null;
    const chgPct =
      prevCandle && Math.abs(prevCandle.close) > 1e-9
        ? ((c.close - prevCandle.close) / prevCandle.close) * 100
        : null;
    const vol = candleVolumeValue(c, indicatorVis.financialVolume);
    return `| ${formatDumpTimestamp(c.timestamp, payload.interval)} | ${formatNumber(c.open)} | ${formatNumber(c.high)} | ${formatNumber(c.low)} | ${formatNumber(c.close)} | ${formatPct(chgPct)} | ${formatVolumeForDump(vol, indicatorVis.financialVolume)} |`;
  });

  sections.push(
    [
      `## Últimos ${tailCandles.length} Candles da Janela Visível (OHLCV)`,
      `| Data/Hora | Abertura | Máxima | Mínima | Fechamento | Var % | Volume (${indicatorVis.financialVolume ? "R$" : "Cotas"}) |`,
      "| :--- | ---: | ---: | ---: | ---: | ---: | ---: |",
      ...tableRows,
    ].join("\n"),
  );

  // 8. Tese / Pergunta do usuário
  const trimmedPrompt = userPrompt?.trim() ?? "";
  if (trimmedPrompt) {
    sections.push(
      [
        "## Minha Tese / Pergunta para Análise",
        trimmedPrompt,
      ].join("\n"),
    );
  } else {
    sections.push(
      [
        "## Solicitação de Auxílio Analítico",
        "Com base exclusivamente nos dados gráficos, níveis desenhados/anotados, indicadores ativos e ação de preço (OHLCV) acima, estruture uma leitura técnica objetiva contendo:",
        "1. Estrutura de tendência e contexto atual do preço em relação aos desenhos/anotações e médias/indicadores ativos;",
        "2. Principais zonas de confluência (suportes, resistências, retrações ou nós de volume);",
        "3. Cenário altista, cenário baixista e pontos claros de invalidação técnica da leitura.",
      ].join("\n"),
    );
  }

  const markdown = sections.join("\n\n");
  return {
    markdown,
    summary: {
      visibleCandlesCount: visibleCandles.length,
      exportedCandlesCount: tailCandles.length,
      activeIndicatorsCount,
      visibleDrawingsCount: visibleDrawings.length,
      estimatedTokens: estimateTokenCount(markdown),
    },
  };
}

export function buildChartAnalysisDumpMarkdown(input: AnalysisDumpInput): string {
  return buildChartAnalysisDump(input).markdown;
}
