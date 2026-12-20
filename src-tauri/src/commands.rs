use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::{Arc, Mutex};

use sysinfo::Disks;
use tauri::{AppHandle, Emitter, Manager, State};
use uuid::Uuid;

use crate::classifier::app_registry::AppIndex;
use crate::classifier::rules::ClassificationEnv;
use crate::cleaner::{
    collect_running_process_names, execute_guarded_cleanup_with_exclusions, WindowsDeleteBackend,
};
use crate::models::{
    CleanupHistoryEntry, DeleteBatchResult, DeleteRequest, DriveInfo, FolderChildrenPayload,
    GetFolderChildrenRequest, ScanCancelledEvent, ScanErrorEvent, ScanMode, StartScanRequest,
    StartScanResponse, UserSettings,
};
use crate::scanner::folder_tree::DEFAULT_FOLDER_CHILDREN_LIMIT;
use crate::scanner::junk::JunkScanOptions;
use crate::scanner::walker::normalize_path_key;
use crate::scanner::{
    collect_active_process_paths, execute_scan_with_tree_and_exclusions, ScanSessionCache,
};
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
    let user_excluded_roots: Vec<PathBuf> = state
        .store
        .load_settings()
        .ok()
        .and_then(|s| sanitize_excluded_paths(&s.excluded_paths).ok())
        .unwrap_or_default()
        .into_iter()
        .map(PathBuf::from)
        .collect();

    std::thread::spawn(move || {
        use std::sync::atomic::Ordering;

        let emit_cancelled = || {
            if let Ok(mut cache) = scan_cache.lock() {
                cache.abort_scan(&scan_id_bg);
            }
            let _ = app.emit(
                EVENT_SCAN_CANCELLED,
                ScanCancelledEvent {
                    scan_id: scan_id_bg.clone(),
                },
            );
        };

        if cancel_token.load(Ordering::Acquire) {
            emit_cancelled();
            return;
        }

        let env = ClassificationEnv::from_system();
        let app_index = AppIndex::load_from_windows();
        if cancel_token.load(Ordering::Acquire) {
            emit_cancelled();
            return;
        }

        let active_processes = collect_active_process_paths();
        if cancel_token.load(Ordering::Acquire) {
            emit_cancelled();
            return;
        }

        let target_label = request.target_path.clone().unwrap_or_default();
        let drive_used_bytes = if request.mode == ScanMode::DeepDrive {
            lookup_drive_used_bytes(request.target_path.as_deref())
        } else {
            None
        };

        let result = execute_scan_with_tree_and_exclusions(
            &scan_id_bg,
            &request,
            &env,
            &app_index,
            &active_processes,
            JunkScanOptions::default(),
            drive_used_bytes,
            &user_excluded_roots,
            &cancel_token,
            |progress| {
                if !cancel_token.load(Ordering::Acquire) {
                    let _ = app.emit(EVENT_SCAN_PROGRESS, progress);
                }
            },
        );

        match result {
            Ok(Some(outcome)) => {
                if cancel_token.load(Ordering::Acquire) {
                    emit_cancelled();
                    return;
                }
                let payload = outcome.payload.clone();
                if let Ok(mut cache) = scan_cache.lock() {
                    cache.finish_scan_with_context(
                        &scan_id_bg,
                        outcome,
                        active_processes,
                        env,
                        app_index,
                    );
                }
                let _ = app.emit(EVENT_SCAN_COMPLETED, payload);
            }
            Ok(None) => {
                emit_cancelled();
            }
            Err(message) => {
                if cancel_token.load(Ordering::Acquire) {
                    emit_cancelled();
                    return;
                }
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

fn normalize_drive_mount_key(raw: &str) -> String {
    let key = normalize_path_key(Path::new(raw.trim()));
    if key.len() == 2 && key.as_bytes()[0].is_ascii_alphabetic() && key.as_bytes()[1] == b':' {
        format!("{key}\\")
    } else {
        key
    }
}

fn lookup_drive_used_bytes(target_path: Option<&str>) -> Option<u64> {
    let raw = target_path?.trim();
    if raw.is_empty() {
        return None;
    }
    let target_key = normalize_drive_mount_key(raw);
    let disks = Disks::new_with_refreshed_list();
    disks.list().iter().find_map(|disk| {
        let mount_key = normalize_drive_mount_key(&disk.mount_point().to_string_lossy());
        if mount_key == target_key {
            Some(disk.total_space().saturating_sub(disk.available_space()))
        } else {
            None
        }
    })
}

/// Returns paginated direct children of a folder node inside the active scan's FolderTreeStore.
#[tauri::command]
pub fn get_folder_children(
    request: GetFolderChildrenRequest,
    state: State<'_, AppState>,
) -> Result<FolderChildrenPayload, String> {
    let cache = state
        .scan_cache
        .lock()
        .map_err(|_| "Gagal membaca cache hasil pemindaian.".to_string())?;
    let session = cache
        .get_session(&request.scan_id)
        .ok_or_else(|| {
            "Hasil pemindaian tidak ditemukan atau sudah kedaluwarsa. Jalankan scan ulang."
                .to_string()
        })?;
    let tree = session.folder_tree.as_ref().ok_or_else(|| {
        "Peta folder belum tersedia untuk sesi pemindaian ini.".to_string()
    })?;

    let env_fallback;
    let env = match session.classification_env.as_ref() {
        Some(cached_env) => cached_env,
        None => {
            env_fallback = ClassificationEnv::from_system();
            &env_fallback
        }
    };
    let app_index_fallback;
    let app_index = match session.app_index.as_ref() {
        Some(cached_apps) => cached_apps,
        None => {
            app_index_fallback = AppIndex::load_from_windows();
            &app_index_fallback
        }
    };

    let offset = request.offset.unwrap_or(0);
    let limit = request
        .limit
        .unwrap_or(DEFAULT_FOLDER_CHILDREN_LIMIT)
        .clamp(1, 1000);
    tree.get_children(
        &request.node_id,
        offset,
        limit,
        env,
        app_index,
        &session.active_process_paths,
    )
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

    let store_for_cleanup = store.clone();
    let outcome = tauri::async_runtime::spawn_blocking(move || {
        let env = ClassificationEnv::from_system();
        let app_index = AppIndex::load_from_windows();
        let running = collect_running_process_names();
        let user_excluded_roots: Vec<PathBuf> = store_for_cleanup
            .load_settings()
            .ok()
            .and_then(|s| sanitize_excluded_paths(&s.excluded_paths).ok())
            .unwrap_or_default()
            .into_iter()
            .map(PathBuf::from)
            .collect();
        let backend = WindowsDeleteBackend;

        execute_guarded_cleanup_with_exclusions(
            &request,
            &session,
            &env,
            &app_index,
            &running,
            &user_excluded_roots,
            &backend,
            |progress| {
                let _ = app_clone.emit(EVENT_CLEANUP_PROGRESS, progress);
            },
        )
        .map(|out| (request.scan_id, out))
    })
    .await
    .map_err(|e| format!("Gagal menjalankan proses pembersihan: {e}"))??;

    let (scan_id, outcome) = outcome;

    if let Ok(mut cache) = scan_cache.lock() {
        cache.remove_deleted_items(&scan_id, &outcome.succeeded_ids, &outcome.deleted_paths);
    }

    if outcome.batch_result.succeeded_count > 0 || !outcome.batch_result.skipped_items.is_empty() {
        let history_entry = CleanupHistoryEntry {
            id: Uuid::new_v4().to_string(),
            timestamp_unix_sec: outcome.batch_result.timestamp_unix_sec,
            mode: outcome.batch_result.mode,
            succeeded_count: outcome.batch_result.succeeded_count,
            reclaimed_bytes: outcome.batch_result.reclaimed_bytes,
            skipped_count: outcome.batch_result.skipped_items.len(),
            category_breakdown: outcome.batch_result.category_breakdown.clone(),
        };
        let _ = store.append_history(history_entry);
    }

    Ok(outcome.batch_result)
}

/// Normalizes Windows paths from scan items or frontend inputs so Shell APIs and
/// `explorer.exe` receive clean backslash-separated paths without `\\?\` prefixes.
fn normalize_windows_explorer_path(raw: &str) -> String {
    let slash_fixed = raw.trim().replace('/', "\\");
    let without_verbatim = slash_fixed
        .strip_prefix(r"\\?\")
        .unwrap_or(&slash_fixed)
        .to_string();
    if without_verbatim.len() > 3 && without_verbatim.ends_with('\\') {
        without_verbatim.trim_end_matches('\\').to_string()
    } else {
        without_verbatim
    }
}

#[cfg(windows)]
fn build_explorer_select_raw_arg(normalized_path: &str) -> String {
    format!("/select,\"{normalized_path}\"")
}

#[cfg(windows)]
struct PidlGuard(*mut windows::Win32::UI::Shell::Common::ITEMIDLIST);

#[cfg(windows)]
impl Drop for PidlGuard {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: `self.0` was allocated by `ILCreateFromPathW` and has not been freed yet.
            unsafe {
                windows::Win32::UI::Shell::ILFree(Some(self.0.cast_const()));
            }
        }
    }
}

#[cfg(windows)]
fn open_in_explorer_shell(normalized_path: &str) -> Result<(), String> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
    use windows::Win32::UI::Shell::{
        ILCreateFromPathW, ILFindLastID, SHOpenFolderAndSelectItems,
    };

    struct ComGuard;
    impl Drop for ComGuard {
        fn drop(&mut self) {
            // SAFETY: Matches a successful `CoInitializeEx` call on this dedicated STA thread.
            unsafe { CoUninitialize() };
        }
    }

    // SAFETY: Dedicated STA thread created solely for this Shell call.
    unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok() }
        .map_err(|e| format!("Gagal menginisialisasi COM STA: {e}"))?;
    let _com = ComGuard;

    let to_wide = |p: &Path| -> Vec<u16> {
        p.as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect()
    };

    let target = Path::new(normalized_path);
    let wide_target = to_wide(target);

    // SAFETY: `wide_target` is null-terminated UTF-16 alive for `ILCreateFromPathW`.
    let item_pidl = PidlGuard(unsafe { ILCreateFromPathW(PCWSTR(wide_target.as_ptr())) });
    if item_pidl.0.is_null() {
        return Err("Gagal membentuk PIDL target untuk File Explorer.".to_string());
    }

    if let Some(parent) = target.parent().filter(|p| !p.as_os_str().is_empty()) {
        let wide_parent = to_wide(parent);
        // SAFETY: `wide_parent` is null-terminated UTF-16 alive for `ILCreateFromPathW`.
        let parent_pidl = PidlGuard(unsafe { ILCreateFromPathW(PCWSTR(wide_parent.as_ptr())) });
        if !parent_pidl.0.is_null() {
            // SAFETY: `item_pidl.0` is a valid full ITEMIDLIST allocated by `ILCreateFromPathW`;
            // `ILFindLastID` returns a non-owning pointer to its final child segment.
            let child_pidl = unsafe { ILFindLastID(item_pidl.0.cast_const()) };
            if !child_pidl.is_null() {
                let children = [child_pidl.cast_const()];
                // SAFETY: Both `parent_pidl.0` and `children` point to valid ITEMIDLISTs on an STA thread.
                return unsafe {
                    SHOpenFolderAndSelectItems(
                        parent_pidl.0.cast_const(),
                        Some(&children),
                        0,
                    )
                }
                .map_err(|e| format!("SHOpenFolderAndSelectItems gagal: {e}"));
            }
        }
    }

    // Drive root or path without parent: open folder directly.
    // SAFETY: `item_pidl.0` is a valid ITEMIDLIST and `cidl` is None (0).
    unsafe { SHOpenFolderAndSelectItems(item_pidl.0.cast_const(), None, 0) }
        .map_err(|e| format!("SHOpenFolderAndSelectItems gagal: {e}"))
}

/// 5. Opens Windows File Explorer highlighting the selected file or folder.
#[tauri::command]
pub fn open_in_explorer(path: String) -> Result<(), String> {
    let trimmed = path.trim();
    if trimmed.is_empty() {
        return Err("Jalur berkas kosong.".to_string());
    }

    let normalized = normalize_windows_explorer_path(trimmed);
    let target = Path::new(&normalized);
    if !target.exists() {
        return Err("Berkas atau folder sudah tidak ditemukan di disk.".to_string());
    }

    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;

        let path_owned = normalized.clone();
        let shell_result = std::thread::spawn(move || open_in_explorer_shell(&path_owned))
            .join()
            .map_err(|_| "Thread pembuka File Explorer berhenti tidak terduga.".to_string())?;

        if shell_result.is_ok() {
            return Ok(());
        }

        Command::new("explorer.exe")
            .raw_arg(build_explorer_select_raw_arg(&normalized))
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

/// Normalizes and deduplicates user-supplied exclusion paths, rejecting bare drive roots
/// so a user cannot accidentally disable scanning an entire drive.
pub fn sanitize_excluded_paths(raw: &[String]) -> Result<Vec<String>, String> {
    let mut cleaned = Vec::new();
    let mut seen_keys = HashSet::new();

    for entry in raw {
        let normalized = normalize_windows_explorer_path(entry);
        if normalized.is_empty() {
            continue;
        }

        let bytes = normalized.as_bytes();
        let is_bare_drive = (bytes.len() == 2 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':')
            || (bytes.len() == 3
                && bytes[0].is_ascii_alphabetic()
                && bytes[1] == b':'
                && bytes[2] == b'\\');
        if is_bare_drive {
            return Err(format!(
                "Root drive '{}' tidak dapat dikecualikan. Pilih folder atau berkas spesifik di dalamnya.",
                normalized
            ));
        }

        let key = normalize_path_key(Path::new(&normalized));
        if seen_keys.insert(key) {
            cleaned.push(normalized);
        }
    }

    Ok(cleaned)
}

/// 7. Returns up to 100 recent cleanup history entries.
#[tauri::command]
pub fn get_cleanup_history(
    state: State<'_, AppState>,
) -> Result<Vec<CleanupHistoryEntry>, String> {
    state.store.load_history().map_err(|err| err.to_string())
}

/// 7b. Clears all saved cleanup history entries from `%LocalAppData%\LegaEuy\history.json`.
#[tauri::command]
pub fn clear_cleanup_history(state: State<'_, AppState>) -> Result<(), String> {
    state.store.clear_history().map_err(|err| err.to_string())
}

/// 8. Reads user settings from `%LocalAppData%\LegaEuy\settings.json`.
#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> Result<UserSettings, String> {
    state.store.load_settings().map_err(|err| err.to_string())
}

/// 9. Saves updated user settings atomically and syncs native window theme.
#[tauri::command]
pub fn update_settings(
    mut settings: UserSettings,
    app: AppHandle,
    state: State<'_, AppState>,
) -> Result<UserSettings, String> {
    settings.excluded_paths = sanitize_excluded_paths(&settings.excluded_paths)?;
    state
        .store
        .save_settings(&settings)
        .map_err(|err| err.to_string())?;
    if let Some(window) = app.get_webview_window("main") {
        crate::apply_native_window_theme(&window, settings.theme);
    }
    Ok(settings)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn normalizes_windows_explorer_paths_cleanly() {
        assert_eq!(
            normalize_windows_explorer_path(r"  \\?\C:\Program Files\Figma\  "),
            r"C:\Program Files\Figma"
        );
        assert_eq!(
            normalize_windows_explorer_path("C:/Users/Demo/Downloads/setup.msi"),
            r"C:\Users\Demo\Downloads\setup.msi"
        );
        assert_eq!(normalize_windows_explorer_path(r"C:\"), r"C:\");
    }

    #[cfg(windows)]
    #[test]
    fn formats_raw_explorer_select_argument_after_flag() {
        assert_eq!(
            build_explorer_select_raw_arg(r"C:\Program Files\Figma"),
            r#"/select,"C:\Program Files\Figma""#
        );
    }

    #[test]
    fn open_in_explorer_rejects_empty_and_missing_paths() {
        assert!(open_in_explorer("   ".to_string()).is_err());
        assert!(open_in_explorer(r"C:\__legaeuy_nonexistent_path_12345__".to_string()).is_err());
    }

    #[test]
    fn sanitize_excluded_paths_normalizes_dedups_and_rejects_drive_roots() {
        let raw = vec![
            "   ".to_string(),
            r"  \\?\C:\Users\Demo\Skripsi\  ".to_string(),
            "c:/users/demo/skripsi".to_string(),
            r"D:\Projects\Kampus/".to_string(),
        ];
        let cleaned = sanitize_excluded_paths(&raw).expect("valid excluded paths");
        assert_eq!(
            cleaned,
            vec![
                r"C:\Users\Demo\Skripsi".to_string(),
                r"D:\Projects\Kampus".to_string(),
            ]
        );

        assert!(sanitize_excluded_paths(&[r"C:\".to_string()]).is_err());
        assert!(sanitize_excluded_paths(&["d:/".to_string()]).is_err());
        assert!(sanitize_excluded_paths(&[r"\\?\C:\".to_string()]).is_err());
        assert!(sanitize_excluded_paths(&["C:".to_string()]).is_err());
    }

    #[test]
    fn normalize_drive_mount_key_handles_bare_drive_letters() {
        assert_eq!(normalize_drive_mount_key("C:"), r"c:\");
        assert_eq!(normalize_drive_mount_key("d:"), r"d:\");
        assert_eq!(normalize_drive_mount_key(r"C:\"), r"c:\");
        assert_eq!(normalize_drive_mount_key(r"\\?\C:\"), r"c:\");
        assert_eq!(normalize_drive_mount_key("e:/"), r"e:\");
    }
}
