import { describe, expect, it } from "vitest";
import type {
  Candle,
  ChartDrawing,
  ChartPayload,
  DrawingToolType,
  IndicatorParams,
  IndicatorVisibility,
  VolumeProfileResult,
} from "../../types/kami";
import {
  buildChartAnalysisDump,
  buildChartAnalysisDumpMarkdown,
  estimateTokenCount,
  formatDumpTimestamp,
  projectLinePriceAtBar,
  resolveVisibleCandles,
} from "./analysisDump";

const BASE_PARAMS: IndicatorParams = {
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

const CLEAN_VIS: IndicatorVisibility = {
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

function makeDailyCandles(count: number, startIso = "2026-01-01"): Candle[] {
  const startSec = Math.floor(new Date(`${startIso}T00:00:00Z`).getTime() / 1000);
  const candles: Candle[] = [];
  for (let i = 0; i < count; i += 1) {
    // Simula lacuna de fim de semana a cada 5 pregões para validar projeção por índice de barra
    const weekOffset = Math.floor(i / 5) * 2;
    const ts = startSec + (i + weekOffset) * 86_400;
    const base = 30 + i * 0.5;
    candles.push({
      timestamp: ts,
      open: base - 0.2,
      high: base + 0.8,
      low: base - 0.6,
      close: base,
      volume: 1_000_000 + i * 50_000,
      financial_volume: (1_000_000 + i * 50_000) * base,
      adj_close: base,
    });
  }
  return candles;
}

function makeDrawing(
  id: number,
  tool_type: DrawingToolType,
  points: Array<{ time: number; price: number }>,
  label: string | null = null,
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
      fill_color: "rgba(41, 98, 255, 0.14)",
      show_labels: true,
      show_extensions: false,
    },
    label,
    visible: true,
    locked: false,
    created_at: "2026-02-01 12:00:00",
    updated_at: "2026-02-01 12:00:00",
    ...overrides,
  };
}

function makePayload(candles: Candle[]): ChartPayload {
  return {
    asset_id: 1,
    ticker: "PETR4",
    name: "Petrobras PN",
    interval: "1d",
    adjusted: true,
    candles,
    ema_fast: candles.map((c) => ({ time: c.timestamp, value: c.close - 0.4 })),
    ema_slow: candles.map((c) => ({ time: c.timestamp, value: c.close - 1.2 })),
    sma_long: candles.map((c) => ({ time: c.timestamp, value: c.close - 3.5 })),
    rsi: candles.map((c, idx) => ({ time: c.timestamp, value: 45 + (idx % 25) })),
    macd: candles.map((c, idx) => ({
      time: c.timestamp,
      macd: idx >= 10 ? 0.45 : -0.2,
      signal: idx >= 5 ? 0.2 : -0.1,
      histogram: idx >= 10 ? 0.25 : -0.1,
    })),
    bollinger: candles.map((c) => ({
      time: c.timestamp,
      upper: c.close + 2,
      middle: c.close - 0.5,
      lower: c.close - 3,
    })),
    patterns:
      candles.length > 2
        ? [
            {
              time: candles[candles.length - 1].timestamp,
              pattern: "HAMMER",
              label: "Martelo",
              bias: "BULLISH",
              description: "Sombra inferior longa indicando rejeição de preços baixos.",
            },
          ]
        : [],
    events:
      candles.length > 3
        ? [
            {
              id: 10,
              asset_id: 1,
              event_type: "DIVIDEND",
              ex_date: formatDumpTimestamp(candles[candles.length - 2].timestamp, "1d"),
              pay_date: null,
              amount_per_share: "1.25",
              split_factor: null,
              tax_rate: "0",
              is_recurring: true,
              source: "yahoo",
              is_manual_override: false,
            },
          ]
        : [],
  };
}

