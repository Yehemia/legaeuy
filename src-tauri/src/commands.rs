use std::path::Path;
use std::process::Command;
use std::sync::{Arc, Mutex};

use sysinfo::Disks;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::classifier::app_registry::AppIndex;
use crate::classifier::rules::ClassificationEnv;
use crate::cleaner::{
    collect_running_process_names, execute_guarded_cleanup, WindowsDeleteBackend,
};
use crate::models::{
    CleanupHistoryEntry, DeleteBatchResult, DeleteRequest, DriveInfo, ScanCancelledEvent,
    ScanErrorEvent, StartScanRequest, StartScanResponse, UserSettings,
};
use crate::scanner::junk::JunkScanOptions;
use crate::scanner::{collect_active_process_paths, execute_scan, ScanSessionCache};
use crate::storage::local_store::LocalStore;

pub const EVENT_SCAN_PROGRESS: &str = "scan://progress";
pub const EVENT_SCAN_COMPLETED: &str = "scan://completed";
pub const EVENT_SCAN_CANCELLED: &str = "scan://cancelled";
pub const EVENT_SCAN_ERROR: &str = "scan://error";
pub const EVENT_CLEANUP_PROGRESS: &str = "cleanup://progress";

/// Shared backend state registered with Tauri.
pub struct AppState {
    pub store: LocalStore,
    pub scan_cache: Arc<Mutex<ScanSessionCache>>,
}

impl AppState {
    pub fn new(store: LocalStore) -> Self {
        Self {
            store,
            scan_cache: Arc::new(Mutex::new(ScanSessionCache::default())),
        }
    }
}

/// 1. Lists mounted local drives and their storage usage.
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

/// 2. Starts an asynchronous scan on a background worker thread and streams events.
#[tauri::command]
pub fn start_scan(
    request: StartScanRequest,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<StartScanResponse, String> {
    let (scan_id, cancel_token) = {
        let mut cache = state
            .scan_cache
            .lock()
            .map_err(|_| "Gagal mengunci status pemindaian.".to_string())?;
        cache.begin_scan()?
    };

    let scan_cache = Arc::clone(&state.scan_cache);
    let scan_id_bg = scan_id.clone();

    std::thread::spawn(move || {
        let env = ClassificationEnv::from_system();
        let app_index = AppIndex::load_from_windows();
        let active_processes = collect_active_process_paths();
        let target_label = request.target_path.clone().unwrap_or_default();

        let result = execute_scan(
            &scan_id_bg,
            &request,
            &env,
            &app_index,
            &active_processes,
            JunkScanOptions::default(),
            &cancel_token,
            |progress| {
                let _ = app.emit(EVENT_SCAN_PROGRESS, progress);
            },
        );

        match result {
            Ok(Some(payload)) => {
                if let Ok(mut cache) = scan_cache.lock() {
                    cache.finish_scan(&scan_id_bg, payload.clone());
                }
                let _ = app.emit(EVENT_SCAN_COMPLETED, payload);
            }
            Ok(None) => {
                if let Ok(mut cache) = scan_cache.lock() {
                    cache.abort_scan(&scan_id_bg);
                }
                let _ = app.emit(
                    EVENT_SCAN_CANCELLED,
                    ScanCancelledEvent {
                        scan_id: scan_id_bg,
                    },
                );
            }
            Err(message) => {
                if let Ok(mut cache) = scan_cache.lock() {
                    cache.abort_scan(&scan_id_bg);
                }
                let _ = app.emit(
                    EVENT_SCAN_ERROR,
                    ScanErrorEvent {
                        scan_id: scan_id_bg,
                        target_path: target_label,
                        message,
                    },
                );
            }
        }
    });

    Ok(StartScanResponse { scan_id })
}

/// 3. Cancels the currently active scan cleanly via its atomic token.
#[tauri::command]
pub fn cancel_scan(scan_id: String, state: State<'_, AppState>) -> Result<(), String> {
    let mut cache = state
        .scan_cache
        .lock()
        .map_err(|_| "Gagal mengunci status pemindaian.".to_string())?;
    cache.cancel_scan(&scan_id)
}

/// 4. Re-validates all 4 backend safety gates, executes deletion off the UI thread,
///    prunes deleted IDs from the cache, and persists cleanup history atomically.
#[tauri::command]
pub async fn execute_cleanup(
    request: DeleteRequest,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<DeleteBatchResult, String> {
    let session = {
        let cache = state
            .scan_cache
            .lock()
            .map_err(|_| "Gagal membaca cache hasil pemindaian.".to_string())?;
        cache
            .get_session(&request.scan_id)
            .cloned()
            .ok_or_else(|| {
                "Hasil pemindaian tidak ditemukan atau sudah kedaluwarsa. Jalankan scan ulang."
                    .to_string()
            })?
    };

    let scan_cache = Arc::clone(&state.scan_cache);
    let store = state.store.clone();
    let app_clone = app.clone();

    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let env = ClassificationEnv::from_system();
        let running = collect_running_process_names();
        let backend = WindowsDeleteBackend;

        execute_guarded_cleanup(&request, &session, &env, &running, &backend, |progress| {
            let _ = app_clone.emit(EVENT_CLEANUP_PROGRESS, progress);
        })
        .map(|out| (request.scan_id, out))
    })
    .await
    .map_err(|e| format!("Gagal menjalankan proses pembersihan: {e}"))??;

    let (scan_id, outcome) = outcome;

    if let Ok(mut cache) = scan_cache.lock() {
        cache.remove_deleted_items(&scan_id, &outcome.succeeded_ids);
    }

    if outcome.batch_result.succeeded_count > 0 || !outcome.batch_result.skipped_items.is_empty() {
        let history_entry = CleanupHistoryEntry {
            id: Uuid::new_v4().to_string(),
            timestamp_unix_sec: outcome.batch_result.timestamp_unix_sec,
            mode: outcome.batch_result.mode,
            succeeded_count: outcome.batch_result.succeeded_count,
            reclaimed_bytes: outcome.batch_result.reclaimed_bytes,
            skipped_count: outcome.batch_result.skipped_items.len(),
        };
        let _ = store.append_history(history_entry);
    }

    Ok(outcome.batch_result)
}

