use std::collections::HashMap;
use std::time::Duration;

use async_trait::async_trait;
use chrono::DateTime;
use reqwest::Client;
use rust_decimal::prelude::FromPrimitive;
use rust_decimal::Decimal;
use serde::Deserialize;

use crate::domain::entities::asset::AssetType;
use crate::domain::entities::market::{
    AssetQuote, Candle, CandleInterval, CorporateEventType, MarketSeriesPayload, NewCorporateEvent,
};
use crate::domain::error::DomainError;
use crate::domain::ticker::B3Ticker;
use crate::ports::market_data_port::{FetchRange, MarketDataPort};

/// Adapter do Yahoo Finance implementando `MarketDataPort`.
/// Mantém o mapeamento B3 (`PETR4`) <-> Yahoo (`PETR4.SA`) completamente encapsulado aqui.
pub struct YahooFinanceAdapter {
    client: Client,
    base_url: String,
}

impl YahooFinanceAdapter {
    pub fn new() -> Result<Self, DomainError> {
        let client = Client::builder()
            .user_agent("Mozilla/5.0 (X11; Linux x86_64) KamiB3/0.1")
            .timeout(Duration::from_secs(20))
            .build()
            .map_err(|e| DomainError::MarketData(format!("Falha ao criar cliente HTTP: {e}")))?;
        Ok(Self {
            client,
            base_url: "https://query1.finance.yahoo.com".to_string(),
        })
    }

    fn to_yahoo_symbol(ticker: &B3Ticker) -> String {
        format!("{}.SA", ticker.as_str())
    }

    fn yahoo_interval_str(interval: CandleInterval) -> &'static str {
        match interval {
            CandleInterval::FifteenMinutes => "15m",
            // Yahoo Finance v8 usa 60m como intervalo canônico de 1 hora para ativos .SA
            CandleInterval::OneHour => "60m",
            CandleInterval::Daily => "1d",
            CandleInterval::Weekly => "1wk",
            CandleInterval::Monthly => "1mo",
        }
    }

    fn range_str(range: FetchRange) -> &'static str {
        match range {
            FetchRange::SixtyDays => "60d",
            FetchRange::SevenHundredThirtyDays => "730d",
            FetchRange::TwoYears => "2y",
            FetchRange::FiveYears => "5y",
            FetchRange::TenYears => "10y",
            FetchRange::Max => "max",
        }
    }
}

#[derive(Debug, Deserialize)]
struct YahooChartResponse {
    chart: YahooChartBody,
}

#[derive(Debug, Deserialize)]
struct YahooChartBody {
    result: Option<Vec<YahooChartResult>>,
    error: Option<YahooChartError>,
}

#[derive(Debug, Deserialize)]
struct YahooChartError {
    description: Option<String>,
}

#[derive(Debug, Deserialize)]
struct YahooChartResult {
    meta: Option<YahooMeta>,
    timestamp: Option<Vec<i64>>,
    indicators: Option<YahooIndicators>,
    events: Option<YahooEvents>,
}

#[derive(Debug, Deserialize)]
struct YahooMeta {
    #[serde(rename = "shortName")]
    short_name: Option<String>,
    #[serde(rename = "longName")]
    long_name: Option<String>,
    #[serde(rename = "regularMarketPrice")]
    regular_market_price: Option<f64>,
    #[serde(rename = "chartPreviousClose")]
    chart_previous_close: Option<f64>,
    currency: Option<String>,
}

#[derive(Debug, Deserialize)]
struct YahooIndicators {
    quote: Option<Vec<YahooQuoteSeries>>,
    adjclose: Option<Vec<YahooAdjCloseSeries>>,
}

#[derive(Debug, Deserialize)]
struct YahooQuoteSeries {
    open: Option<Vec<Option<f64>>>,
    high: Option<Vec<Option<f64>>>,
    low: Option<Vec<Option<f64>>>,
    close: Option<Vec<Option<f64>>>,
    volume: Option<Vec<Option<f64>>>,
}

#[derive(Debug, Deserialize)]
struct YahooAdjCloseSeries {
    adjclose: Option<Vec<Option<f64>>>,
}

#[derive(Debug, Deserialize)]
struct YahooEvents {
    dividends: Option<HashMap<String, YahooDividendEvent>>,
    splits: Option<HashMap<String, YahooSplitEvent>>,
}

#[derive(Debug, Deserialize)]
struct YahooDividendEvent {
    amount: f64,
    date: i64,
}

#[derive(Debug, Deserialize)]
struct YahooSplitEvent {
    date: i64,
    numerator: f64,
    denominator: f64,
}

