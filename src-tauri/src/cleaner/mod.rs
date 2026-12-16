pub mod elevated_worker;
pub mod shell_delete;

use std::collections::{HashMap, HashSet};
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

use sysinfo::{ProcessesToUpdate, System};

use crate::classifier::rules::{match_system_lock, ClassificationEnv};
use crate::models::{
    CleanupProgressEvent, DeleteBatchResult, DeleteMode, DeleteRequest, SafetyLevel, ScanItem,
    SkipReasonCode, SkippedCleanupItem,
};
use crate::scanner::CachedScanSession;

use elevated_worker::{invoke_elevated_permanent_delete, ElevatedDeleteReport, ElevatedTarget};
use shell_delete::{delete_permanently_standard, move_to_recycle_bin};

/// Pluggable OS deletion backend so unit tests can verify all 4 security gates without
/// touching the host Recycle Bin or prompting UAC dialogs.
pub trait DeleteBackend {
    fn recycle_item(&self, item: &ScanItem) -> Result<(), (SkipReasonCode, String)>;
    fn delete_permanent_standard(&self, item: &ScanItem) -> Result<(), (SkipReasonCode, String)>;
    fn delete_permanent_elevated(
        &self,
        targets: &[ElevatedTarget],
    ) -> Result<ElevatedDeleteReport, (SkipReasonCode, String)>;
}

/// Real Windows backend using COM `IFileOperation` (Recycle Bin), `std::fs` (user permanent),
/// and on-demand `ShellExecuteExW` `runas` (elevated orphan Program Files).
pub struct WindowsDeleteBackend;

impl DeleteBackend for WindowsDeleteBackend {
    fn recycle_item(&self, item: &ScanItem) -> Result<(), (SkipReasonCode, String)> {
        move_to_recycle_bin(Path::new(&item.path))
    }

    fn delete_permanent_standard(&self, item: &ScanItem) -> Result<(), (SkipReasonCode, String)> {
        delete_permanently_standard(Path::new(&item.path), item.is_directory)
    }

    fn delete_permanent_elevated(
        &self,
        targets: &[ElevatedTarget],
    ) -> Result<ElevatedDeleteReport, (SkipReasonCode, String)> {
        invoke_elevated_permanent_delete(targets)
    }
}

/// Result returned by [`execute_guarded_cleanup`] including the exact IDs that were deleted.
#[derive(Debug, Clone)]
pub struct CleanupExecutionOutcome {
    pub batch_result: DeleteBatchResult,
    pub succeeded_ids: HashSet<String>,
}

/// Collects lowercase executable names of all running processes via `sysinfo`.
pub fn collect_running_process_names() -> HashSet<String> {
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    sys.processes()
        .values()
        .map(|p| p.name().to_string_lossy().to_ascii_lowercase())
        .collect()
}

