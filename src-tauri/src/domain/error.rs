use thiserror::Error;

#[derive(Debug, Error)]
pub enum DomainError {
    #[error("Ticker B3 inválido: '{0}'. Use o formato ex.: PETR4, VALE3, HGLG11, BOVA11.")]
    InvalidTicker(String),

    #[error("Entidade não encontrada: {0}")]
    NotFound(String),

    #[error("Entrada inválida: {0}")]
    Validation(String),

    #[error("Erro de fonte de dados externa: {0}")]
    MarketData(String),

    #[error("Erro de persistência: {0}")]
    Persistence(String),

    #[error("Erro de armazenamento de snapshot: {0}")]
    Storage(String),

    #[error("Conflito de estado: {0}")]
    Conflict(String),
}
