pub mod duplicates;
pub mod folder_tree;
pub mod junk;
pub mod walker;

use std::collections::{HashMap, HashSet};
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

use sysinfo::{ProcessesToUpdate, System};
use uuid::Uuid;

use crate::classifier::app_registry::AppIndex;
use crate::classifier::downloads_inspect::{is_archive_or_image, is_installer_extension};
use crate::classifier::rules::{
    dev_cache_roots, is_pure_junk_root_dir, match_system_lock, shader_cache_roots,
    ClassificationEnv,
};
use crate::classifier::{classify_item, ClassifyInput};
use crate::models::{
    FindingCategory, SafetyLevel, ScanItem, ScanMode, ScanProgressEvent, ScanResultPayload,
    StartScanRequest,
};

use duplicates::{find_duplicates, DuplicateCandidate};
use folder_tree::{FolderTreeSection, FolderTreeStore, ShallowDirSummary};
use junk::{scan_junk_with_exclusions_and_workers, JunkScanOptions};
use walker::{
    directory_physical_size_with_workers, is_path_under_root, is_reparse_or_cloud_placeholder,
    is_reparse_point, normalize_path_key, physical_file_size_from_meta, walk_safe_parallel,
    DriveMediaMap, NormalizedRoots, WalkEntry, WalkOptions,
};

/// Returns directory names summarized as single dev-artifact entries in `FolderTreeStore`
/// without emitting thousands of inner files to duplicate detection or flat lists.
pub fn default_dev_artifact_dir_names() -> Vec<String> {
    [
        "node_modules",
        ".venv",
        "target",
        ".git",
        ".cargo",
        ".rustup",
        ".gradle",
        ".nuget",
        "__pycache__",
    ]
    .iter()
    .map(|s| (*s).to_string())
    .collect()
}

/// Output of [`execute_scan_with_tree`], carrying both the IPC payload and the in-memory tree.
#[derive(Debug, Clone)]
pub struct ScanOutcome {
    pub payload: ScanResultPayload,
    pub folder_tree: Option<FolderTreeStore>,
}

const PROGRESS_THROTTLE_INTERVAL: Duration = Duration::from_millis(100);

/// Throttles `scan://progress` notifications to at most once every 100 ms per phase.
#[derive(Debug)]
pub struct ProgressThrottle {
    interval: Duration,
    last_emit: Option<Instant>,
    last_phase: String,
}

impl ProgressThrottle {
    pub fn new(interval: Duration) -> Self {
        Self {
            interval,
            last_emit: None,
            last_phase: String::new(),
        }
    }

    pub fn should_emit(&mut self, phase: &str) -> bool {
        let now = Instant::now();
        let phase_changed = self.last_phase != phase;
        let due = self
            .last_emit
            .map(|prev| now.duration_since(prev) >= self.interval)
            .unwrap_or(true);
        if phase_changed || due {
            self.last_emit = Some(now);
            self.last_phase.clear();
            self.last_phase.push_str(phase);
            true
        } else {
            false
        }
    }
}

/// Active running scan handle stored inside [`ScanSessionCache`].
#[derive(Debug)]
struct ActiveScan {
    scan_id: String,
    cancel_token: Arc<AtomicBool>,
}

/// Verified in-memory snapshot of the latest completed scan, used by `cleaner/` and
/// `get_folder_children` so the backend never trusts raw paths from the frontend.
#[derive(Debug, Clone)]
pub struct CachedScanSession {
    pub scan_id: String,
    pub payload: ScanResultPayload,
    pub items_by_id: HashMap<String, ScanItem>,
    pub duplicate_group_members: HashMap<String, Vec<String>>,
    pub item_to_duplicate_group: HashMap<String, String>,
    pub folder_tree: Option<FolderTreeStore>,
    pub active_process_paths: Vec<PathBuf>,
    pub classification_env: Option<ClassificationEnv>,
    pub app_index: Option<AppIndex>,
}

impl CachedScanSession {
    pub fn from_payload(payload: ScanResultPayload) -> Self {
        let mut items_by_id = HashMap::new();
        let mut duplicate_group_members = HashMap::new();
        let mut item_to_duplicate_group = HashMap::new();

        for item in &payload.junk_items {
            items_by_id.insert(item.id.clone(), item.clone());
        }
        for item in &payload.large_and_app_items {
            items_by_id.insert(item.id.clone(), item.clone());
        }
        for group in &payload.duplicate_groups {
            let mut member_ids = Vec::with_capacity(group.members.len());
            for member in &group.members {
                member_ids.push(member.id.clone());
                items_by_id.insert(member.id.clone(), member.clone());
                item_to_duplicate_group.insert(member.id.clone(), group.group_id.clone());
            }
            duplicate_group_members.insert(group.group_id.clone(), member_ids);
        }

        Self {
            scan_id: payload.scan_id.clone(),
            payload,
            items_by_id,
            duplicate_group_members,
            item_to_duplicate_group,
            folder_tree: None,
            active_process_paths: Vec::new(),
            classification_env: None,
            app_index: None,
        }
    }

    pub fn from_scan_outcome(
        outcome: ScanOutcome,
        active_process_paths: Vec<PathBuf>,
        env: ClassificationEnv,
        app_index: AppIndex,
    ) -> Self {
        let mut session = Self::from_payload(outcome.payload);
        session.folder_tree = outcome.folder_tree;
        session.active_process_paths = active_process_paths;
        session.classification_env = Some(env);
        session.app_index = Some(app_index);
        session
    }

    /// Removes deleted IDs and any items located under `deleted_paths` across every cached tab
    /// plus the lazy `FolderTreeStore`, keeping Gate 1 and Gate 3 invariants accurate.
    pub fn remove_deleted_items(&mut self, deleted_ids: &HashSet<String>, deleted_paths: &[PathBuf]) {
        if deleted_ids.is_empty() && deleted_paths.is_empty() {
            return;
        }

        let mut all_deleted_paths: Vec<PathBuf> = deleted_paths.to_vec();
        for id in deleted_ids {
            if let Some(removed) = self.items_by_id.get(id) {
                all_deleted_paths.push(PathBuf::from(&removed.path));
            }
        }

        let is_under_deleted = |path_str: &str| -> bool {
            let candidate = Path::new(path_str);
            all_deleted_paths
                .iter()
                .any(|deleted| is_path_under_root(candidate, deleted))
        };

        let mut all_removed_ids: HashSet<String> = deleted_ids.clone();
        for (id, item) in &self.items_by_id {
            if is_under_deleted(&item.path) {
                all_removed_ids.insert(id.clone());
            }
        }

        for id in &all_removed_ids {
            self.items_by_id.remove(id);
            self.item_to_duplicate_group.remove(id);
        }

        if let Some(tree) = self.folder_tree.as_mut() {
            if !all_deleted_paths.is_empty() {
                tree.prune_deleted_paths(&all_deleted_paths);
                self.payload.folder_map_root = Some(tree.root_summary());
            }
        }

        for members in self.duplicate_group_members.values_mut() {
            members.retain(|member_id| !all_removed_ids.contains(member_id));
        }
        self.payload
            .junk_items
            .retain(|item| !all_removed_ids.contains(&item.id) && !is_under_deleted(&item.path));
        self.payload
            .large_and_app_items
            .retain(|item| !all_removed_ids.contains(&item.id) && !is_under_deleted(&item.path));
        for group in &mut self.payload.duplicate_groups {
            group
                .members
                .retain(|member| !all_removed_ids.contains(&member.id) && !is_under_deleted(&member.path));
        }
    }
}