/// Enforces all 4 mandatory backend security gates from `docs/TDD.md` Section 5.4 before
/// performing any deletion, then executes via `backend` and emits progress updates.
pub fn execute_guarded_cleanup<B, F>(
    request: &DeleteRequest,
    session: &CachedScanSession,
    env: &ClassificationEnv,
    running_processes: &HashSet<String>,
    backend: &B,
    mut on_progress: F,
) -> Result<CleanupExecutionOutcome, String>
where
    B: DeleteBackend,
    F: FnMut(CleanupProgressEvent),
{
    if request.scan_id != session.scan_id {
        return Err("Sesi pemindaian tidak cocok atau sudah kedaluwarsa. Jalankan scan ulang."
            .to_string());
    }

    if request.selected_item_ids.is_empty() {
        return Err("Belum ada item yang dipilih untuk dibersihkan.".to_string());
    }

    // Deduplicate requested IDs while preserving order.
    let mut unique_ids = Vec::with_capacity(request.selected_item_ids.len());
    let mut seen = HashSet::new();
    for id in &request.selected_item_ids {
        if seen.insert(id.clone()) {
            unique_ids.push(id.clone());
        }
    }

    // -------------------------------------------------------------------------
    // Gate 1: Verify every selectedItemId exists in the verified in-memory scan cache.
    // -------------------------------------------------------------------------
    let mut resolved_items: Vec<ScanItem> = Vec::with_capacity(unique_ids.len());
    for id in &unique_ids {
        let Some(item) = session.items_by_id.get(id) else {
            return Err(format!(
                "Item dengan ID '{}' tidak ditemukan pada hasil scan aktif. Permintaan ditolak demi keamanan.",
                id
            ));
        };
        resolved_items.push(item.clone());
    }

    // -------------------------------------------------------------------------
    // Gate 2: Hard-reject any Locked item or absolute system path (`SR-SYS-*`).
    // -------------------------------------------------------------------------
    for item in &resolved_items {
        if item.safety_level == SafetyLevel::Locked {
            return Err(format!(
                "Item '{}' berstatus Dikunci ({}) dan tidak boleh dihapus oleh LegaEuy.",
                item.display_name, item.explanation.rule_code
            ));
        }
        if let Some(sys_rule) = match_system_lock(Path::new(&item.path), env) {
            return Err(format!(
                "Jalur '{}' termasuk area sistem terkunci ({}) dan ditolak oleh validator backend.",
                item.path, sys_rule
            ));
        }
    }

    // -------------------------------------------------------------------------
    // Gate 3: By default never allow 100% of a duplicate group to be deleted,
    // unless the user explicitly opted in for that specific groupId.
    // -------------------------------------------------------------------------
    let allowed_full_groups: HashSet<&str> = request
        .allow_delete_all_duplicate_group_ids
        .iter()
        .map(String::as_str)
        .collect();
    let mut selected_per_group: HashMap<&str, usize> = HashMap::new();
    for item in &resolved_items {
        if let Some(group_id) = session.item_to_duplicate_group.get(&item.id) {
            *selected_per_group.entry(group_id.as_str()).or_insert(0) += 1;
        }
    }
    for (group_id, selected_count) in selected_per_group {
        if let Some(all_members) = session.duplicate_group_members.get(group_id) {
            if all_members.is_empty()
                || (selected_count >= all_members.len() && !allowed_full_groups.contains(group_id))
            {
                return Err(
                    "Penghapusan ditolak: minimal satu salinan asli pada setiap grup duplikat wajib dipertahankan, kecuali kamu secara khusus membuka kunci hapus penuh untuk grup tersebut."
                        .to_string(),
                );
            }
        }
    }

    // -------------------------------------------------------------------------
    // Gate 4: Skip browser cache units whose associated browser process is running.
    // -------------------------------------------------------------------------
    let total_count = resolved_items.len();
    let mut succeeded_count = 0usize;
    let mut reclaimed_bytes = 0u64;
    let mut succeeded_ids = HashSet::new();
    let mut skipped_items = Vec::new();
    let mut elevated_permanent_queue: Vec<ScanItem> = Vec::new();

    for (idx, item) in resolved_items.into_iter().enumerate() {
        on_progress(CleanupProgressEvent {
            processed_count: idx + 1,
            total_count,
            current_item_name: item.display_name.clone(),
        });

        if let Some(ref proc_name) = item.associated_process {
            if running_processes.contains(&proc_name.to_ascii_lowercase()) {
                skipped_items.push(SkippedCleanupItem {
                    path: item.path.clone(),
                    display_name: item.display_name.clone(),
                    size_bytes: item.size_bytes,
                    reason_code: SkipReasonCode::BrowserRunning,
                    user_message: format!(
                        "Aplikasi {} masih terbuka. Tutup terlebih dahulu agar folder cache dapat dibersihkan dengan aman.",
                        proc_name
                    ),
                });
                continue;
            }
        }

        match request.mode {
            DeleteMode::RecycleBin => match backend.recycle_item(&item) {
                Ok(()) => {
                    succeeded_count += 1;
                    reclaimed_bytes = reclaimed_bytes.saturating_add(item.size_bytes);
                    succeeded_ids.insert(item.id);
                }
                Err((reason_code, user_message)) => {
                    skipped_items.push(SkippedCleanupItem {
                        path: item.path,
                        display_name: item.display_name,
                        size_bytes: item.size_bytes,
                        reason_code,
                        user_message,
                    });
                }
            },
            DeleteMode::Permanent => {
                if item.explanation.requires_admin_to_clean {
                    elevated_permanent_queue.push(item);
                } else {
                    match backend.delete_permanent_standard(&item) {
                        Ok(()) => {
                            succeeded_count += 1;
                            reclaimed_bytes = reclaimed_bytes.saturating_add(item.size_bytes);
                            succeeded_ids.insert(item.id);
                        }
                        Err((reason_code, user_message)) => {
                            skipped_items.push(SkippedCleanupItem {
                                path: item.path,
                                display_name: item.display_name,
                                size_bytes: item.size_bytes,
                                reason_code,
                                user_message,
                            });
                        }
                    }
                }
            }
        }
    }

    // Batch all verified elevated permanent targets into a single on-demand UAC prompt.
    if !elevated_permanent_queue.is_empty() {
        let targets: Vec<ElevatedTarget> = elevated_permanent_queue
            .iter()
            .map(|item| ElevatedTarget {
                path: item.path.clone(),
                display_name: item.display_name.clone(),
                size_bytes: item.size_bytes,
            })
            .collect();

        match backend.delete_permanent_elevated(&targets) {
            Ok(report) => {
                let ok_paths: HashSet<&str> =
                    report.succeeded_paths.iter().map(String::as_str).collect();
                for item in &elevated_permanent_queue {
                    if ok_paths.contains(item.path.as_str()) {
                        succeeded_count += 1;
                        reclaimed_bytes = reclaimed_bytes.saturating_add(item.size_bytes);
                        succeeded_ids.insert(item.id.clone());
                    }
                }
                skipped_items.extend(report.skipped_items);
            }
            Err((reason_code, user_message)) => {
                for item in elevated_permanent_queue {
                    skipped_items.push(SkippedCleanupItem {
                        path: item.path,
                        display_name: item.display_name,
                        size_bytes: item.size_bytes,
                        reason_code,
                        user_message: user_message.clone(),
                    });
                }
            }
        }
    }

    let timestamp_unix_sec = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0);

    Ok(CleanupExecutionOutcome {
        batch_result: DeleteBatchResult {
            mode: request.mode,
            succeeded_count,
            reclaimed_bytes,
            skipped_items,
            timestamp_unix_sec,
        },
        succeeded_ids,
    })
}

#[cfg(test)]
#[path = "cleaner_tests.rs"]
mod tests;
