use std::fs;
use std::io::Write;
use std::path::{Path, PathBuf};

use serde::de::DeserializeOwned;
use serde::Serialize;
use thiserror::Error;

use crate::models::{CleanupHistoryEntry, UserSettings, MAX_HISTORY_ENTRIES};

const APP_DATA_DIR_NAME: &str = "LegaEuy";
const SETTINGS_FILE_NAME: &str = "settings.json";
const HISTORY_FILE_NAME: &str = "history.json";

#[derive(Debug, Error)]
pub enum StoreError {
    #[error("Unable to determine the user's local app data directory.")]
    MissingAppDataDir,
    #[error("Failed to access local storage file: {0}")]
    Io(#[from] std::io::Error),
    #[error("Failed to read or write local JSON data: {0}")]
    Json(#[from] serde_json::Error),
}

/// Manages atomic JSON persistence for LegaEuy settings and cleanup history.
#[derive(Debug, Clone)]
pub struct LocalStore {
    base_dir: PathBuf,
}

impl LocalStore {
    /// Creates a store rooted at `%LocalAppData%\LegaEuy`.
    pub fn from_system_default() -> Result<Self, StoreError> {
        let local_app_data = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .ok_or(StoreError::MissingAppDataDir)?;

        Ok(Self::with_base_dir(local_app_data.join(APP_DATA_DIR_NAME)))
    }

    /// Creates a store rooted at a specific directory (useful for isolated tests).
    pub fn with_base_dir(base_dir: PathBuf) -> Self {
        Self { base_dir }
    }

    pub fn base_dir(&self) -> &Path {
        &self.base_dir
    }

    pub fn load_settings(&self) -> Result<UserSettings, StoreError> {
        let path = self.base_dir.join(SETTINGS_FILE_NAME);
        if !path.exists() {
            return Ok(UserSettings::default());
        }

        read_json(&path)
    }

    pub fn save_settings(&self, settings: &UserSettings) -> Result<(), StoreError> {
        let path = self.base_dir.join(SETTINGS_FILE_NAME);
        write_json_atomic(&path, settings)
    }

    pub fn load_history(&self) -> Result<Vec<CleanupHistoryEntry>, StoreError> {
        let path = self.base_dir.join(HISTORY_FILE_NAME);
        if !path.exists() {
            return Ok(Vec::new());
        }

        read_json(&path)
    }

    /// Prepends a new history entry and trims the list to `MAX_HISTORY_ENTRIES`.
    pub fn append_history(
        &self,
        entry: CleanupHistoryEntry,
    ) -> Result<Vec<CleanupHistoryEntry>, StoreError> {
        let mut entries = self.load_history()?;
        entries.insert(0, entry);
        entries.truncate(MAX_HISTORY_ENTRIES);

        let path = self.base_dir.join(HISTORY_FILE_NAME);
        write_json_atomic(&path, &entries)?;
        Ok(entries)
    }

    /// Removes all saved cleanup history entries by atomically writing an empty JSON array.
    pub fn clear_history(&self) -> Result<(), StoreError> {
        let path = self.base_dir.join(HISTORY_FILE_NAME);
        let empty: Vec<CleanupHistoryEntry> = Vec::new();
        write_json_atomic(&path, &empty)
    }
}

fn read_json<T: DeserializeOwned>(path: &Path) -> Result<T, StoreError> {
    let raw = fs::read_to_string(path)?;
    let parsed = serde_json::from_str(&raw)?;
    Ok(parsed)
}

/// Writes JSON to a `.tmp` sibling file, flushes it to disk, then renames it atomically.
fn write_json_atomic<T: Serialize>(target: &Path, value: &T) -> Result<(), StoreError> {
    if let Some(parent) = target.parent() {
        fs::create_dir_all(parent)?;
    }

    let tmp_name = format!(
        "{}.{}.tmp",
        target
            .file_name()
            .and_then(|name| name.to_str())
            .unwrap_or("data"),
        uuid::Uuid::new_v4()
    );
    let tmp_path = target.with_file_name(tmp_name);

    let payload = serde_json::to_vec_pretty(value)?;
    {
        let mut file = fs::File::create(&tmp_path)?;
        file.write_all(&payload)?;
        file.sync_all()?;
    }

    if let Err(err) = fs::rename(&tmp_path, target) {
        let _ = fs::remove_file(&tmp_path);
        return Err(StoreError::Io(err));
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use tempfile::TempDir;

    use super::*;
    use crate::models::{DeleteMode, ThemeMode};

    #[test]
    fn load_settings_returns_defaults_when_file_missing() {
        let dir = TempDir::new().expect("create temp dir");
        let store = LocalStore::with_base_dir(dir.path().to_path_buf());

        let settings = store.load_settings().expect("load default settings");
        assert_eq!(settings, UserSettings::default());
    }

    #[test]
    fn save_and_overwrite_settings_atomically() {
        let dir = TempDir::new().expect("create temp dir");
        let store = LocalStore::with_base_dir(dir.path().to_path_buf());

        let first = UserSettings {
            theme: ThemeMode::CleanAiryLight,
            language: crate::models::LanguageMode::Id,
            min_large_file_bytes: 52_428_800,
            min_duplicate_bytes: 1_048_576,
            excluded_paths: vec![r"D:\Skripsi".to_string()],
        };
        store.save_settings(&first).expect("save first settings");
        assert_eq!(store.load_settings().expect("read first"), first);

        let second = UserSettings {
            theme: ThemeMode::DarkLiquidGlass,
            language: crate::models::LanguageMode::En,
            min_large_file_bytes: 524_288_000,
            min_duplicate_bytes: 65_536,
            excluded_paths: Vec::new(),
        };
        store.save_settings(&second).expect("overwrite settings");
        assert_eq!(store.load_settings().expect("read second"), second);

        // Make sure no leftover .tmp files remain in the store directory.
        let tmp_count = fs::read_dir(dir.path())
            .expect("list dir")
            .filter_map(|e| e.ok())
            .filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("tmp"))
            .count();
        assert_eq!(tmp_count, 0);
    }

    #[test]
    fn append_history_keeps_newest_first_and_caps_at_100() {
        let dir = TempDir::new().expect("create temp dir");
        let store = LocalStore::with_base_dir(dir.path().to_path_buf());

        for idx in 0..105 {
            let entry = CleanupHistoryEntry {
                id: format!("entry-{idx}"),
                timestamp_unix_sec: 1_700_000_000 + idx as u64,
                mode: DeleteMode::RecycleBin,
                succeeded_count: idx,
                reclaimed_bytes: (idx as u64) * 1024,
                skipped_count: 0,
                category_breakdown: Default::default(),
            };
            store.append_history(entry).expect("append history entry");
        }

        let history = store.load_history().expect("load history");
        assert_eq!(history.len(), MAX_HISTORY_ENTRIES);
        assert_eq!(history[0].id, "entry-104");
        assert_eq!(history[99].id, "entry-5");
    }

    #[test]
    fn clear_history_empties_file_atomically_and_reads_legacy_entries() {
        let dir = TempDir::new().expect("create temp dir");
        let store = LocalStore::with_base_dir(dir.path().to_path_buf());

        let legacy_json = r#"[{"id":"old-1","timestampUnixSec":1700000000,"mode":"recycleBin","succeededCount":2,"reclaimedBytes":2048,"skippedCount":0}]"#;
        fs::write(dir.path().join(HISTORY_FILE_NAME), legacy_json).expect("write legacy history");
        let loaded = store.load_history().expect("load legacy history");
        assert_eq!(loaded.len(), 1);
        assert_eq!(loaded[0].id, "old-1");

        store.clear_history().expect("clear history");
        assert!(store.load_history().expect("reload history").is_empty());

        let tmp_count = fs::read_dir(dir.path())
            .expect("list dir")
            .filter_map(|e| e.ok())
            .filter(|e| e.path().extension().and_then(|s| s.to_str()) == Some("tmp"))
            .count();
        assert_eq!(tmp_count, 0);
    }
}
