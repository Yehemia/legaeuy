pub mod elevated_worker;
pub mod shell_delete;

use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

use sysinfo::{ProcessesToUpdate, System};

use crate::classifier::app_registry::AppIndex;
use crate::classifier::rules::{match_system_lock, ClassificationEnv};
use crate::models::{
    CleanupProgressEvent, DeleteBatchResult, DeleteMode, DeleteRequest, HistoryCategoryBreakdown,
    SafetyLevel, ScanItem, SkipReasonCode, SkippedCleanupItem,
};
use crate::scanner::walker::{is_path_under_root, normalize_path_key, NormalizedRoots};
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

/// Result returned by [`execute_guarded_cleanup`] including the exact IDs and paths deleted.
#[derive(Debug, Clone)]
pub struct CleanupExecutionOutcome {
    pub batch_result: DeleteBatchResult,
    pub succeeded_ids: HashSet<String>,
    pub deleted_paths: Vec<PathBuf>,
}

struct ResolvedTarget {
    item: ScanItem,
    contains_locked_descendant: bool,
    is_synthetic_summary: bool,
}

struct ExecutionTarget {
    item: ScanItem,
    covered_ids: Vec<String>,
    associated_processes: Vec<String>,
}

fn push_associated_process(processes: &mut Vec<String>, candidate: Option<&str>) {
    let Some(raw) = candidate.map(str::trim).filter(|name| !name.is_empty()) else {
        return;
    };
    let candidate_lower = raw.to_ascii_lowercase();
    if processes
        .iter()
        .any(|existing| existing.to_ascii_lowercase() == candidate_lower)
    {
        return;
    }
    processes.push(raw.to_string());
}

fn protected_ancestor_roots(env: &ClassificationEnv) -> [PathBuf; 8] {
    [
        env.windows_dir.clone(),
        PathBuf::from(r"C:\Windows"),
        env.program_files.clone(),
        env.program_files_x86.clone(),
        env.program_data.join("Microsoft"),
        env.program_files.join("WindowsApps"),
        env.local_app_data.join("Microsoft").join("Windows"),
        env.local_app_data.join("Packages"),
    ]
}

fn path_segment_depth(norm_key: &str) -> usize {
    norm_key.split('\\').filter(|seg| !seg.is_empty()).count()
}

/// Drops any child target strictly inside an already-kept selected directory (and exact path
/// duplicates) while keeping track of all covered IDs so pruning clears them atomically.
fn deduplicate_nested_targets(resolved_targets: Vec<ResolvedTarget>) -> Vec<ExecutionTarget> {
    let mut keyed: Vec<(usize, String, bool, ScanItem)> = resolved_targets
        .into_iter()
        .map(|target| {
            let key = normalize_path_key(Path::new(&target.item.path));
            let depth = path_segment_depth(&key);
            let is_dir = target.item.is_directory;
            (depth, key, is_dir, target.item)
        })
        .collect();

    // Shallowest first; on equal depth/key, prefer directory entry before file entry.
    keyed.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.cmp(&b.1)).then_with(|| b.2.cmp(&a.2)));

    let mut kept: Vec<ExecutionTarget> = Vec::new();
    let mut kept_dir_paths: Vec<(usize, PathBuf)> = Vec::new();
    let mut exact_key_to_kept_idx: std::collections::HashMap<String, usize> =
        std::collections::HashMap::new();

    for (_, key, is_dir, item) in keyed {
        if let Some(&existing_idx) = exact_key_to_kept_idx.get(&key) {
            kept[existing_idx].covered_ids.push(item.id);
            push_associated_process(
                &mut kept[existing_idx].associated_processes,
                item.associated_process.as_deref(),
            );
            continue;
        }

        let item_path = Path::new(&item.path);
        if let Some((parent_idx, _)) = kept_dir_paths
            .iter()
            .find(|(_, kept_dir)| is_path_under_root(item_path, kept_dir))
        {
            kept[*parent_idx].covered_ids.push(item.id);
            push_associated_process(
                &mut kept[*parent_idx].associated_processes,
                item.associated_process.as_deref(),
            );
            continue;
        }

        let idx = kept.len();
        if is_dir {
            kept_dir_paths.push((idx, PathBuf::from(&item.path)));
        }
        exact_key_to_kept_idx.insert(key, idx);
        let mut associated_processes = Vec::new();
        push_associated_process(&mut associated_processes, item.associated_process.as_deref());
        kept.push(ExecutionTarget {
            covered_ids: vec![item.id.clone()],
            associated_processes,
            item,
        });
    }

    for target in &mut kept {
        target
            .associated_processes
            .sort_by_key(|name| name.to_ascii_lowercase());
    }

    kept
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
    app_index: &AppIndex,
    running_processes: &HashSet<String>,
    backend: &B,
    on_progress: F,
) -> Result<CleanupExecutionOutcome, String>
where
    B: DeleteBackend,
    F: FnMut(CleanupProgressEvent),
{
    execute_guarded_cleanup_with_exclusions(
        request,
        session,
        env,
        app_index,
        running_processes,
        &[],
        backend,
        on_progress,
    )
}

