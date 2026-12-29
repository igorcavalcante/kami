use std::fmt;
use std::str::FromStr;

use serde::{Deserialize, Serialize};

use crate::domain::error::DomainError;

/// Value Object representando um ticker válido da B3 (sem sufixo `.SA`).
#[derive(Debug, Clone, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[serde(try_from = "String", into = "String")]
pub struct B3Ticker(String);

impl B3Ticker {
    pub fn new(raw: impl AsRef<str>) -> Result<Self, DomainError> {
        let mut s = raw.as_ref().trim().to_uppercase();
        if let Some(stripped) = s.strip_suffix(".SA") {
            s = stripped.to_string();
        }
        // Formato B3 típico: 4 letras + 1-2 dígitos (ex.: PETR4, HGLG11, BOVA11, AAPL34),
        // aceitando sufixo 'F' fracionário removido na normalização para análise.
        if s.len() >= 6 && s.ends_with('F') {
            let base = &s[..s.len() - 1];
            if Self::is_valid_core(base) {
                s = base.to_string();
            }
        }
        if !Self::is_valid_core(&s) {
            return Err(DomainError::InvalidTicker(raw.as_ref().to_string()));
        }
        Ok(Self(s))
    }

    fn is_valid_core(s: &str) -> bool {
        let bytes = s.as_bytes();
        if bytes.len() < 5 || bytes.len() > 6 {
            return false;
        }
        let prefix_ok = bytes[..4].iter().all(|b| b.is_ascii_uppercase());
        let suffix_ok = bytes[4..].iter().all(|b| b.is_ascii_digit());
        prefix_ok && suffix_ok
    }

    pub fn as_str(&self) -> &str {
        &self.0
    }
}

impl fmt::Display for B3Ticker {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

impl FromStr for B3Ticker {
    type Err = DomainError;
    fn from_str(s: &str) -> Result<Self, Self::Err> {
        Self::new(s)
    }
}

impl TryFrom<String> for B3Ticker {
    type Error = DomainError;
    fn try_from(value: String) -> Result<Self, Self::Error> {
        Self::new(value)
    }
}

impl From<B3Ticker> for String {
    fn from(value: B3Ticker) -> Self {
        value.0
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_valid_b3_tickers() {
        assert_eq!(B3Ticker::new("petr4").unwrap().as_str(), "PETR4");
        assert_eq!(B3Ticker::new("  vale3.sa ").unwrap().as_str(), "VALE3");
        assert_eq!(B3Ticker::new("HGLG11").unwrap().as_str(), "HGLG11");
        assert_eq!(B3Ticker::new("BOVA11").unwrap().as_str(), "BOVA11");
        assert_eq!(B3Ticker::new("ITUB4F").unwrap().as_str(), "ITUB4");
        assert_eq!(B3Ticker::new("AAPL34").unwrap().as_str(), "AAPL34");
    }

    #[test]
    fn rejects_invalid_tickers() {
        assert!(B3Ticker::new("").is_err());
        assert!(B3Ticker::new("AAPL").is_err());
        assert!(B3Ticker::new("12345").is_err());
        assert!(B3Ticker::new("PETR456").is_err());
    }
}
