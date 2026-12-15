use std::sync::Mutex;

use sysinfo::Disks;
use tauri::State;

use crate::models::{CleanupHistoryEntry, DriveInfo, UserSettings};
use crate::scanner::ScanSessionCache;
use crate::storage::local_store::LocalStore;

/// Shared backend state registered with Tauri.
pub struct AppState {
    pub store: LocalStore,
    pub scan_cache: Mutex<ScanSessionCache>,
}

impl AppState {
    pub fn new(store: LocalStore) -> Self {
        Self {
            store,
            scan_cache: Mutex::new(ScanSessionCache::default()),
        }
    }
}

/// Lists mounted local drives and their storage usage.
#[tauri::command]
pub fn get_drives_overview() -> Result<Vec<DriveInfo>, String> {
    let disks = Disks::new_with_refreshed_list();
    let mut drives: Vec<DriveInfo> = disks
        .list()
        .iter()
        .map(|disk| {
            let total_bytes = disk.total_space();
            let available_bytes = disk.available_space();
            let used_bytes = total_bytes.saturating_sub(available_bytes);

            DriveInfo {
                mount_point: disk.mount_point().to_string_lossy().into_owned(),
                label: disk.name().to_string_lossy().into_owned(),
                total_bytes,
                available_bytes,
                used_bytes,
                file_system: disk.file_system().to_string_lossy().into_owned(),
                is_removable: disk.is_removable(),
            }
        })
        .collect();

    drives.sort_by(|a, b| a.mount_point.cmp(&b.mount_point));
    Ok(drives)
}

#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<UserSettings, String> {
    state.store.load_settings().map_err(|err| err.to_string())
}

#[tauri::command]
pub fn update_settings(
    settings: UserSettings,
    state: State<'_, AppState>,
) -> Result<UserSettings, String> {
    state
        .store
        .save_settings(&settings)
        .map_err(|err| err.to_string())?;
    Ok(settings)
}

#[tauri::command]
pub fn get_cleanup_history(
    state: State<'_, AppState>,
) -> Result<Vec<CleanupHistoryEntry>, String> {
    state.store.load_history().map_err(|err| err.to_string())
}
