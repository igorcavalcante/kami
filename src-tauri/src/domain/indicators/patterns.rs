use serde::{Deserialize, Serialize};

use crate::domain::entities::market::Candle;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum PatternBias {
    Bullish,
    Bearish,
    Neutral,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct CandlePatternHit {
    pub time: i64,
    pub pattern: String,
    pub label: String,
    pub bias: PatternBias,
    pub description: String,
}

fn body(c: &Candle) -> f64 {
    (c.close - c.open).abs()
}

fn range(c: &Candle) -> f64 {
    (c.high - c.low).max(1e-9)
}

fn upper_shadow(c: &Candle) -> f64 {
    c.high - c.open.max(c.close)
}

fn lower_shadow(c: &Candle) -> f64 {
    c.open.min(c.close) - c.low
}

fn is_bull(c: &Candle) -> bool {
    c.close > c.open
}

fn is_bear(c: &Candle) -> bool {
    c.close < c.open
}

fn prior_trend(candles: &[Candle], i: usize) -> i8 {
    if i < 5 {
        return 0;
    }
    let start = candles[i - 5].close;
    let end = candles[i - 1].close;
    let pct = (end - start) / start.max(1e-6);
    if pct > 0.015 {
        1
    } else if pct < -0.015 {
        -1
    } else {
        0
    }
}

/// Detecta padrões clássicos de candle (1, 2 e 3 candles).
pub fn detect_patterns(candles: &[Candle]) -> Vec<CandlePatternHit> {
    let mut hits = Vec::new();
    for i in 0..candles.len() {
        let c = &candles[i];
        let r = range(c);
        if r <= 1e-6 {
            continue;
        }
        let b = body(c);
        let u = upper_shadow(c);
        let l = lower_shadow(c);
        let trend = prior_trend(candles, i);

        // --- Padrões de 1 Candle ---
        if b <= r * 0.10 {
            if l >= r * 0.60 && u <= r * 0.10 {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "DOJI_DRAGONFLY".into(),
                    label: "Doji Libélula".into(),
                    bias: PatternBias::Bullish,
                    description: "Rejeição forte de baixa; sinal potencial de reversão altista.".into(),
                });
            } else if u >= r * 0.60 && l <= r * 0.10 {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "DOJI_GRAVESTONE".into(),
                    label: "Doji Lápide".into(),
                    bias: PatternBias::Bearish,
                    description: "Rejeição forte de alta; sinal potencial de reversão baixista.".into(),
                });
            } else {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "DOJI".into(),
                    label: "Doji".into(),
                    bias: PatternBias::Neutral,
                    description: "Indecisão entre compradores e vendedores.".into(),
                });
            }
        } else if b >= r * 0.90 {
            if is_bull(c) {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "MARUBOZU_BULL".into(),
                    label: "Marubozu Alta".into(),
                    bias: PatternBias::Bullish,
                    description: "Forte pressão compradora do início ao fim da barra.".into(),
                });
            } else {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "MARUBOZU_BEAR".into(),
                    label: "Marubozu Baixa".into(),
                    bias: PatternBias::Bearish,
                    description: "Forte pressão vendedora do início ao fim da barra.".into(),
                });
            }
        } else if l >= b * 2.0 && u <= b * 0.5 && b <= r * 0.35 {
            if trend <= 0 {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "HAMMER".into(),
                    label: "Martelo".into(),
                    bias: PatternBias::Bullish,
                    description: "Martelo após queda ou lateralização; possível reversão de alta.".into(),
                });
            } else {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "HANGING_MAN".into(),
                    label: "Enforcado".into(),
                    bias: PatternBias::Bearish,
                    description: "Enforcado após tendência de alta; alerta de exaustão.".into(),
                });
            }
        } else if u >= b * 2.0 && l <= b * 0.5 && b <= r * 0.35 {
            if trend >= 0 {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "SHOOTING_STAR".into(),
                    label: "Estrela Cadente".into(),
                    bias: PatternBias::Bearish,
                    description: "Rejeição de topo após alta; possível reversão de baixa.".into(),
                });
            } else {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "INVERTED_HAMMER".into(),
                    label: "Martelo Inv.".into(),
                    bias: PatternBias::Bullish,
                    description: "Tentativa compradora após queda; requer confirmação.".into(),
                });
            }
        } else if b <= r * 0.30 && u >= r * 0.25 && l >= r * 0.25 {
            hits.push(CandlePatternHit {
                time: c.timestamp,
                pattern: "SPINNING_TOP".into(),
                label: "Pião".into(),
                bias: PatternBias::Neutral,
                description: "Corpo pequeno com sombras simétricas; perda de momento.".into(),
            });
        }

        // --- Padrões de 2 Candles ---
        if i >= 1 {
            let p = &candles[i - 1];
            let pb = body(p);
            if is_bear(p)
                && is_bull(c)
                && c.open <= p.close
                && c.close >= p.open
                && b > pb * 1.05
            {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "BULLISH_ENGULFING".into(),
                    label: "Engolfo Alta".into(),
                    bias: PatternBias::Bullish,
                    description: "Candle de alta envolve totalmente o corpo baixista anterior.".into(),
                });
            } else if is_bull(p)
                && is_bear(c)
                && c.open >= p.close
                && c.close <= p.open
                && b > pb * 1.05
            {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "BEARISH_ENGULFING".into(),
                    label: "Engolfo Baixa".into(),
                    bias: PatternBias::Bearish,
                    description: "Candle de baixa envolve totalmente o corpo altista anterior.".into(),
                });
            } else if is_bear(p)
                && is_bull(c)
                && c.open >= p.close
                && c.close <= p.open
                && b < pb * 0.6
            {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "BULLISH_HARAMI".into(),
                    label: "Harami Alta".into(),
                    bias: PatternBias::Bullish,
                    description: "Corpo altista contido no candle vendedor anterior.".into(),
                });
            } else if is_bull(p)
                && is_bear(c)
                && c.open <= p.close
                && c.close >= p.open
                && b < pb * 0.6
            {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "BEARISH_HARAMI".into(),
                    label: "Harami Baixa".into(),
                    bias: PatternBias::Bearish,
                    description: "Corpo baixista contido no candle comprador anterior.".into(),
                });
            } else if is_bear(p)
                && is_bull(c)
                && c.open < p.low
                && c.close > (p.open + p.close) / 2.0
                && c.close < p.open
            {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "PIERCING_LINE".into(),
                    label: "Piercing".into(),
                    bias: PatternBias::Bullish,
                    description: "Candle de alta fecha acima da metade do corpo baixista anterior.".into(),
                });
            } else if is_bull(p)
                && is_bear(c)
                && c.open > p.high
                && c.close < (p.open + p.close) / 2.0
                && c.close > p.open
            {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "DARK_CLOUD_COVER".into(),
                    label: "Nuvem Negra".into(),
                    bias: PatternBias::Bearish,
                    description: "Candle de baixa fecha abaixo da metade do corpo altista anterior.".into(),
                });
            } else if is_bull(p)
                && is_bear(c)
                && (p.high - c.high).abs() <= range(p) * 0.05
                && trend >= 0
            {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "TWEEZER_TOP".into(),
                    label: "Pinça Topo".into(),
                    bias: PatternBias::Bearish,
                    description: "Dois topos alinhados sugerindo resistência e reversão.".into(),
                });
            } else if is_bear(p)
                && is_bull(c)
                && (p.low - c.low).abs() <= range(p) * 0.05
                && trend <= 0
            {
                hits.push(CandlePatternHit {
                    time: c.timestamp,
                    pattern: "TWEEZER_BOTTOM".into(),
                    label: "Pinça Fundo".into(),
                    bias: PatternBias::Bullish,
                    description: "Dois fundos alinhados sugerindo suporte e reversão.".into(),
                });
            }
        }

        // --- Padrões de 3 Candles ---
        if i >= 2 {
            let c1 = &candles[i - 2];
            let c2 = &candles[i - 1];
            let c3 = c;

            // Estrela da Manhã
            if is_bear(c1)
                && body(c1) >= range(c1) * 0.5
                && body(c2) <= range(c2) * 0.35
                && is_bull(c3)
                && c3.close > (c1.open + c1.close) / 2.0
            {
                hits.push(CandlePatternHit {
                    time: c3.timestamp,
                    pattern: "MORNING_STAR".into(),
                    label: "Estrela Manhã".into(),
                    bias: PatternBias::Bullish,
                    description: "Reversão de 3 barras indicando retomada compradora.".into(),
                });
            }
            // Estrela da Noite
            else if is_bull(c1)
                && body(c1) >= range(c1) * 0.5
                && body(c2) <= range(c2) * 0.35
                && is_bear(c3)
                && c3.close < (c1.open + c1.close) / 2.0
            {
                hits.push(CandlePatternHit {
                    time: c3.timestamp,
                    pattern: "EVENING_STAR".into(),
                    label: "Estrela Noite".into(),
                    bias: PatternBias::Bearish,
                    description: "Reversão de 3 barras indicando exaustão compradora.".into(),
                });
            }
            // Três Soldados Brancos
            else if is_bull(c1)
                && is_bull(c2)
                && is_bull(c3)
                && c2.close > c1.close
                && c3.close > c2.close
                && body(c1) >= range(c1) * 0.5
                && body(c2) >= range(c2) * 0.5
                && body(c3) >= range(c3) * 0.5
            {
                hits.push(CandlePatternHit {
                    time: c3.timestamp,
                    pattern: "THREE_WHITE_SOLDIERS".into(),
                    label: "3 Soldados".into(),
                    bias: PatternBias::Bullish,
                    description: "Três altas consecutivas fortes confirmando força compradora.".into(),
                });
            }
            // Três Corvos Negros
            else if is_bear(c1)
                && is_bear(c2)
                && is_bear(c3)
                && c2.close < c1.close
                && c3.close < c2.close
                && body(c1) >= range(c1) * 0.5
                && body(c2) >= range(c2) * 0.5
                && body(c3) >= range(c3) * 0.5
            {
                hits.push(CandlePatternHit {
                    time: c3.timestamp,
                    pattern: "THREE_BLACK_CROWS".into(),
                    label: "3 Corvos".into(),
                    bias: PatternBias::Bearish,
                    description: "Três quedas consecutivas fortes confirmando pressão vendedora.".into(),
                });
            }
        }
    }
    hits
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_hammer_and_bullish_engulfing() {
        let candles = vec![
            Candle { timestamp: 1, open: 20.0, high: 20.2, low: 19.0, close: 19.2, volume: 100.0, financial_volume: None, adj_close: None },
            Candle { timestamp: 2, open: 19.0, high: 19.3, low: 17.5, close: 19.25, volume: 150.0, financial_volume: None, adj_close: None },
            Candle { timestamp: 3, open: 19.5, high: 19.6, low: 18.8, close: 19.0, volume: 120.0, financial_volume: None, adj_close: None },
            Candle { timestamp: 4, open: 18.9, high: 20.1, low: 18.8, close: 20.0, volume: 220.0, financial_volume: None, adj_close: None },
        ];
        let hits = detect_patterns(&candles);
        assert!(hits.iter().any(|h| h.time == 2 && h.pattern == "HAMMER"));
        assert!(hits.iter().any(|h| h.time == 4 && h.pattern == "BULLISH_ENGULFING"));
    }
}