#[async_trait]
impl MarketDataPort for YahooFinanceAdapter {
    fn provider_name(&self) -> &'static str {
        "yahoo_finance"
    }

    async fn fetch_series(
        &self,
        ticker: &B3Ticker,
        interval: CandleInterval,
        range: FetchRange,
    ) -> Result<MarketSeriesPayload, DomainError> {
        let symbol = Self::to_yahoo_symbol(ticker);
        let url = format!(
            "{}/v8/finance/chart/{}?interval={}&range={}&events=div%2Csplit",
            self.base_url,
            symbol,
            Self::yahoo_interval_str(interval),
            Self::range_str(range)
        );

        let resp = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|e| DomainError::MarketData(format!("Erro de rede ao consultar {symbol}: {e}")))?;

        if !resp.status().is_success() {
            return Err(DomainError::MarketData(format!(
                "Yahoo Finance retornou status {} para {}",
                resp.status(),
                symbol
            )));
        }

        let body: YahooChartResponse = resp
            .json()
            .await
            .map_err(|e| DomainError::MarketData(format!("Resposta inválida do Yahoo para {symbol}: {e}")))?;

        if let Some(err) = body.chart.error {
            return Err(DomainError::MarketData(
                err.description
                    .unwrap_or_else(|| format!("Erro desconhecido para {symbol}")),
            ));
        }

        let result = body
            .chart
            .result
            .and_then(|mut v| v.pop())
            .ok_or_else(|| DomainError::NotFound(format!("Sem dados para {symbol} no Yahoo Finance")))?;

        let name = result
            .meta
            .as_ref()
            .and_then(|m| m.short_name.clone().or_else(|| m.long_name.clone()));

        let mut candles = Vec::new();
        if let (Some(timestamps), Some(indicators)) = (result.timestamp, result.indicators) {
            if let Some(quote) = indicators.quote.and_then(|mut q| q.pop()) {
                let adj_vec = indicators
                    .adjclose
                    .and_then(|mut a| a.pop())
                    .and_then(|a| a.adjclose);

                let opens = quote.open.unwrap_or_default();
                let highs = quote.high.unwrap_or_default();
                let lows = quote.low.unwrap_or_default();
                let closes = quote.close.unwrap_or_default();
                let volumes = quote.volume.unwrap_or_default();

                for (i, ts) in timestamps.into_iter().enumerate() {
                    let (Some(Some(o)), Some(Some(h)), Some(Some(l)), Some(Some(c))) =
                        (opens.get(i), highs.get(i), lows.get(i), closes.get(i))
                    else {
                        continue;
                    };
                    let vol = volumes.get(i).and_then(|v| *v).unwrap_or(0.0);
                    let adj_close = adj_vec.as_ref().and_then(|av| av.get(i)).and_then(|v| *v);
                    candles.push(Candle {
                        timestamp: ts,
                        open: *o,
                        high: *h,
                        low: *l,
                        close: *c,
                        volume: vol,
                        financial_volume: None,
                        adj_close,
                    });
                }
            }
        }

        let mut events = Vec::new();
        let inferred_type = AssetType::infer_from_ticker(ticker);
        let default_income_type = if inferred_type == AssetType::Fii {
            CorporateEventType::FiiIncome
        } else {
            CorporateEventType::Dividend
        };

        if let Some(ev_map) = result.events {
            if let Some(divs) = ev_map.dividends {
                for (_, d) in divs {
                    if let (Some(dt), Some(amt)) =
                        (DateTime::from_timestamp(d.date, 0), Decimal::from_f64(d.amount))
                    {
                        if amt > Decimal::ZERO {
                            events.push(NewCorporateEvent {
                                event_type: default_income_type,
                                ex_date: dt.date_naive(),
                                pay_date: None,
                                amount_per_share: amt.round_dp(6),
                                split_factor: None,
                                tax_rate: default_income_type.default_tax_rate(),
                                is_recurring: true,
                                source: self.provider_name().to_string(),
                            });
                        }
                    }
                }
            }
            if let Some(splits) = ev_map.splits {
                for (_, s) in splits {
                    if s.denominator <= 0.0 || s.numerator <= 0.0 {
                        continue;
                    }
                    let factor_f64 = s.numerator / s.denominator;
                    if let (Some(dt), Some(factor)) =
                        (DateTime::from_timestamp(s.date, 0), Decimal::from_f64(factor_f64))
                    {
                        let ty = if factor >= Decimal::ONE {
                            CorporateEventType::Split
                        } else {
                            CorporateEventType::ReverseSplit
                        };
                        events.push(NewCorporateEvent {
                            event_type: ty,
                            ex_date: dt.date_naive(),
                            pay_date: None,
                            amount_per_share: Decimal::ZERO,
                            split_factor: Some(factor.round_dp(6)),
                            tax_rate: Decimal::ZERO,
                            is_recurring: false,
                            source: self.provider_name().to_string(),
                        });
                    }
                }
            }
        }

        Ok(MarketSeriesPayload {
            ticker: ticker.clone(),
            name,
            interval,
            candles,
            events,
        })
    }

    async fn fetch_quote(&self, ticker: &B3Ticker) -> Result<AssetQuote, DomainError> {
        let symbol = Self::to_yahoo_symbol(ticker);
        let url = format!(
            "{}/v8/finance/chart/{}?interval=1d&range=5d",
            self.base_url, symbol
        );
        let resp = self
            .client
            .get(&url)
            .send()
            .await
            .map_err(|e| DomainError::MarketData(format!("Erro de rede ao cotar {symbol}: {e}")))?;
        let body: YahooChartResponse = resp
            .json()
            .await
            .map_err(|e| DomainError::MarketData(format!("Resposta inválida ao cotar {symbol}: {e}")))?;
        let meta = body
            .chart
            .result
            .and_then(|mut v| v.pop())
            .and_then(|r| r.meta)
            .ok_or_else(|| DomainError::NotFound(format!("Cotação não encontrada para {symbol}")))?;

        Ok(AssetQuote {
            ticker: ticker.clone(),
            name: meta.short_name.or(meta.long_name),
            price: meta.regular_market_price.unwrap_or(0.0),
            previous_close: meta.chart_previous_close,
            currency: meta.currency.unwrap_or_else(|| "BRL".into()),
        })
    }
}