/// 5. Opens Windows File Explorer highlighting the selected file or folder.
#[tauri::command]
pub fn open_in_explorer(path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Jalur berkas kosong.".to_string());
    }
    let target = Path::new(trimmed);
    if !target.exists() {
        return Err("Berkas atau folder sudah tidak ditemukan di disk.".to_string());
    }

    #[cfg(windows)]
    {
        Command::new("explorer.exe")
            .arg(format!("/select,{}", target.display()))
            .spawn()
            .map_err(|e| format!("Gagal membuka File Explorer: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Perintah buka di Explorer hanya tersedia di Windows.".to_string())
    }
}

/// 6. Opens Windows Installed Apps settings (`ms-settings:appsfeatures`) safely.
#[tauri::command]
pub fn open_windows_uninstall(app_name: Option<String>) -> Result<(), String> {
    let _ = app_name;
    #[cfg(windows)]
    {
        Command::new("cmd")
            .args(["/C", "start", "", "ms-settings:appsfeatures"])
            .spawn()
            .map_err(|e| format!("Gagal membuka Pengaturan Aplikasi Windows: {e}"))?;
        Ok(())
    }
    #[cfg(not(windows))]
    {
        Err("Pengaturan Uninstall Windows hanya tersedia di Windows.".to_string())
    }
}

/// 7. Returns up to 100 recent cleanup history entries.
#[tauri::command]
pub fn get_cleanup_history(
    state: State<'_, AppState>,
) -> Result<Vec<CleanupHistoryEntry>, String> {
    state.store.load_history().map_err(|err| err.to_string())
}

/// 8. Reads user settings from `%LocalAppData%\LegaEuy\settings.json`.
#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<UserSettings, String> {
    state.store.load_settings().map_err(|err| err.to_string())
}

/// 9. Saves updated user settings atomically and syncs native window theme.
#[tauri::command]
pub fn update_settings(
    settings: UserSettings,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UserSettings, String> {
    state
        .store
        .save_settings(&settings)
        .map_err(|err| err.to_string())?;
    if let Some(window) = app.get_webview_window("main") {
        crate::apply_native_window_theme(&window, settings.theme);
    }
    Ok(settings)
}
