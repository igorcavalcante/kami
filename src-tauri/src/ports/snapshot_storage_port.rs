use crate::domain::error::DomainError;

/// Port de saída para armazenamento de capturas PNG dos snapshots.
pub trait SnapshotStoragePort: Send + Sync {
    fn save_png(&self, filename_stem: &str, png_base64: &str) -> Result<String, DomainError>;
    fn load_png_base64(&self, relative_or_path: &str) -> Result<Option<String>, DomainError>;
    fn delete_png(&self, relative_or_path: &str) -> Result<(), DomainError>;
}
