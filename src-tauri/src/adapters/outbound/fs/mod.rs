use std::path::PathBuf;

use base64::engine::general_purpose::STANDARD;
use base64::Engine;

use crate::domain::error::DomainError;
use crate::ports::snapshot_storage_port::SnapshotStoragePort;

pub struct LocalFsSnapshotStorageAdapter {
    base_dir: PathBuf,
}

impl LocalFsSnapshotStorageAdapter {
    pub fn new(base_dir: PathBuf) -> Result<Self, DomainError> {
        std::fs::create_dir_all(&base_dir)
            .map_err(|e| DomainError::Storage(format!("Falha ao criar pasta de snapshots: {e}")))?;
        Ok(Self { base_dir })
    }
}

impl SnapshotStoragePort for LocalFsSnapshotStorageAdapter {
    fn save_png(&self, filename_stem: &str, png_base64: &str) -> Result<String, DomainError> {
        let stripped = png_base64
            .strip_prefix("data:image/png;base64,")
            .unwrap_or(png_base64);
        let bytes = STANDARD
            .decode(stripped.trim())
            .map_err(|e| DomainError::Storage(format!("Base64 PNG inválido: {e}")))?;
        let filename = format!("{filename_stem}.png");
        let full_path = self.base_dir.join(&filename);
        std::fs::write(&full_path, bytes)
            .map_err(|e| DomainError::Storage(format!("Falha ao salvar PNG: {e}")))?;
        Ok(filename)
    }

    fn load_png_base64(&self, relative_or_path: &str) -> Result<Option<String>, DomainError> {
        let path = self.base_dir.join(relative_or_path);
        if !path.exists() {
            return Ok(None);
        }
        let bytes = std::fs::read(&path)
            .map_err(|e| DomainError::Storage(format!("Falha ao ler PNG: {e}")))?;
        Ok(Some(format!("data:image/png;base64,{}", STANDARD.encode(bytes))))
    }

    fn delete_png(&self, relative_or_path: &str) -> Result<(), DomainError> {
        let path = self.base_dir.join(relative_or_path);
        if path.exists() {
            std::fs::remove_file(path)
                .map_err(|e| DomainError::Storage(format!("Falha ao remover PNG: {e}")))?;
        }
        Ok(())
    }
}