/// Thread-safe coordinator for active scan cancellation and completed scan result caching.
#[derive(Debug, Default)]
pub struct ScanSessionCache {
    active: Option<ActiveScan>,
    latest: Option<CachedScanSession>,
}

impl ScanSessionCache {
    pub fn begin_scan(&mut self) -> Result<(String, Arc<AtomicBool>), String> {
        if let Some(ref running) = self.active {
            return Err(format!(
                "Pemindaian lain ({}) masih berjalan. Batalkan terlebih dahulu sebelum memulai scan baru.",
                running.scan_id
            ));
        }
        let scan_id = Uuid::new_v4().to_string();
        let token = Arc::new(AtomicBool::new(false));
        self.active = Some(ActiveScan {
            scan_id: scan_id.clone(),
            cancel_token: Arc::clone(&token),
        });
        Ok((scan_id, token))
    }

    pub fn cancel_scan(&mut self, scan_id: &str) -> Result<(), String> {
        if let Some(ref running) = self.active {
            if running.scan_id == scan_id || scan_id.trim().is_empty() {
                running.cancel_token.store(true, Ordering::Release);
                return Ok(());
            }
        }
        Err("Tidak ada pemindaian aktif dengan ID tersebut.".to_string())
    }

    pub fn finish_scan(&mut self, scan_id: &str, payload: ScanResultPayload) {
        if self
            .active
            .as_ref()
            .map(|a| a.scan_id == scan_id)
            .unwrap_or(false)
        {
            self.active = None;
        }
        self.latest = Some(CachedScanSession::from_payload(payload));
    }

    pub fn finish_scan_with_context(
        &mut self,
        scan_id: &str,
        outcome: ScanOutcome,
        active_process_paths: Vec<PathBuf>,
        env: ClassificationEnv,
        app_index: AppIndex,
    ) {
        if self
            .active
            .as_ref()
            .map(|a| a.scan_id == scan_id)
            .unwrap_or(false)
        {
            self.active = None;
        }
        self.latest = Some(CachedScanSession::from_scan_outcome(
            outcome,
            active_process_paths,
            env,
            app_index,
        ));
    }

    pub fn abort_scan(&mut self, scan_id: &str) {
        if self
            .active
            .as_ref()
            .map(|a| a.scan_id == scan_id)
            .unwrap_or(false)
        {
            self.active = None;
        }
    }

    pub fn get_session(&self, scan_id: &str) -> Option<&CachedScanSession> {
        self.latest
            .as_ref()
            .filter(|session| session.scan_id == scan_id)
    }

    /// Removes successfully deleted item IDs and any descendants under `deleted_paths`
    /// from the cached scan session so subsequent cleanup batches stay accurate.
    pub fn remove_deleted_items(
        &mut self,
        scan_id: &str,
        deleted_ids: &HashSet<String>,
        deleted_paths: &[PathBuf],
    ) {
        if deleted_ids.is_empty() && deleted_paths.is_empty() {
            return;
        }
        let Some(session) = self
            .latest
            .as_mut()
            .filter(|session| session.scan_id == scan_id)
        else {
            return;
        };

        session.remove_deleted_items(deleted_ids, deleted_paths);
    }

    pub fn has_active_scan(&self) -> bool {
        self.active.is_some()
    }
}

/// Collects executable paths of currently running OS processes via `sysinfo`.
pub fn collect_active_process_paths() -> Vec<PathBuf> {
    let mut sys = System::new();
    sys.refresh_processes(ProcessesToUpdate::All, true);
    sys.processes()
        .values()
        .filter_map(|proc_| proc_.exe().map(Path::to_path_buf))
        .collect()
}

/// Executes a full scan (`Quick`, `DeepDrive`, or `CustomFolder`) with throttled progress updates.
/// Returns `Ok(None)` if cancelled cleanly via `cancel_token`.
#[allow(clippy::too_many_arguments)]
pub fn execute_scan<F>(
    scan_id: &str,
    request: &StartScanRequest,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    junk_options: JunkScanOptions,
    cancel_token: &AtomicBool,
    on_progress: F,
) -> Result<Option<ScanResultPayload>, String>
where
    F: FnMut(ScanProgressEvent) + Send,
{
    execute_scan_with_tree(
        scan_id,
        request,
        env,
        app_index,
        active_process_paths,
        junk_options,
        None,
        cancel_token,
        on_progress,
    )
    .map(|opt| opt.map(|outcome| outcome.payload))
}

/// Executes a full scan and also returns the in-memory [`FolderTreeStore`] used by
/// `get_folder_children` for lazy paginated Folder Map drill-down.
#[allow(clippy::too_many_arguments)]
pub fn execute_scan_with_tree<F>(
    scan_id: &str,
    request: &StartScanRequest,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    junk_options: JunkScanOptions,
    drive_used_bytes: Option<u64>,
    cancel_token: &AtomicBool,
    on_progress: F,
) -> Result<Option<ScanOutcome>, String>
where
    F: FnMut(ScanProgressEvent) + Send,
{
    execute_scan_with_tree_and_exclusions(
        scan_id,
        request,
        env,
        app_index,
        active_process_paths,
        junk_options,
        drive_used_bytes,
        &[],
        cancel_token,
        on_progress,
    )
}