describe("analysisDump", () => {
  it("formats daily dates in UTC without off-by-one shift and intraday in America/Sao_Paulo", () => {
    const dailyUtcMidnight = Math.floor(new Date("2026-03-10T00:00:00Z").getTime() / 1000);
    expect(formatDumpTimestamp(dailyUtcMidnight, "1d")).toBe("2026-03-10");

    // 13:30 UTC = 10:30 America/Sao_Paulo (UTC-3)
    const intradayOpen = Math.floor(new Date("2026-03-10T13:30:00Z").getTime() / 1000);
    expect(formatDumpTimestamp(intradayOpen, "15m")).toBe("2026-03-10 10:30");
  });

  it("projects trendlines accurately by logical bar index across weekend gaps", () => {
    const candles = makeDailyCandles(12);
    // Barra 2 -> preço 20; Barra 7 (após fim de semana) -> preço 30 (inclinação +2/barra)
    const proj = projectLinePriceAtBar(
      candles,
      { time: candles[2].timestamp, price: 20 },
      { time: candles[7].timestamp, price: 30 },
      11, // 4 barras após índice 7 -> esperado 30 + 4*2 = 38
    );
    expect(proj).not.toBeNull();
    expect(proj?.price).toBeCloseTo(38, 6);
    expect(proj?.withinSegment).toBe(false);
  });

  it("emits only active indicators and caps OHLCV table to 30 candles", () => {
    const candles = makeDailyCandles(45);
    const payload = makePayload(candles);

    const cleanResult = buildChartAnalysisDump({
      payload,
      assetType: "STOCK",
      sector: "Petróleo e Gás",
      chartRange: "MAX",
      indicatorParams: BASE_PARAMS,
      indicatorVis: CLEAN_VIS,
      drawings: [],
    });

    expect(cleanResult.summary.visibleCandlesCount).toBe(45);
    expect(cleanResult.summary.exportedCandlesCount).toBe(30);
    expect(cleanResult.summary.activeIndicatorsCount).toBe(0);
    expect(cleanResult.markdown).toContain("Nenhum indicador auxiliar ativo na tela");
    expect(cleanResult.markdown).not.toContain("EMA 9 (rápida)");
    expect(cleanResult.markdown).not.toContain("IFR / RSI");
    expect(cleanResult.markdown).not.toContain("MACD (12, 26, 9)");
    expect(cleanResult.markdown).not.toContain("Padrões de Candle Detectados");
    expect(cleanResult.markdown).toContain("Últimos 30 Candles da Janela Visível");
  });

  it("includes active indicators, volume profile, patterns, events, overlaid snapshot, drawings with annotations and custom prompt", () => {
    const candles = makeDailyCandles(20);
    const payload = makePayload(candles);
    const last = candles[candles.length - 1];

    const vp: VolumeProfileResult = {
      bins: [
        {
          price_low: 34,
          price_high: 36,
          price_mid: 35,
          up_volume: 6_000_000,
          down_volume: 2_000_000,
          total_volume: 8_000_000,
          is_value_area: true,
          is_poc: true,
        },
      ],
      poc_price: 35,
      vah_price: 37.5,
      val_price: 33.5,
      total_volume: 10_000_000,
      price_min: 30,
      price_max: 40,
    };

    const drawings: ChartDrawing[] = [
      makeDrawing(1, "HLINE", [{ time: candles[5].timestamp, price: 36 }], "Suporte rompido virando pivô"),
      makeDrawing(
        2,
        "HZONE",
        [
          { time: candles[3].timestamp, price: 40 },
          { time: candles[10].timestamp, price: 41.5 },
        ],
        "Zona de oferta semanal",
      ),
      makeDrawing(
        3,
        "TRENDLINE",
        [
          { time: candles[2].timestamp, price: 31 },
          { time: candles[12].timestamp, price: 36 },
        ],
        "LTA primária",
      ),
      makeDrawing(
        4,
        "CHANNEL",
        [
          { time: candles[2].timestamp, price: 31 },
          { time: candles[12].timestamp, price: 36 },
          { time: candles[7].timestamp, price: 36.5 },
        ],
        "Canal de alta",
      ),
      makeDrawing(
        5,
        "FIB_RETRACE",
        [
          { time: candles[0].timestamp, price: 30 },
          { time: last.timestamp, price: 40 },
        ],
        "Fibo da pernada atual",
      ),
      makeDrawing(
        6,
        "FREE_LINE",
        [
          { time: candles[0].timestamp, price: 30 },
          { time: candles[10].timestamp, price: 36 },
        ],
        "Impulso inicial",
      ),
      // Desenho invisível deve ser omitido
      makeDrawing(7, "HLINE", [{ time: candles[0].timestamp, price: 25 }], "Oculto", {
        visible: false,
      }),
    ];

    const fullVis: IndicatorVisibility = {
      emaFast: true,
      emaSlow: true,
      smaLong: true,
      bollinger: true,
      rsi: true,
      macd: true,
      volumeProfile: true,
      financialVolume: true,
      patterns: true,
      patternsBullish: true,
      patternsBearish: true,
      patternsNeutral: true,
      showPatternLabels: true,
    };

    const md = buildChartAnalysisDumpMarkdown({
      payload,
      assetType: "STOCK",
      chartRange: "1A",
      indicatorParams: BASE_PARAMS,
      indicatorVis: fullVis,
      volumeProfile: vp,
      drawings,
      overlaySnapshot: {
        snapshot: {
          id: 99,
          asset_id: 1,
          ticker: "PETR4",
          interval: "1d",
          title: "Compra no pullback da EMA 21",
          thesis: "Fluxo comprador forte defendendo POC.",
          direction: "BULLISH",
          ref_price: 35.5,
          target_price: 42,
          stop_price: 33,
          visible_from: null,
          visible_to: null,
          indicators_state_json: "{}",
          outcome_status: "OPEN",
          outcome_price: null,
          evaluated_at: null,
          preview_image_path: null,
          created_at: "2026-01-10 14:00:00",
        },
        drawings: [],
        preview_base64: null,
      },
      userPrompt: "Avalie se vale aguardar pullback na LTA primária antes de aumentar posição.",
    });

    // Indicadores ativos
    expect(md).toContain("EMA 9 (rápida)");
    expect(md).toContain("EMA 21 (lenta)");
    expect(md).toContain("SMA 200 (longa)");
    expect(md).toContain("Alinhamento atual");
    expect(md).toContain("Bandas de Bollinger (20, 2)");
    expect(md).toContain("Volume Profile da Janela Visível (VPVR)");
    expect(md).toContain("IFR / RSI (14)");
    expect(md).toContain("MACD (12, 26, 9)");

    // Desenhos e anotações visíveis (6 visíveis; o 7º oculto fica de fora)
    expect(md).toContain("## 4. Desenhos Técnicos e Anotações (6)");
    expect(md).toContain('Anotação: "Suporte rompido virando pivô"');
    expect(md).toContain('Anotação: "Zona de oferta semanal"');
    expect(md).toContain('Anotação: "LTA primária"');
    expect(md).toContain('Anotação: "Canal de alta"');
    expect(md).toContain('Anotação: "Fibo da pernada atual"');
    expect(md).toContain('Anotação: "Impulso inicial"');
    expect(md).not.toContain('Anotação: "Oculto"');

    // Estudo sobreposto, padrões, evento e pergunta do usuário
    expect(md).toContain("Compra no pullback da EMA 21");
    expect(md).toContain("Martelo");
    expect(md).toContain("Dividendo");
    expect(md).toContain("Avalie se vale aguardar pullback na LTA primária");
    expect(estimateTokenCount(md)).toBeGreaterThan(200);
  });

  it("respects explicit visibleTimeWindow when zoomed/panned on canvas", () => {
    const candles = makeDailyCandles(20);
    const subset = resolveVisibleCandles(candles, "MAX", {
      from: candles[5].timestamp,
      to: candles[9].timestamp,
    });
    expect(subset).toHaveLength(5);
    expect(subset[0].timestamp).toBe(candles[5].timestamp);
    expect(subset[4].timestamp).toBe(candles[9].timestamp);
  });
});