/// Enforces all 4 mandatory backend security gates plus user exclusion paths before
/// performing any deletion, then records compact per-category totals for succeeded items.
#[allow(clippy::too_many_arguments)]
pub fn execute_guarded_cleanup_with_exclusions<B, F>(
    request: &DeleteRequest,
    session: &CachedScanSession,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    running_processes: &HashSet<String>,
    user_excluded_roots: &[PathBuf],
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
    // Gate 1: Verify every selectedItemId exists in the verified in-memory scan cache
    // or falls back to the lazy FolderTreeStore.
    // -------------------------------------------------------------------------
    let mut resolved_targets: Vec<ResolvedTarget> = Vec::with_capacity(unique_ids.len());
    for id in &unique_ids {
        if let Some(item) = session.items_by_id.get(id) {
            resolved_targets.push(ResolvedTarget {
                item: item.clone(),
                contains_locked_descendant: false,
                is_synthetic_summary: false,
            });
            continue;
        }
        if let Some(resolved) = session.folder_tree.as_ref().and_then(|tree| {
            tree.resolve_item_by_id(id, env, app_index, &session.active_process_paths)
        }) {
            resolved_targets.push(ResolvedTarget {
                item: resolved.item,
                contains_locked_descendant: resolved.contains_locked_descendant,
                is_synthetic_summary: resolved.is_synthetic_summary,
            });
            continue;
        }
        return Err(format!(
            "Item dengan ID '{}' tidak ditemukan pada hasil scan aktif. Permintaan ditolak demi keamanan.",
            id
        ));
    }

    // -------------------------------------------------------------------------
    // Gate 2: Hard-reject Locked items, synthetic summaries, folders containing locked
    // descendants, system paths (`SR-SYS-*`), and ancestors of system/MSIX roots or active apps.
    // -------------------------------------------------------------------------
    let ancestor_roots = protected_ancestor_roots(env);
    for target in &resolved_targets {
        let item = &target.item;
        if target.is_synthetic_summary {
            return Err(format!(
                "Ubin ringkasan sistem '{}' tidak dapat dihapus oleh LegaEuy.",
                item.display_name
            ));
        }
        if target.contains_locked_descendant {
            return Err(format!(
                "Folder '{}' memuat file sistem atau aplikasi aktif di dalamnya sehingga penghapusan utuh ditolak.",
                item.display_name
            ));
        }
        if item.safety_level == SafetyLevel::Locked {
            return Err(format!(
                "Item '{}' berstatus Dikunci ({}) dan tidak boleh dihapus oleh LegaEuy.",
                item.display_name, item.explanation.rule_code
            ));
        }
        let item_path = Path::new(&item.path);
        if let Some(sys_rule) = match_system_lock(item_path, env) {
            return Err(format!(
                "Jalur '{}' termasuk area sistem terkunci ({}) dan ditolak oleh validator backend.",
                item.path, sys_rule
            ));
        }
        if item.is_directory {
            if ancestor_roots
                .iter()
                .any(|protected| is_path_under_root(protected, item_path))
            {
                return Err(format!(
                    "Folder '{}' merupakan folder induk dari area sistem atau paket Windows yang dilindungi dan ditolak oleh validator backend.",
                    item.path
                ));
            }
            if let Some(app) = app_index.find_app_under_dir(item_path) {
                return Err(format!(
                    "Folder '{}' memuat instalasi aplikasi aktif '{}' dan tidak boleh dihapus utuh. Gunakan Pengaturan Aplikasi Windows untuk uninstall.",
                    item.path, app.display_name
                ));
            }
        }
    }

    // Filter out targets that match or contain any user-excluded path before Gate 3
    // duplicate counting so excluded copies stay protected on disk while valid siblings proceed.
    let mut skipped_items = Vec::new();
    let user_excluded = NormalizedRoots::from_paths(user_excluded_roots);
    let resolved_targets: Vec<ResolvedTarget> = if user_excluded.is_empty() {
        resolved_targets
    } else {
        let mut kept = Vec::with_capacity(resolved_targets.len());
        for target in resolved_targets {
            let item_path = Path::new(&target.item.path);
            let is_excluded_self_or_descendant = user_excluded.contains_path(item_path);
            let contains_excluded_child = target.item.is_directory
                && user_excluded_roots
                    .iter()
                    .any(|excluded| is_path_under_root(excluded, item_path));
            if is_excluded_self_or_descendant || contains_excluded_child {
                let user_message = if contains_excluded_child && !is_excluded_self_or_descendant {
                    "Folder ini memuat item dari Daftar Pengecualian kamu sehingga dilewati dan tidak dihapus.".to_string()
                } else {
                    "Item ini ada di Daftar Pengecualian kamu sehingga dilewati dan tidak dihapus.".to_string()
                };
                skipped_items.push(SkippedCleanupItem {
                    path: target.item.path,
                    display_name: target.item.display_name,
                    size_bytes: target.item.size_bytes,
                    reason_code: SkipReasonCode::ExcludedByUser,
                    user_message,
                });
            } else {
                kept.push(target);
            }
        }
        kept
    };

    // -------------------------------------------------------------------------
    // Gate 3: Strict path-based duplicate protection (Decision 2B).
    // Never allow 100% of a duplicate group to be deleted by direct ID, exact file path,
    // or parent directory containment unless explicitly opted in for that groupId.
    // -------------------------------------------------------------------------
    let allowed_full_groups: HashSet<&str> = request
        .allow_delete_all_duplicate_group_ids
        .iter()
        .map(String::as_str)
        .collect();
    let selected_id_set: HashSet<&str> = resolved_targets
        .iter()
        .map(|target| target.item.id.as_str())
        .collect();
    let selected_file_keys: HashSet<String> = resolved_targets
        .iter()
        .filter(|target| !target.item.is_directory)
        .map(|target| normalize_path_key(Path::new(&target.item.path)))
        .collect();
    let selected_dir_paths: Vec<&Path> = resolved_targets
        .iter()
        .filter(|target| target.item.is_directory)
        .map(|target| Path::new(&target.item.path))
        .collect();

    for group in &session.payload.duplicate_groups {
        if group.members.is_empty() || allowed_full_groups.contains(group.group_id.as_str()) {
            continue;
        }
        let all_members_hit = group.members.iter().all(|member| {
            if selected_id_set.contains(member.id.as_str()) {
                return true;
            }
            let member_path = Path::new(&member.path);
            let member_key = normalize_path_key(member_path);
            if selected_file_keys.contains(&member_key) {
                return true;
            }
            selected_dir_paths
                .iter()
                .any(|dir_path| is_path_under_root(member_path, dir_path))
        });
        if all_members_hit {
            return Err(
                "Penghapusan ditolak: minimal satu salinan asli pada setiap grup duplikat wajib dipertahankan, kecuali kamu secara khusus membuka kunci hapus penuh untuk grup tersebut."
                    .to_string(),
            );
        }
    }

    // -------------------------------------------------------------------------
    // Deduplicate nested parent + child selections after Gates 1-3 validate all items.
    // -------------------------------------------------------------------------
    let execution_targets = deduplicate_nested_targets(resolved_targets);

    // -------------------------------------------------------------------------
    // Gate 4: Skip browser cache units whose associated browser process is running.
    // -------------------------------------------------------------------------
    let total_count = execution_targets.len();
    let mut succeeded_count = 0usize;
    let mut reclaimed_bytes = 0u64;
    let mut category_breakdown = HistoryCategoryBreakdown::default();
    let mut succeeded_ids = HashSet::new();
    let mut deleted_paths: Vec<PathBuf> = Vec::new();
    let mut elevated_permanent_queue: Vec<ExecutionTarget> = Vec::new();

    for (idx, target) in execution_targets.into_iter().enumerate() {
        let item = target.item;
        on_progress(CleanupProgressEvent {
            processed_count: idx + 1,
            total_count,
            current_item_name: item.display_name.clone(),
        });

        if let Some(proc_name) = target
            .associated_processes
            .iter()
            .find(|name| running_processes.contains(&name.to_ascii_lowercase()))
        {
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

        match request.mode {
            DeleteMode::RecycleBin => match backend.recycle_item(&item) {
                Ok(()) => {
                    succeeded_count += 1;
                    reclaimed_bytes = reclaimed_bytes.saturating_add(item.size_bytes);
                    category_breakdown.record(item.category, item.size_bytes);
                    deleted_paths.push(PathBuf::from(&item.path));
                    succeeded_ids.extend(target.covered_ids);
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
                    elevated_permanent_queue.push(ExecutionTarget {
                        item,
                        covered_ids: target.covered_ids,
                        associated_processes: target.associated_processes,
                    });
                } else {
                    match backend.delete_permanent_standard(&item) {
                        Ok(()) => {
                            succeeded_count += 1;
                            reclaimed_bytes = reclaimed_bytes.saturating_add(item.size_bytes);
                            category_breakdown.record(item.category, item.size_bytes);
                            deleted_paths.push(PathBuf::from(&item.path));
                            succeeded_ids.extend(target.covered_ids);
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
            .map(|target| ElevatedTarget {
                path: target.item.path.clone(),
                display_name: target.item.display_name.clone(),
                size_bytes: target.item.size_bytes,
            })
            .collect();

        match backend.delete_permanent_elevated(&targets) {
            Ok(report) => {
                let ok_paths: HashSet<&str> =
                    report.succeeded_paths.iter().map(String::as_str).collect();
                for target in elevated_permanent_queue {
                    if ok_paths.contains(target.item.path.as_str()) {
                        succeeded_count += 1;
                        reclaimed_bytes = reclaimed_bytes.saturating_add(target.item.size_bytes);
                        category_breakdown.record(target.item.category, target.item.size_bytes);
                        deleted_paths.push(PathBuf::from(&target.item.path));
                        succeeded_ids.extend(target.covered_ids);
                    }
                }
                skipped_items.extend(report.skipped_items);
            }
            Err((reason_code, user_message)) => {
                for target in elevated_permanent_queue {
                    skipped_items.push(SkippedCleanupItem {
                        path: target.item.path,
                        display_name: target.item.display_name,
                        size_bytes: target.item.size_bytes,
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
            category_breakdown,
        },
        succeeded_ids,
        deleted_paths,
    })
}

#[cfg(test)]
#[path = "cleaner_tests.rs"]
mod tests;