#[allow(clippy::too_many_arguments)]
pub fn execute_scan_with_tree_and_exclusions<F>(
    scan_id: &str,
    request: &StartScanRequest,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    junk_options: JunkScanOptions,
    drive_used_bytes: Option<u64>,
    user_excluded_roots: &[PathBuf],
    cancel_token: &AtomicBool,
    mut on_progress: F,
) -> Result<Option<ScanOutcome>, String>
where
    F: FnMut(ScanProgressEvent) + Send,
{
    let user_excluded = NormalizedRoots::from_paths(user_excluded_roots);
    let started_at = Instant::now();
    if cancel_token.load(Ordering::Acquire) {
        return Ok(None);
    }

    let mut throttle = ProgressThrottle::new(PROGRESS_THROTTLE_INTERVAL);
    let mut scanned_files_count = 0u64;
    let mut discovered_bytes = 0u64;

    let mut emit_progress = |phase: &str,
                             path: &Path,
                             files: u64,
                             bytes: u64,
                             eta_sec: Option<u64>,
                             percent: Option<u8>| {
        if throttle.should_emit(phase) {
            on_progress(ScanProgressEvent {
                scan_id: scan_id.to_string(),
                phase: phase.to_string(),
                current_path: path.to_string_lossy().into_owned(),
                scanned_files_count: files,
                discovered_bytes: bytes,
                elapsed_ms: Some(started_at.elapsed().as_millis() as u64),
                estimated_remaining_sec: eta_sec,
                phase_progress_percent: percent,
            });
        }
    };

    let mut junk_items = Vec::new();
    let mut large_and_app_items = Vec::new();
    let mut seen_large_paths: HashSet<String> = HashSet::new();
    let mut dup_candidates: Vec<DuplicateCandidate> = Vec::new();
    let mut seen_dup_paths: HashSet<String> = HashSet::new();
    let mut pf_summaries: Vec<ShallowDirSummary> = Vec::new();
    let media_map = DriveMediaMap::from_system();
    let mut duplicate_scan_roots: Vec<PathBuf> = Vec::new();

    let folder_tree: Option<FolderTreeStore> = match request.mode {
        ScanMode::Quick => {
            // Phase 1: Junk Allowlist
            let appdata_workers = media_map.workers_for_path(&env.local_app_data);
            junk_items = scan_junk_with_exclusions_and_workers(
                env,
                app_index,
                junk_options,
                user_excluded_roots,
                appdata_workers,
                cancel_token,
                |p, files, bytes| {
                    scanned_files_count = files;
                    discovered_bytes = bytes;
                    emit_progress("junk", p, scanned_files_count, discovered_bytes, None, None);
                },
            );
            if cancel_token.load(Ordering::Acquire) {
                return Ok(None);
            }

            // Phase 2: Downloads context + Program Files + User folders
            inspect_downloads_dir(
                env,
                app_index,
                active_process_paths,
                request.min_large_file_bytes,
                &user_excluded,
                media_map.workers_for_path(&env.downloads_dir),
                cancel_token,
                &mut large_and_app_items,
                &mut seen_large_paths,
                &mut |p| {
                    scanned_files_count += 1;
                    emit_progress(
                        "large_and_apps",
                        p,
                        scanned_files_count,
                        discovered_bytes,
                        None,
                        None,
                    );
                },
            );
            if cancel_token.load(Ordering::Acquire) {
                return Ok(None);
            }

            inspect_program_files_dirs(
                env,
                app_index,
                active_process_paths,
                request.min_large_file_bytes,
                &user_excluded,
                &media_map,
                cancel_token,
                &mut large_and_app_items,
                &mut seen_large_paths,
                &mut pf_summaries,
                &mut |p| {
                    emit_progress(
                        "large_and_apps",
                        p,
                        scanned_files_count,
                        discovered_bytes,
                        None,
                        None,
                    );
                },
            );
            if cancel_token.load(Ordering::Acquire) {
                return Ok(None);
            }

            // Collect duplicate candidates, large files, and FolderTree sections from user roots.
            let quick_roots = quick_scan_user_roots(env);
            let mut sections: Vec<FolderTreeSection> = Vec::new();
            for root in quick_roots {
                if cancel_token.load(Ordering::Acquire) {
                    return Ok(None);
                }
                if user_excluded.contains_path(&root) {
                    continue;
                }
                duplicate_scan_roots.push(root.clone());
                let root_workers = media_map.workers_for_path(&root);
                let mut tree_entries = Vec::new();
                collect_walk_findings(
                    &root,
                    env,
                    app_index,
                    active_process_paths,
                    request.min_large_file_bytes,
                    request.min_duplicate_bytes,
                    user_excluded_roots,
                    root_workers,
                    cancel_token,
                    &mut large_and_app_items,
                    &mut seen_large_paths,
                    &mut dup_candidates,
                    &mut seen_dup_paths,
                    &mut tree_entries,
                    &mut |p, files, bytes| {
                        scanned_files_count = scanned_files_count.saturating_add(files);
                        discovered_bytes = discovered_bytes.saturating_add(bytes);
                        emit_progress(
                            "scanning_files",
                            p,
                            scanned_files_count,
                            discovered_bytes,
                            None,
                            None,
                        );
                    },
                );
                let label = root
                    .file_name()
                    .and_then(|n| n.to_str())
                    .map(str::to_string)
                    .unwrap_or_else(|| root.to_string_lossy().into_owned());
                sections.push(FolderTreeSection {
                    label,
                    root_path: root,
                    entries: tree_entries,
                });
            }

            // Single-pass AppData\Local & AppData\Roaming walk: reuse already-scanned
            // junk cache sizes as summaries, skip heavy locked Microsoft\Windows & Packages,
            // and derive AppData large-folder findings directly from the walked entries.
            let (appdata_sections, appdata_summaries) =
                collect_quick_appdata_tree_sections_with_exclusions(
                    env,
                    &junk_items,
                    user_excluded_roots,
                    appdata_workers,
                    cancel_token,
                    &mut |p, files, bytes| {
                        scanned_files_count = scanned_files_count.saturating_add(files);
                        discovered_bytes = discovered_bytes.saturating_add(bytes);
                        emit_progress(
                            "scanning_files",
                            p,
                            scanned_files_count,
                            discovered_bytes,
                            None,
                            None,
                        );
                    },
                );
            if cancel_token.load(Ordering::Acquire) {
                return Ok(None);
            }
            collect_appdata_large_items_from_sections(
                &appdata_sections,
                env,
                app_index,
                active_process_paths,
                request.min_large_file_bytes,
                &mut large_and_app_items,
                &mut seen_large_paths,
            );
            sections.extend(appdata_sections);

            let mut shallow_summaries = pf_summaries;
            shallow_summaries.extend(appdata_summaries);

            Some(FolderTreeStore::build_for_quick(
                sections,
                shallow_summaries,
                env,
                app_index,
                active_process_paths,
            ))
        }
        ScanMode::DeepDrive | ScanMode::CustomFolder => {
            let target_str = request
                .target_path
                .as_deref()
                .map(str::trim)
                .filter(|s| !s.is_empty())
                .ok_or_else(|| "Jalur folder atau drive target wajib dipilih.".to_string())?;
            let target = PathBuf::from(target_str);
            if !target.is_dir() {
                return Err(format!(
                    "Lokasi target '{}' tidak ditemukan atau tidak dapat diakses.",
                    target_str
                ));
            }
            let target_workers = media_map.workers_for_path(&target);
            duplicate_scan_roots.push(target.clone());

            if request.mode == ScanMode::DeepDrive
                && (is_path_under_root(&env.local_app_data, &target)
                    || is_path_under_root(&env.windows_dir, &target))
            {
                junk_items = scan_junk_with_exclusions_and_workers(
                    env,
                    app_index,
                    junk_options,
                    user_excluded_roots,
                    target_workers,
                    cancel_token,
                    |p, files, bytes| {
                        scanned_files_count = files;
                        discovered_bytes = bytes;
                        emit_progress("junk", p, scanned_files_count, discovered_bytes, None, None);
                    },
                );
                if cancel_token.load(Ordering::Acquire) {
                    return Ok(None);
                }
                inspect_program_files_dirs(
                    env,
                    app_index,
                    active_process_paths,
                    request.min_large_file_bytes,
                    &user_excluded,
                    &media_map,
                    cancel_token,
                    &mut large_and_app_items,
                    &mut seen_large_paths,
                    &mut pf_summaries,
                    &mut |p| {
                        emit_progress(
                            "large_and_apps",
                            p,
                            scanned_files_count,
                            discovered_bytes,
                            None,
                            None,
                        );
                    },
                );
                if cancel_token.load(Ordering::Acquire) {
                    return Ok(None);
                }
            }

            if request.mode == ScanMode::DeepDrive
                && (is_path_under_root(&env.local_app_data, &target)
                    || is_path_under_root(&env.roaming_app_data, &target))
            {
                inspect_appdata_dirs(
                    env,
                    app_index,
                    active_process_paths,
                    request.min_large_file_bytes,
                    Some(&target),
                    &user_excluded,
                    &media_map,
                    cancel_token,
                    &mut large_and_app_items,
                    &mut seen_large_paths,
                    &mut |p| {
                        emit_progress(
                            "large_and_apps",
                            p,
                            scanned_files_count,
                            discovered_bytes,
                            None,
                            None,
                        );
                    },
                );
                if cancel_token.load(Ordering::Acquire) {
                    return Ok(None);
                }
            }

            let mut target_entries = Vec::new();
            collect_walk_findings(
                &target,
                env,
                app_index,
                active_process_paths,
                request.min_large_file_bytes,
                request.min_duplicate_bytes,
                user_excluded_roots,
                target_workers,
                cancel_token,
                &mut large_and_app_items,
                &mut seen_large_paths,
                &mut dup_candidates,
                &mut seen_dup_paths,
                &mut target_entries,
                &mut |p, files, bytes| {
                    scanned_files_count = scanned_files_count.saturating_add(files);
                    discovered_bytes = discovered_bytes.saturating_add(bytes);
                    emit_progress(
                        "scanning_files",
                        p,
                        scanned_files_count,
                        discovered_bytes,
                        None,
                        None,
                    );
                },
            );

            let effective_used_bytes = if request.mode == ScanMode::DeepDrive {
                drive_used_bytes
            } else {
                None
            };
            let mut target_summaries = pf_summaries;
            if request.mode == ScanMode::DeepDrive && !junk_items.is_empty() {
                let (pure_junk_summaries, _) =
                    build_junk_shallow_summaries(env, &junk_items, false);
                target_summaries.extend(pure_junk_summaries);
            }
            Some(FolderTreeStore::build_for_target(
                &target,
                target_entries,
                target_summaries,
                effective_used_bytes,
                env,
                app_index,
                active_process_paths,
            ))
        }
    };

    if cancel_token.load(Ordering::Acquire) {
        return Ok(None);
    }

    // Phase 3: 3-stage BLAKE3 duplicate pipeline
    let workers = media_map.workers_for_paths(duplicate_scan_roots.iter().map(PathBuf::as_path));
    let duplicate_groups = find_duplicates(
        dup_candidates,
        request.min_duplicate_bytes,
        workers,
        env,
        app_index,
        cancel_token,
        |p, dup_progress| {
            emit_progress(
                "duplicates",
                p,
                scanned_files_count.saturating_add(dup_progress.processed),
                discovered_bytes,
                dup_progress.estimated_remaining_sec,
                Some(dup_progress.percent),
            );
        },
    );

    if cancel_token.load(Ordering::Relaxed) {
        return Ok(None);
    }

    large_and_app_items.sort_by_key(|a| std::cmp::Reverse(a.size_bytes));

    let total_safe_reclaimable_bytes =
        compute_total_safe_reclaimable(&junk_items, &large_and_app_items, &duplicate_groups);
    let folder_map_root = folder_tree.as_ref().map(FolderTreeStore::root_summary);

    Ok(Some(ScanOutcome {
        payload: ScanResultPayload {
            scan_id: scan_id.to_string(),
            mode: request.mode,
            duration_ms: started_at.elapsed().as_millis() as u64,
            junk_items,
            duplicate_groups,
            large_and_app_items,
            total_safe_reclaimable_bytes,
            folder_map_root,
        },
        folder_tree,
    }))
}

#[allow(clippy::too_many_arguments)]
fn inspect_downloads_dir<F>(
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    min_large_file_bytes: u64,
    user_excluded: &NormalizedRoots,
    workers: usize,
    cancel_token: &AtomicBool,
    out: &mut Vec<ScanItem>,
    seen: &mut HashSet<String>,
    on_item: &mut F,
) where
    F: FnMut(&Path),
{
    if !env.downloads_dir.is_dir()
        || is_reparse_point(&env.downloads_dir)
        || user_excluded.contains_path(&env.downloads_dir)
    {
        return;
    }
    let Ok(entries) = fs::read_dir(&env.downloads_dir) else {
        return;
    };

    for entry in entries.flatten() {
        if cancel_token.load(Ordering::Acquire) {
            break;
        }
        let path = entry.path();
        if user_excluded.contains_path(&path) || is_reparse_or_cloud_placeholder(&path) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        let is_dir = meta.is_dir();
        let size_bytes = if is_dir {
            let (sz, _, cancelled) =
                directory_physical_size_with_workers(&path, workers, cancel_token);
            if cancelled {
                break;
            }
            sz
        } else if meta.is_file() {
            physical_file_size_from_meta(&path, &meta)
        } else {
            continue;
        };

        let contextual_file = !is_dir && (is_installer_extension(&path) || is_archive_or_image(&path));
        if !is_dir && !contextual_file && size_bytes < min_large_file_bytes {
            continue;
        }

        let mut input = if is_dir {
            ClassifyInput::dir(&path)
        } else {
            ClassifyInput::file(&path)
        };
        input.active_process_paths = active_process_paths;
        let classified = classify_item(&input, env, app_index);

        // Include folders if classified as portable (`SR-DL-PORTABLE`) or large enough.
        if is_dir
            && classified.explanation.rule_code != "SR-DL-PORTABLE"
            && size_bytes < min_large_file_bytes
        {
            continue;
        }

        let key = normalize_path_key(&path);
        if seen.insert(key) {
            on_item(&path);
            out.push(build_large_or_app_item(
                &path,
                is_dir,
                size_bytes,
                system_time_to_u64(meta.modified()),
                classified,
            ));
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn inspect_program_files_dirs<F>(
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    min_large_file_bytes: u64,
    user_excluded: &NormalizedRoots,
    media_map: &DriveMediaMap,
    cancel_token: &AtomicBool,
    out: &mut Vec<ScanItem>,
    seen: &mut HashSet<String>,
    pf_summaries_out: &mut Vec<ShallowDirSummary>,
    on_item: &mut F,
) where
    F: FnMut(&Path),
{
    for pf_root in [&env.program_files, &env.program_files_x86] {
        if !pf_root.is_dir()
            || is_reparse_point(pf_root)
            || user_excluded.contains_path(pf_root)
        {
            continue;
        }
        let pf_workers = media_map.workers_for_path(pf_root);
        let Ok(entries) = fs::read_dir(pf_root) else {
            continue;
        };
        for entry in entries.flatten() {
            if cancel_token.load(Ordering::Relaxed) {
                break;
            }
            let path = entry.path();
            if user_excluded.contains_path(&path) || is_reparse_point(&path) {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if !meta.is_dir() {
                continue;
            }

            let mut input = ClassifyInput::dir(&path);
            input.active_process_paths = active_process_paths;
            let classified = classify_item(&input, env, app_index);
            let is_orphan = classified.explanation.rule_code == "SR-ORP-PROGFILES";

            let (size_bytes, item_count, cancelled) =
                directory_physical_size_with_workers(&path, pf_workers, cancel_token);
            if cancelled {
                break;
            }

            let modified_unix_sec = system_time_to_u64(meta.modified());
            pf_summaries_out.push(ShallowDirSummary {
                path: path.clone(),
                display_name: None,
                size_bytes,
                item_count,
                modified_unix_sec,
                is_cloud_synced: false,
                is_self_locked: classified.safety_level == SafetyLevel::Locked,
                self_locked_rule: if classified.safety_level == SafetyLevel::Locked {
                    Some(classified.explanation.rule_code.clone())
                } else {
                    None
                },
            });

            if !is_orphan && size_bytes < min_large_file_bytes {
                continue;
            }

            let key = normalize_path_key(&path);
            if seen.insert(key) {
                on_item(&path);
                out.push(build_large_or_app_item(
                    &path,
                    true,
                    size_bytes,
                    modified_unix_sec,
                    classified,
                ));
            }
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn inspect_appdata_dirs<F>(
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    min_large_file_bytes: u64,
    target_filter: Option<&Path>,
    user_excluded: &NormalizedRoots,
    media_map: &DriveMediaMap,
    cancel_token: &AtomicBool,
    out: &mut Vec<ScanItem>,
    seen: &mut HashSet<String>,
    on_item: &mut F,
) where
    F: FnMut(&Path),
{
    let mut appdata_roots: Vec<(&Path, bool)> = Vec::new();
    if target_filter.is_none_or(|t| is_path_under_root(&env.local_app_data, t)) {
        appdata_roots.push((&env.local_app_data, true));
    }
    if normalize_path_key(&env.roaming_app_data) != normalize_path_key(&env.local_app_data)
        && target_filter.is_none_or(|t| is_path_under_root(&env.roaming_app_data, t))
    {
        appdata_roots.push((&env.roaming_app_data, false));
    }

    for (appdata_root, is_local) in appdata_roots {
        if cancel_token.load(Ordering::Acquire)
            || !appdata_root.is_dir()
            || is_reparse_point(appdata_root)
            || user_excluded.contains_path(appdata_root)
        {
            continue;
        }
        let appdata_workers = media_map.workers_for_path(appdata_root);
        let Ok(entries) = fs::read_dir(appdata_root) else {
            continue;
        };

        for entry in entries.flatten() {
            if cancel_token.load(Ordering::Acquire) {
                break;
            }
            let path = entry.path();
            if user_excluded.contains_path(&path) || is_reparse_or_cloud_placeholder(&path) {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            if !meta.is_dir() {
                continue;
            }

            let name_lower = path
                .file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if matches!(
                name_lower.as_str(),
                "packages" | "temp" | "legaeuy" | "com.legaeuy.app"
            ) {
                continue;
            }
            if is_pure_junk_root_dir(&path, env) {
                continue;
            }

            if is_local && name_lower == "programs" {
                inspect_appdata_container(
                    &path,
                    true,
                    env,
                    app_index,
                    active_process_paths,
                    min_large_file_bytes,
                    user_excluded,
                    appdata_workers,
                    cancel_token,
                    out,
                    seen,
                    on_item,
                );
                continue;
            }

            if is_local && name_lower == "microsoft" {
                inspect_appdata_container(
                    &path,
                    false,
                    env,
                    app_index,
                    active_process_paths,
                    min_large_file_bytes,
                    user_excluded,
                    appdata_workers,
                    cancel_token,
                    out,
                    seen,
                    on_item,
                );
                continue;
            }

            classify_and_push_appdata_dir(
                &path,
                &meta,
                env,
                app_index,
                active_process_paths,
                min_large_file_bytes,
                appdata_workers,
                cancel_token,
                out,
                seen,
                on_item,
            );
        }
    }
}

#[allow(clippy::too_many_arguments)]
fn inspect_appdata_container<F>(
    container_dir: &Path,
    is_programs_container: bool,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    min_large_file_bytes: u64,
    user_excluded: &NormalizedRoots,
    workers: usize,
    cancel_token: &AtomicBool,
    out: &mut Vec<ScanItem>,
    seen: &mut HashSet<String>,
    on_item: &mut F,
) where
    F: FnMut(&Path),
{
    let Ok(entries) = fs::read_dir(container_dir) else {
        return;
    };

    for entry in entries.flatten() {
        if cancel_token.load(Ordering::Acquire) {
            break;
        }
        let sub_path = entry.path();
        if user_excluded.contains_path(&sub_path) || is_reparse_or_cloud_placeholder(&sub_path) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&sub_path) else {
            continue;
        };
        if !meta.is_dir() {
            continue;
        }
        if is_pure_junk_root_dir(&sub_path, env) {
            continue;
        }
        if !is_programs_container {
            let sub_name_lower = sub_path
                .file_name()
                .and_then(|n| n.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if sub_name_lower == "windows" || match_system_lock(&sub_path, env).is_some() {
                continue;
            }
        }

        classify_and_push_appdata_dir(
            &sub_path,
            &meta,
            env,
            app_index,
            active_process_paths,
            min_large_file_bytes,
            workers,
            cancel_token,
            out,
            seen,
            on_item,
        );
    }
}

#[allow(clippy::too_many_arguments)]
fn classify_and_push_appdata_dir<F>(
    dir_path: &Path,
    meta: &fs::Metadata,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    min_large_file_bytes: u64,
    workers: usize,
    cancel_token: &AtomicBool,
    out: &mut Vec<ScanItem>,
    seen: &mut HashSet<String>,
    on_item: &mut F,
) where
    F: FnMut(&Path),
{
    let (size_bytes, _, cancelled) =
        directory_physical_size_with_workers(dir_path, workers, cancel_token);
    if cancelled || size_bytes < min_large_file_bytes {
        return;
    }

    let mut input = ClassifyInput::dir(dir_path);
    input.active_process_paths = active_process_paths;
    let classified = classify_item(&input, env, app_index);

    let key = normalize_path_key(dir_path);
    if seen.insert(key) {
        on_item(dir_path);
        out.push(build_large_or_app_item(
            dir_path,
            true,
            size_bytes,
            system_time_to_u64(meta.modified()),
            classified,
        ));
    }
}

fn collect_appdata_large_items_from_sections(
    sections: &[FolderTreeSection],
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    min_large_file_bytes: u64,
    out: &mut Vec<ScanItem>,
    seen: &mut HashSet<String>,
) {
    let mut dir_totals: HashMap<String, (PathBuf, u64, u64)> = HashMap::new();
    let local_key = normalize_path_key(&env.local_app_data);

    for section in sections {
        let is_local = normalize_path_key(&section.root_path) == local_key;
        for entry in &section.entries {
            let size = entry.physical_size;
            if size == 0 || (entry.is_dir && !entry.is_dev_artifact) {
                continue;
            }
            let Ok(rel) = entry.path.strip_prefix(&section.root_path) else {
                continue;
            };
            let mut comps = rel.components();
            let Some(first) = comps.next() else {
                continue;
            };
            let first_name = first.as_os_str().to_string_lossy();
            let first_lower = first_name.to_ascii_lowercase();
            if matches!(
                first_lower.as_str(),
                "packages" | "temp" | "legaeuy" | "com.legaeuy.app"
            ) {
                continue;
            }

            let target_dir = if is_local && matches!(first_lower.as_str(), "programs" | "microsoft") {
                let Some(second) = comps.next() else {
                    continue;
                };
                if first_lower == "microsoft"
                    && second
                        .as_os_str()
                        .to_string_lossy()
                        .eq_ignore_ascii_case("windows")
                {
                    continue;
                }
                section
                    .root_path
                    .join(first.as_os_str())
                    .join(second.as_os_str())
            } else {
                section.root_path.join(first.as_os_str())
            };

            if is_pure_junk_root_dir(&target_dir, env)
                || match_system_lock(&target_dir, env).is_some()
            {
                continue;
            }

            let key = normalize_path_key(&target_dir);
            let modified = entry.modified_unix_sec.max(0) as u64;
            let slot = dir_totals
                .entry(key)
                .or_insert_with(|| (target_dir, 0, modified));
            slot.1 = slot.1.saturating_add(size);
            slot.2 = slot.2.max(modified);
        }
    }

    for (key, (dir_path, size_bytes, modified_unix_sec)) in dir_totals {
        if size_bytes < min_large_file_bytes || !seen.insert(key) {
            continue;
        }
        let mut input = ClassifyInput::dir(&dir_path);
        input.active_process_paths = active_process_paths;
        let classified = classify_item(&input, env, app_index);
        out.push(build_large_or_app_item(
            &dir_path,
            true,
            size_bytes,
            modified_unix_sec,
            classified,
        ));
    }
}

/// Aggregates already-measured Phase 1 `junk_items` into lightweight [`ShallowDirSummary`]
/// entries so neither Quick Scan nor DeepDrive re-walks disposable cache roots or loses
/// their cleanable byte totals into the synthetic Windows tile.
fn build_junk_shallow_summaries(
    env: &ClassificationEnv,
    junk_items: &[ScanItem],
    include_non_pure_dir_items: bool,
) -> (Vec<ShallowDirSummary>, Vec<PathBuf>) {
    let ms_win = env.local_app_data.join("Microsoft").join("Windows");
    let packages = env.local_app_data.join("Packages");

    let mut pure_junk_roots: Vec<PathBuf> = Vec::new();
    let mut seen_roots: HashSet<String> = HashSet::new();
    let mut push_pure_root = |p: PathBuf| {
        let key = normalize_path_key(&p);
        if !key.is_empty() && seen_roots.insert(key) {
            pure_junk_roots.push(p);
        }
    };
    push_pure_root(env.temp_dir.clone());
    push_pure_root(env.local_app_data.join("Temp"));
    push_pure_root(env.local_app_data.join("CrashDumps"));
    for root in shader_cache_roots(env) {
        push_pure_root(root);
    }
    for root in dev_cache_roots(env) {
        push_pure_root(root);
    }

    let mut excluded_junk_dirs: Vec<PathBuf> = Vec::new();
    let mut seen_excluded: HashSet<String> = HashSet::new();
    let mut push_excluded = |p: &Path| {
        let key = normalize_path_key(p);
        if !key.is_empty() && seen_excluded.insert(key) {
            excluded_junk_dirs.push(p.to_path_buf());
        }
    };
    for root in &pure_junk_roots {
        push_excluded(root);
    }

    let mut summaries = Vec::new();
    let mut root_totals: HashMap<String, (PathBuf, u64, u64, u64)> = HashMap::new();
    for item in junk_items {
        let item_path = Path::new(&item.path);
        if is_path_under_root(item_path, &packages) || is_path_under_root(item_path, &ms_win) {
            continue;
        }
        if include_non_pure_dir_items {
            let under_appdata = is_path_under_root(item_path, &env.local_app_data)
                || is_path_under_root(item_path, &env.roaming_app_data);
            if !under_appdata {
                continue;
            }
        }

        if let Some(root) = pure_junk_roots
            .iter()
            .find(|r| is_path_under_root(item_path, r))
        {
            let key = normalize_path_key(root);
            let slot = root_totals
                .entry(key)
                .or_insert_with(|| (root.clone(), 0, 0, item.modified_unix_sec));
            slot.1 = slot.1.saturating_add(item.size_bytes);
            slot.2 = slot.2.saturating_add(1);
            slot.3 = slot.3.max(item.modified_unix_sec);
        } else if include_non_pure_dir_items && item.is_directory {
            push_excluded(item_path);
            summaries.push(ShallowDirSummary {
                path: item_path.to_path_buf(),
                display_name: None,
                size_bytes: item.size_bytes,
                item_count: 1,
                modified_unix_sec: item.modified_unix_sec,
                is_cloud_synced: item.explanation.is_cloud_synced,
                is_self_locked: false,
                self_locked_rule: None,
            });
        }
    }

    for (_, (path, size_bytes, item_count, modified_unix_sec)) in root_totals {
        if size_bytes == 0 {
            continue;
        }
        summaries.push(ShallowDirSummary {
            path,
            display_name: None,
            size_bytes,
            item_count,
            modified_unix_sec,
            is_cloud_synced: false,
            is_self_locked: false,
            self_locked_rule: None,
        });
    }

    (summaries, excluded_junk_dirs)
}

#[cfg(test)]
fn collect_quick_appdata_tree_sections<F>(
    env: &ClassificationEnv,
    junk_items: &[ScanItem],
    cancel_token: &AtomicBool,
    on_progress: &mut F,
) -> (Vec<FolderTreeSection>, Vec<ShallowDirSummary>)
where
    F: FnMut(&Path, u64, u64) + Send,
{
    collect_quick_appdata_tree_sections_with_exclusions(
        env,
        junk_items,
        &[],
        walker::recommended_scan_workers(),
        cancel_token,
        on_progress,
    )
}

fn collect_quick_appdata_tree_sections_with_exclusions<F>(
    env: &ClassificationEnv,
    junk_items: &[ScanItem],
    user_excluded_roots: &[PathBuf],
    workers: usize,
    cancel_token: &AtomicBool,
    on_progress: &mut F,
) -> (Vec<FolderTreeSection>, Vec<ShallowDirSummary>)
where
    F: FnMut(&Path, u64, u64) + Send,
{
    let user_excluded = NormalizedRoots::from_paths(user_excluded_roots);
    let mut sections = Vec::new();
    let ms_win = env.local_app_data.join("Microsoft").join("Windows");
    let packages = env.local_app_data.join("Packages");

    // Reuse sizes from Phase 1 `scan_junk` without any extra disk reads.
    let (mut summaries, excluded_junk_dirs) =
        build_junk_shallow_summaries(env, junk_items, true);

    let mut local_excluded = vec![ms_win.clone(), packages.clone()];
    let mut roaming_excluded = Vec::new();
    for dir in &excluded_junk_dirs {
        if is_path_under_root(dir, &env.local_app_data) {
            local_excluded.push(dir.clone());
        }
        if is_path_under_root(dir, &env.roaming_app_data) {
            roaming_excluded.push(dir.clone());
        }
    }

    for dir in user_excluded_roots {
        if is_path_under_root(dir, &env.local_app_data) {
            local_excluded.push(dir.clone());
        }
        if is_path_under_root(dir, &env.roaming_app_data) {
            roaming_excluded.push(dir.clone());
        }
    }

    let mut roots: Vec<(&str, &Path, Vec<PathBuf>)> = vec![(
        "AppData\\Local",
        &env.local_app_data,
        local_excluded,
    )];
    if normalize_path_key(&env.roaming_app_data) != normalize_path_key(&env.local_app_data) {
        roots.push(("AppData\\Roaming", &env.roaming_app_data, roaming_excluded));
    }

    let dev_names = default_dev_artifact_dir_names();

    struct AppDataCollector<'a, F> {
        entries: Vec<WalkEntry>,
        on_progress: &'a mut F,
    }

    for (label, root_path, excluded_roots) in roots {
        if cancel_token.load(Ordering::Acquire)
            || !root_path.is_dir()
            || is_reparse_point(root_path)
            || user_excluded.contains_path(root_path)
        {
            continue;
        }
        on_progress(root_path, 0, 0);
        let collector = Mutex::new(AppDataCollector {
            entries: Vec::new(),
            on_progress: &mut *on_progress,
        });
        let options = WalkOptions {
            max_depth: None,
            cloud_roots: env.cloud_roots.clone(),
            excluded_roots,
            excluded_dir_names: Vec::new(),
            dev_artifact_dir_names: dev_names.clone(),
            compute_physical_size: true,
            emit_dirs: true,
        };
        walk_safe_parallel(root_path, &options, workers, cancel_token, |batch| {
            if batch.is_empty() || cancel_token.load(Ordering::Acquire) {
                return;
            }
            let filtered_batch: Vec<WalkEntry> = if user_excluded.is_empty() {
                batch
            } else {
                batch
                    .into_iter()
                    .filter(|entry| !user_excluded.contains_path(&entry.path))
                    .collect()
            };
            if filtered_batch.is_empty() {
                return;
            }
            let mut batch_files = 0u64;
            let mut batch_bytes = 0u64;
            let mut sample_path: Option<PathBuf> = None;
            for entry in &filtered_batch {
                if entry.is_dir {
                    if entry.is_dev_artifact {
                        batch_files = batch_files.saturating_add(entry.dev_artifact_item_count);
                        batch_bytes = batch_bytes.saturating_add(entry.physical_size);
                        if sample_path.is_none() {
                            sample_path = Some(entry.path.clone());
                        }
                    }
                } else {
                    batch_files += 1;
                    batch_bytes = batch_bytes.saturating_add(entry.physical_size);
                    if sample_path.is_none() {
                        sample_path = Some(entry.path.clone());
                    }
                }
            }
            if sample_path.is_none() {
                sample_path = filtered_batch.first().map(|e| e.path.clone());
            }
            if let Ok(mut guard) = collector.lock() {
                if let Some(ref p) = sample_path {
                    (guard.on_progress)(p, batch_files, batch_bytes);
                }
                guard.entries.extend(filtered_batch);
            }
        });
        let entries = collector
            .into_inner()
            .map(|c| c.entries)
            .unwrap_or_default();
        sections.push(FolderTreeSection {
            label: label.to_string(),
            root_path: root_path.to_path_buf(),
            entries,
        });
    }

    // Record heavy locked AppData\Local subtrees as lightweight locked markers without
    // recursively walking tens of thousands of Store/system files during Quick Scan.
    // Safe caches inside Packages (AC\INetCache, TempState, Teams WebView) are still
    // collected directly via strict allowlists in `scan_junk`, and DeepDrive covers their
    // total footprint through the synthetic Windows tile.
    for (path, rule_code) in [(&ms_win, "SR-SYS-MSFT"), (&packages, "SR-APP-MSIX")] {
        if cancel_token.load(Ordering::Acquire) || !path.is_dir() || is_reparse_point(path) {
            continue;
        }
        let modified_unix_sec = fs::symlink_metadata(path)
            .map(|m| system_time_to_u64(m.modified()))
            .unwrap_or(0);
        on_progress(path, 0, 0);
        summaries.push(ShallowDirSummary {
            path: path.clone(),
            display_name: None,
            size_bytes: 0,
            item_count: 0,
            modified_unix_sec,
            is_cloud_synced: false,
            is_self_locked: true,
            self_locked_rule: Some(rule_code.to_string()),
        });
    }

    (sections, summaries)
}

#[allow(clippy::too_many_arguments)]
fn collect_walk_findings<F>(
    root: &Path,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    active_process_paths: &[PathBuf],
    min_large_file_bytes: u64,
    min_duplicate_bytes: u64,
    user_excluded_roots: &[PathBuf],
    workers: usize,
    cancel_token: &AtomicBool,
    large_out: &mut Vec<ScanItem>,
    seen_large: &mut HashSet<String>,
    dup_out: &mut Vec<DuplicateCandidate>,
    seen_dup: &mut HashSet<String>,
    tree_entries_out: &mut Vec<WalkEntry>,
    on_file: &mut F,
) where
    F: FnMut(&Path, u64, u64) + Send,
{
    let user_excluded = NormalizedRoots::from_paths(user_excluded_roots);
    if !root.is_dir() || is_reparse_point(root) || user_excluded.contains_path(root) {
        return;
    }

    // Exclude OS-locked, already-handled, and volatile internal roots unless explicitly targeted.
    let mut candidate_excluded_roots = vec![
        env.windows_dir.clone(),
        env.program_files.clone(),
        env.program_files_x86.clone(),
        env.program_data.clone(),
        env.program_files.join("WindowsApps"),
        env.local_app_data.join("Microsoft").join("Windows"),
        env.local_app_data.join("Packages"),
        env.temp_dir.clone(),
        env.local_app_data.join("Temp"),
        env.local_app_data.join("CrashDumps"),
        root.join("$Recycle.Bin"),
        root.join("System Volume Information"),
        root.join("Recovery"),
    ];
    candidate_excluded_roots.extend(shader_cache_roots(env));
    candidate_excluded_roots.extend(dev_cache_roots(env));
    let mut excluded_roots: Vec<PathBuf> = candidate_excluded_roots
        .into_iter()
        .filter(|excluded| !is_path_under_root(root, excluded))
        .collect();
    // User exclusions always win regardless of the targeted scan root.
    excluded_roots.extend(user_excluded_roots.iter().cloned());

    let options = WalkOptions {
        max_depth: None,
        cloud_roots: env.cloud_roots.clone(),
        excluded_roots,
        excluded_dir_names: Vec::new(),
        dev_artifact_dir_names: default_dev_artifact_dir_names(),
        compute_physical_size: true,
        emit_dirs: true,
    };

    let min_interesting_bytes = min_duplicate_bytes.min(min_large_file_bytes);

    struct WalkCollector<'a, F> {
        large_out: &'a mut Vec<ScanItem>,
        seen_large: &'a mut HashSet<String>,
        dup_out: &'a mut Vec<DuplicateCandidate>,
        seen_dup: &'a mut HashSet<String>,
        tree_entries_out: &'a mut Vec<WalkEntry>,
        on_file: &'a mut F,
    }

    let collector = Mutex::new(WalkCollector {
        large_out,
        seen_large,
        dup_out,
        seen_dup,
        tree_entries_out,
        on_file,
    });

    walk_safe_parallel(root, &options, workers, cancel_token, |batch| {
        if batch.is_empty() || cancel_token.load(Ordering::Acquire) {
            return;
        }

        let mut local_dups: Vec<DuplicateCandidate> = Vec::new();
        let mut local_large: Vec<ScanItem> = Vec::new();
        let mut local_tree_entries: Vec<WalkEntry> = Vec::with_capacity(batch.len());
        let mut batch_files = 0u64;
        let mut batch_bytes = 0u64;
        let mut sample_path: Option<PathBuf> = None;

        for entry in batch {
            if cancel_token.load(Ordering::Acquire) {
                return;
            }
            if user_excluded.contains_path(&entry.path) {
                continue;
            }
            if entry.is_dir {
                if entry.is_dev_artifact {
                    batch_files = batch_files.saturating_add(entry.dev_artifact_item_count);
                    batch_bytes = batch_bytes.saturating_add(entry.physical_size);
                    if sample_path.is_none() {
                        sample_path = Some(entry.path.clone());
                    }
                }
                // Directories (including dev artifact summaries) go only to FolderTreeStore,
                // never to duplicate candidates or flat large_and_app_items.
                local_tree_entries.push(entry);
                continue;
            }

            batch_files += 1;
            batch_bytes = batch_bytes.saturating_add(entry.physical_size);
            if sample_path.is_none() {
                sample_path = Some(entry.path.clone());
            }

            let entry_path = entry.path.clone();
            let entry_phys = entry.physical_size;
            let entry_mod = entry.modified_unix_sec.max(0) as u64;
            let entry_created = entry.created_unix_sec.max(0) as u64;
            let entry_cloud = entry.is_cloud_synced;
            local_tree_entries.push(entry);

            // Fast path: skip path normalization, system lock checks, and HashSet insertions
            // for small files below both duplicate and large-file thresholds.
            if entry_phys < min_interesting_bytes {
                continue;
            }
            if match_system_lock(&entry_path, env).is_some() {
                continue;
            }

            if entry_phys >= min_duplicate_bytes {
                local_dups.push(DuplicateCandidate {
                    path: entry_path.clone(),
                    size_bytes: entry_phys,
                    modified_unix_sec: entry_mod,
                    created_unix_sec: entry_created,
                    is_cloud_synced: entry_cloud,
                });
            }

            if entry_phys >= min_large_file_bytes {
                let mut input = ClassifyInput::file(&entry_path);
                input.is_cloud_synced = entry_cloud;
                input.active_process_paths = active_process_paths;
                let classified = classify_item(&input, env, app_index);
                local_large.push(build_large_or_app_item(
                    &entry_path,
                    false,
                    entry_phys,
                    entry_mod,
                    classified,
                ));
            }
        }

        if let Ok(mut guard) = collector.lock() {
            if let Some(ref p) = sample_path {
                (guard.on_file)(p, batch_files, batch_bytes);
            }
            guard.tree_entries_out.extend(local_tree_entries);
            for cand in local_dups {
                let key = normalize_path_key(&cand.path);
                if guard.seen_dup.insert(key) {
                    guard.dup_out.push(cand);
                }
            }
            for item in local_large {
                let key = normalize_path_key(Path::new(&item.path));
                if guard.seen_large.insert(key) {
                    guard.large_out.push(item);
                }
            }
        }
    });
}

fn quick_scan_user_roots(env: &ClassificationEnv) -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if env.downloads_dir.is_dir() && !is_reparse_point(&env.downloads_dir) {
        roots.push(env.downloads_dir.clone());
    }
    let profile_dir = if env.user_profile.is_dir() {
        Some(env.user_profile.as_path())
    } else {
        env.downloads_dir.parent()
    };
    if let Some(profile_dir) = profile_dir {
        for sub in ["Documents", "Desktop", "Pictures", "Videos", "Music"] {
            let candidate = profile_dir.join(sub);
            if candidate.is_dir() && !is_reparse_point(&candidate) {
                roots.push(candidate);
            }
        }
    }
    roots
}

fn build_large_or_app_item(
    path: &Path,
    is_directory: bool,
    size_bytes: u64,
    modified_unix_sec: u64,
    classified: crate::classifier::ClassificationResult,
) -> ScanItem {
    let display_name = path
        .file_name()
        .and_then(|n| n.to_str())
        .map(str::to_string)
        .unwrap_or_else(|| path.to_string_lossy().into_owned());
    let parent_dir = path
        .parent()
        .map(|p| p.to_string_lossy().into_owned())
        .unwrap_or_default();

    ScanItem {
        id: Uuid::new_v4().to_string(),
        path: path.to_string_lossy().into_owned(),
        display_name,
        parent_dir,
        is_directory,
        size_bytes,
        modified_unix_sec,
        category: FindingCategory::LargeAndApps,
        safety_level: classified.safety_level,
        explanation: classified.explanation,
        // Per PRD Section 5.1: Large & Apps items always wait for explicit user review.
        default_checked: false,
        associated_process: classified.associated_process,
    }
}

fn compute_total_safe_reclaimable(
    junk_items: &[ScanItem],
    large_and_app_items: &[ScanItem],
    duplicate_groups: &[crate::models::DuplicateGroup],
) -> u64 {
    let mut total = 0u64;
    for item in junk_items.iter().chain(large_and_app_items.iter()) {
        if item.safety_level == SafetyLevel::SafeToDelete {
            total = total.saturating_add(item.size_bytes);
        }
    }
    for group in duplicate_groups {
        for member in &group.members {
            if member.id != group.kept_item_id && member.safety_level == SafetyLevel::SafeToDelete {
                total = total.saturating_add(member.size_bytes);
            }
        }
    }
    total
}

fn system_time_to_u64(time: std::io::Result<SystemTime>) -> u64 {
    time.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
#[path = "scanner_tests.rs"]
mod tests;
