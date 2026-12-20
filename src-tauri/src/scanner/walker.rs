use std::ffi::OsStr;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::{Arc, Condvar, Mutex};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use walkdir::WalkDir;

#[cfg(windows)]
use std::os::windows::ffi::{OsStrExt, OsStringExt};
#[cfg(windows)]
use std::os::windows::fs::MetadataExt;
#[cfg(windows)]
use windows::core::PCWSTR;
#[cfg(windows)]
use windows::Win32::Foundation::{
    GetLastError, SetLastError, ERROR_NO_MORE_FILES, FILETIME, HANDLE, NO_ERROR,
};
#[cfg(windows)]
use windows::Win32::Storage::FileSystem::{
    FindClose, FindExInfoBasic, FindExSearchNameMatch, FindFirstFileExW, FindNextFileW,
    GetCompressedFileSizeW, FILE_ATTRIBUTE_DIRECTORY, FIND_FIRST_EX_LARGE_FETCH,
    INVALID_FILE_SIZE, WIN32_FIND_DATAW,
};

/// Windows `FILE_ATTRIBUTE_SPARSE_FILE` (physical size on disk may be smaller than logical size).
pub const FILE_ATTRIBUTE_SPARSE_FILE: u32 = 0x0000_0200;
/// Windows `FILE_ATTRIBUTE_REPARSE_POINT` (junctions, symlinks, mount points).
pub const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;
/// Windows `FILE_ATTRIBUTE_COMPRESSED` (NTFS-compressed file; physical size differs from logical).
pub const FILE_ATTRIBUTE_COMPRESSED: u32 = 0x0000_0800;
/// Windows `FILE_ATTRIBUTE_OFFLINE` (file data is not immediately available locally).
pub const FILE_ATTRIBUTE_OFFLINE: u32 = 0x0000_1000;
/// Windows `FILE_ATTRIBUTE_RECALL_ON_OPEN` (cloud placeholder recalled on handle open).
pub const FILE_ATTRIBUTE_RECALL_ON_OPEN: u32 = 0x0004_0000;
/// Windows `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS` (OneDrive Files On-Demand placeholder).
pub const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;

const CLOUD_PLACEHOLDER_MASK: u32 =
    FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_OPEN | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS;

const PHYSICAL_SIZE_QUERY_MASK: u32 = FILE_ATTRIBUTE_SPARSE_FILE | FILE_ATTRIBUTE_COMPRESSED;

const PARALLEL_BATCH_FLUSH_SIZE: usize = 2048;
const PARALLEL_WAIT_SLICE: Duration = Duration::from_millis(25);
const HDD_MAX_WORKERS: usize = 1;

/// Physical storage media classification used to throttle I/O concurrency on rotational drives.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum StorageMediaKind {
    Hdd,
    Ssd,
    Unknown,
}

#[inline]
fn compute_recommended_workers(available: usize) -> usize {
    available.saturating_sub(1).clamp(1, 8)
}

#[inline]
fn compute_recommended_workers_for_media(available: usize, media: StorageMediaKind) -> usize {
    match media {
        StorageMediaKind::Hdd => HDD_MAX_WORKERS,
        StorageMediaKind::Ssd | StorageMediaKind::Unknown => compute_recommended_workers(available),
    }
}

/// Returns a balanced worker thread count that leaves at least one logical thread free
/// for Windows and the UI while capping concurrency at 8 workers.
///
/// Examples: 1-2 threads -> 1, 4 threads -> 3, 8 threads -> 7, 12+ threads -> 8.
#[inline]
pub fn recommended_scan_workers() -> usize {
    let available = std::thread::available_parallelism()
        .map(|n| n.get())
        .unwrap_or(2);
    compute_recommended_workers(available)
}

/// Per-scan snapshot mapping mounted drive roots to their detected storage media kind
/// (`HDD`, `SSD`, or `Unknown`), avoiding repeated OS queries inside tight walk loops.
#[derive(Debug, Default, Clone)]
pub struct DriveMediaMap {
    /// Sorted longest mount prefix first so nested mount points match accurately.
    entries: Vec<(String, StorageMediaKind)>,
}

impl DriveMediaMap {
    /// Queries mounted disks once via `sysinfo` (which uses `StorageDeviceSeekPenaltyProperty`
    /// on Windows to distinguish rotational HDDs from SSD/NVMe drives).
    pub fn from_system() -> Self {
        use sysinfo::{DiskKind, Disks};

        let disks = Disks::new_with_refreshed_list();
        let entries = disks
            .list()
            .iter()
            .map(|disk| {
                let kind = match disk.kind() {
                    DiskKind::HDD => StorageMediaKind::Hdd,
                    DiskKind::SSD => StorageMediaKind::Ssd,
                    DiskKind::Unknown(_) => StorageMediaKind::Unknown,
                };
                (disk.mount_point().to_path_buf(), kind)
            })
            .collect();
        Self::from_entries(entries)
    }

    /// Builds a media map from explicit `(mount_point, kind)` pairs (useful for deterministic tests).
    pub fn from_entries(entries: Vec<(PathBuf, StorageMediaKind)>) -> Self {
        let mut normalized: Vec<(String, StorageMediaKind)> = entries
            .into_iter()
            .map(|(path, kind)| (normalize_path_key(&path), kind))
            .filter(|(key, _)| !key.is_empty())
            .collect();
        normalized.sort_by_key(|(key, _)| std::cmp::Reverse(key.len()));
        Self {
            entries: normalized,
        }
    }

    /// Returns the detected storage media for the drive containing `path`.
    pub fn media_for_path(&self, path: &Path) -> StorageMediaKind {
        let path_key = normalize_path_key(path);
        if path_key.is_empty() {
            return StorageMediaKind::Unknown;
        }
        self.entries
            .iter()
            .find(|(mount_key, _)| is_normalized_key_under_root(&path_key, mount_key))
            .map(|(_, kind)| *kind)
            .unwrap_or(StorageMediaKind::Unknown)
    }

    /// Returns the recommended worker thread count for scanning `path` based on its media kind.
    pub fn workers_for_path(&self, path: &Path) -> usize {
        let available = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(2);
        compute_recommended_workers_for_media(available, self.media_for_path(path))
    }

    /// Returns the safest (minimum) worker count across a collection of paths.
    /// If any path resides on a rotational HDD, concurrency is throttled to `HDD_MAX_WORKERS`.
    pub fn workers_for_paths<'a>(&self, paths: impl IntoIterator<Item = &'a Path>) -> usize {
        let available = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(2);
        let default_workers = compute_recommended_workers(available);
        paths
            .into_iter()
            .map(|p| compute_recommended_workers_for_media(available, self.media_for_path(p)))
            .min()
            .unwrap_or(default_workers)
    }
}

/// Configuration for [`walk_safe`] and [`walk_safe_parallel`].
#[derive(Debug, Clone)]
pub struct WalkOptions {
    pub max_depth: Option<usize>,
    pub cloud_roots: Vec<PathBuf>,
    pub excluded_roots: Vec<PathBuf>,
    /// Case-insensitive exact directory names to skip when descending completely.
    pub excluded_dir_names: Vec<String>,
    /// Case-insensitive exact directory names summarized as a single directory entry
    /// via [`directory_physical_size`] without emitting inner files (e.g. `node_modules`, `target`).
    pub dev_artifact_dir_names: Vec<String>,
    pub compute_physical_size: bool,
    pub emit_dirs: bool,
}

impl Default for WalkOptions {
    fn default() -> Self {
        Self {
            max_depth: None,
            cloud_roots: detect_cloud_roots(),
            excluded_roots: Vec::new(),
            excluded_dir_names: Vec::new(),
            dev_artifact_dir_names: Vec::new(),
            compute_physical_size: true,
            emit_dirs: false,
        }
    }
}

/// Metadata snapshot for a single safe entry yielded by [`walk_safe`] or [`walk_safe_parallel`].
#[derive(Debug, Clone)]
pub struct WalkEntry {
    pub path: PathBuf,
    pub is_dir: bool,
    pub logical_size: u64,
    pub physical_size: u64,
    pub modified_unix_sec: i64,
    pub created_unix_sec: i64,
    pub is_cloud_synced: bool,
    pub is_dev_artifact: bool,
    pub dev_artifact_item_count: u64,
}

/// Summary counters returned when [`walk_safe`] or [`walk_safe_parallel`] finishes or is cancelled.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct WalkStats {
    pub visited_files: u64,
    pub visited_dirs: u64,
    pub skipped_reparse_points: u64,
    pub skipped_cloud_placeholders: u64,
    pub skipped_errors: u64,
    pub cancelled: bool,
}

impl WalkStats {
    fn merge_from(&mut self, other: &WalkStats) {
        self.visited_files = self.visited_files.saturating_add(other.visited_files);
        self.visited_dirs = self.visited_dirs.saturating_add(other.visited_dirs);
        self.skipped_reparse_points = self
            .skipped_reparse_points
            .saturating_add(other.skipped_reparse_points);
        self.skipped_cloud_placeholders = self
            .skipped_cloud_placeholders
            .saturating_add(other.skipped_cloud_placeholders);
        self.skipped_errors = self.skipped_errors.saturating_add(other.skipped_errors);
        self.cancelled |= other.cancelled;
    }
}

/// Returns true if the Windows attribute bitmask marks a reparse point (junction/symlink).
#[inline]
pub fn is_reparse_point_attr(attrs: u32) -> bool {
    (attrs & FILE_ATTRIBUTE_REPARSE_POINT) != 0
}

/// Returns true if the Windows attribute bitmask marks a cloud-only placeholder file.
#[inline]
pub fn is_cloud_placeholder_attr(attrs: u32) -> bool {
    (attrs & CLOUD_PLACEHOLDER_MASK) != 0
}

/// Returns true only when `GetCompressedFileSizeW` is needed (NTFS compressed or sparse file).
/// Normal uncompressed files always have `physical_size == logical_size`.
#[inline]
pub fn needs_compressed_size_query(attrs: u32) -> bool {
    (attrs & PHYSICAL_SIZE_QUERY_MASK) != 0
}

/// Checks whether `path` is a reparse point or symlink without following it.
pub fn is_reparse_point(path: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    #[cfg(windows)]
    {
        is_reparse_point_attr(meta.file_attributes()) || meta.file_type().is_symlink()
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

/// Checks whether `path` is a cloud-only placeholder without opening file contents.
pub fn is_cloud_placeholder(path: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    #[cfg(windows)]
    {
        is_cloud_placeholder_attr(meta.file_attributes())
    }
    #[cfg(not(windows))]
    {
        let _ = meta;
        false
    }
}

/// Checks both reparse point and cloud-only placeholder flags in a single `symlink_metadata` call.
pub fn is_reparse_or_cloud_placeholder(path: &Path) -> bool {
    let Ok(meta) = fs::symlink_metadata(path) else {
        return false;
    };
    #[cfg(windows)]
    {
        let attrs = meta.file_attributes();
        is_reparse_point_attr(attrs)
            || is_cloud_placeholder_attr(attrs)
            || meta.file_type().is_symlink()
    }
    #[cfg(not(windows))]
    {
        meta.file_type().is_symlink()
    }
}

/// Normalizes a Windows path into a lowercase comparison key without trailing separators.
pub fn normalize_path_key(path: &Path) -> String {
    let raw = path.to_string_lossy().replace('/', "\\");
    let stripped = raw.strip_prefix(r"\\?\").unwrap_or(&raw);
    let lower = stripped.to_ascii_lowercase();
    if lower.len() > 3 && lower.ends_with('\\') {
        lower.trim_end_matches('\\').to_string()
    } else {
        lower
    }
}

#[inline]
fn is_normalized_key_under_root(path_key: &str, root_key: &str) -> bool {
    if root_key.is_empty() {
        return false;
    }
    if path_key == root_key {
        return true;
    }
    if root_key.ends_with('\\') {
        path_key.starts_with(root_key)
    } else {
        path_key.len() > root_key.len()
            && path_key.starts_with(root_key)
            && path_key.as_bytes()[root_key.len()] == b'\\'
    }
}

/// Pre-normalized list of root paths so traversal loops avoid re-normalizing roots on every file.
#[derive(Debug, Default, Clone)]
pub struct NormalizedRoots {
    keys: Vec<String>,
}

impl NormalizedRoots {
    pub fn from_paths(roots: &[PathBuf]) -> Self {
        let keys = roots
            .iter()
            .map(|r| normalize_path_key(r))
            .filter(|k| !k.is_empty())
            .collect();
        Self { keys }
    }

    #[inline]
    pub fn is_empty(&self) -> bool {
        self.keys.is_empty()
    }

    #[inline]
    pub fn contains_key(&self, path_key: &str) -> bool {
        self.keys
            .iter()
            .any(|root_key| is_normalized_key_under_root(path_key, root_key))
    }

    #[inline]
    pub fn contains_path(&self, path: &Path) -> bool {
        if self.keys.is_empty() {
            return false;
        }
        let path_key = normalize_path_key(path);
        self.contains_key(&path_key)
    }
}

#[inline]
fn is_excluded_name(name: &OsStr, excluded_names: &[String]) -> bool {
    if excluded_names.is_empty() {
        return false;
    }
    let Some(name_str) = name.to_str() else {
        return false;
    };
    excluded_names
        .iter()
        .any(|excluded| name_str.eq_ignore_ascii_case(excluded))
}

#[inline]
fn is_excluded_dir_name(path: &Path, excluded_names: &[String]) -> bool {
    let Some(name) = path.file_name() else {
        return false;
    };
    is_excluded_name(name, excluded_names)
}

/// Returns true if `path` equals `root` or lies strictly inside `root` (case-insensitive).
pub fn is_path_under_root(path: &Path, root: &Path) -> bool {
    let path_key = normalize_path_key(path);
    let root_key = normalize_path_key(root);
    is_normalized_key_under_root(&path_key, &root_key)
}

/// Returns true if `path` matches or is contained within any path in `roots`.
pub fn is_under_any_root(path: &Path, roots: &[PathBuf]) -> bool {
    if roots.is_empty() {
        return false;
    }
    let path_key = normalize_path_key(path);
    roots
        .iter()
        .any(|root| is_normalized_key_under_root(&path_key, &normalize_path_key(root)))
}

/// Detects active OneDrive sync roots from standard Windows environment variables.
pub fn detect_cloud_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    for var in ["OneDrive", "OneDriveConsumer", "OneDriveCommercial"] {
        if let Ok(val) = std::env::var(var) {
            let trimmed = val.trim();
            if trimmed.is_empty() {
                continue;
            }
            let candidate = PathBuf::from(trimmed);
            let candidate_key = normalize_path_key(&candidate);
            let already_present = roots
                .iter()
                .any(|existing: &PathBuf| normalize_path_key(existing) == candidate_key);
            if !already_present {
                roots.push(candidate);
            }
        }
    }
    roots
}

/// Returns the actual physical disk size of a file via `GetCompressedFileSizeW` on Windows,
/// falling back to `logical_size` if the Win32 call fails.
pub fn physical_file_size(path: &Path, logical_size: u64) -> u64 {
    #[cfg(windows)]
    {
        let wide = encode_wide_null(path);
        let mut high: u32 = 0;

        // SAFETY: `wide` is an owned null-terminated UTF-16 buffer valid for the duration
        // of the call, and `high` is a valid aligned mutable `u32` on the stack.
        // We clear thread-local last error first so `INVALID_FILE_SIZE` is disambiguated
        // accurately per Microsoft documentation for `GetCompressedFileSizeW`.
        unsafe {
            SetLastError(NO_ERROR);
            let low = GetCompressedFileSizeW(PCWSTR(wide.as_ptr()), Some(&mut high));
            if low == INVALID_FILE_SIZE && GetLastError() != NO_ERROR {
                return logical_size;
            }
            ((u64::from(high)) << 32) | u64::from(low)
        }
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        logical_size
    }
}

/// Fast physical size resolver that avoids the `GetCompressedFileSizeW` kernel syscall
/// on ordinary uncompressed, non-sparse files (>99% of files on Windows NTFS).
#[inline]
pub fn physical_file_size_with_attrs(path: &Path, logical_size: u64, attrs: u32) -> u64 {
    #[cfg(windows)]
    {
        if needs_compressed_size_query(attrs) {
            physical_file_size(path, logical_size)
        } else {
            logical_size
        }
    }
    #[cfg(not(windows))]
    {
        let _ = (path, attrs);
        logical_size
    }
}

/// Reads physical file size using an already-fetched `fs::Metadata` without extra syscalls
/// unless the file carries NTFS compressed/sparse attributes.
#[inline]
pub fn physical_file_size_from_meta(path: &Path, meta: &fs::Metadata) -> u64 {
    let logical_size = meta.len();
    #[cfg(windows)]
    {
        physical_file_size_with_attrs(path, logical_size, meta.file_attributes())
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        logical_size
    }
}

#[cfg(windows)]
fn encode_wide_null(path: &Path) -> Vec<u16> {
    let mut wide: Vec<u16> = path.as_os_str().encode_wide().collect();
    wide.push(0);
    wide
}

fn system_time_to_unix_sec(time: std::io::Result<SystemTime>) -> i64 {
    time.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs() as i64)
        .unwrap_or(0)
}

#[inline]
fn metadata_flags(meta: &fs::Metadata, fallback_symlink: bool) -> (bool, bool, u32) {
    #[cfg(windows)]
    {
        let attrs = meta.file_attributes();
        (
            is_reparse_point_attr(attrs) || fallback_symlink || meta.file_type().is_symlink(),
            is_cloud_placeholder_attr(attrs),
            attrs,
        )
    }
    #[cfg(not(windows))]
    {
        (fallback_symlink || meta.file_type().is_symlink(), false, 0)
    }
}

/// Safely traverses `root` sequentially without following NTFS junctions/reparse points and without
/// opening cloud-only placeholder files. Checks `cancel_token` on every iteration.
pub fn walk_safe<F>(
    root: &Path,
    options: &WalkOptions,
    cancel_token: &AtomicBool,
    mut on_entry: F,
) -> WalkStats
where
    F: FnMut(WalkEntry),
{
    let mut stats = WalkStats::default();
    if cancel_token.load(Ordering::Acquire) {
        stats.cancelled = true;
        return stats;
    }

    let excluded_roots = NormalizedRoots::from_paths(&options.excluded_roots);
    let cloud_roots = NormalizedRoots::from_paths(&options.cloud_roots);

    let mut builder = WalkDir::new(root).follow_links(false);
    if let Some(depth) = options.max_depth {
        builder = builder.max_depth(depth);
    }

    let mut iter = builder.into_iter();
    while let Some(next_item) = iter.next() {
        if cancel_token.load(Ordering::Acquire) {
            stats.cancelled = true;
            break;
        }

        let entry = match next_item {
            Ok(e) => e,
            Err(_) => {
                stats.skipped_errors += 1;
                continue;
            }
        };

        let meta = match entry.metadata() {
            Ok(m) => m,
            Err(_) => {
                stats.skipped_errors += 1;
                continue;
            }
        };

        let walkdir_is_dir = entry.file_type().is_dir();
        let (is_reparse, is_cloud_only, attrs) = metadata_flags(&meta, entry.path_is_symlink());

        if is_cloud_only {
            stats.skipped_cloud_placeholders += 1;
            if walkdir_is_dir {
                iter.skip_current_dir();
            }
            continue;
        }

        if is_reparse {
            stats.skipped_reparse_points += 1;
            if walkdir_is_dir {
                iter.skip_current_dir();
            }
            continue;
        }

        let path = entry.path();
        if walkdir_is_dir {
            if entry.depth() > 0 {
                if is_excluded_dir_name(path, &options.excluded_dir_names)
                    || excluded_roots.contains_path(path)
                {
                    iter.skip_current_dir();
                    continue;
                }
                if is_excluded_dir_name(path, &options.dev_artifact_dir_names) {
                    let (phys_bytes, file_count, cancelled) =
                        directory_physical_size_single_thread(path, cancel_token);
                    if cancelled {
                        stats.cancelled = true;
                        iter.skip_current_dir();
                        break;
                    }
                    stats.visited_dirs += 1;
                    stats.visited_files = stats.visited_files.saturating_add(file_count);
                    on_entry(WalkEntry {
                        path: path.to_path_buf(),
                        is_dir: true,
                        logical_size: phys_bytes,
                        physical_size: phys_bytes,
                        modified_unix_sec: system_time_to_unix_sec(meta.modified()),
                        created_unix_sec: system_time_to_unix_sec(meta.created()),
                        is_cloud_synced: cloud_roots.contains_path(path),
                        is_dev_artifact: true,
                        dev_artifact_item_count: file_count,
                    });
                    iter.skip_current_dir();
                    continue;
                }
            }
            stats.visited_dirs += 1;
            if options.emit_dirs {
                on_entry(WalkEntry {
                    path: path.to_path_buf(),
                    is_dir: true,
                    logical_size: 0,
                    physical_size: 0,
                    modified_unix_sec: system_time_to_unix_sec(meta.modified()),
                    created_unix_sec: system_time_to_unix_sec(meta.created()),
                    is_cloud_synced: cloud_roots.contains_path(path),
                    is_dev_artifact: false,
                    dev_artifact_item_count: 0,
                });
            }
            continue;
        }

        if !meta.is_file() {
            continue;
        }

        let logical_size = meta.len();
        let physical_size = if options.compute_physical_size {
            physical_file_size_with_attrs(path, logical_size, attrs)
        } else {
            logical_size
        };

        stats.visited_files += 1;
        on_entry(WalkEntry {
            path: path.to_path_buf(),
            is_dir: false,
            logical_size,
            physical_size,
            modified_unix_sec: system_time_to_unix_sec(meta.modified()),
            created_unix_sec: system_time_to_unix_sec(meta.created()),
            is_cloud_synced: cloud_roots.contains_path(path),
            is_dev_artifact: false,
            dev_artifact_item_count: 0,
        });
    }

    stats
}

#[cfg(windows)]
struct FindHandle(HANDLE);

#[cfg(windows)]
impl Drop for FindHandle {
    fn drop(&mut self) {
        // SAFETY: `self.0` was returned by a successful `FindFirstFileExW` call and has
        // not been closed yet because `FindHandle` owns it exclusively.
        unsafe {
            let _ = FindClose(self.0);
        }
    }
}

#[cfg(windows)]
#[inline]
fn filetime_to_unix_sec(ft: FILETIME) -> i64 {
    const WINDOWS_TO_UNIX_EPOCH_SECS: u64 = 11_644_473_600;
    let ticks = (u64::from(ft.dwHighDateTime) << 32) | u64::from(ft.dwLowDateTime);
    let secs = ticks / 10_000_000;
    secs.saturating_sub(WINDOWS_TO_UNIX_EPOCH_SECS) as i64
}

#[cfg(windows)]
fn build_find_pattern(dir_path: &Path) -> Vec<u16> {
    let mut wide: Vec<u16> = dir_path.as_os_str().encode_wide().collect();
    while wide.last() == Some(&(b'\\' as u16)) || wide.last() == Some(&(b'/' as u16)) {
        if wide.len() <= 3 && wide.get(1) == Some(&(b':' as u16)) {
            break;
        }
        wide.pop();
    }
    let has_extended = wide.len() >= 4
        && wide[0] == b'\\' as u16
        && wide[1] == b'\\' as u16
        && wide[2] == b'?' as u16
        && wide[3] == b'\\' as u16;
    if !has_extended && wide.len() >= 240 {
        if wide.len() >= 2 && wide[0] == b'\\' as u16 && wide[1] == b'\\' as u16 {
            let mut prefixed = Vec::with_capacity(wide.len() + 8);
            prefixed.extend_from_slice(&[
                b'\\' as u16,
                b'\\' as u16,
                b'?' as u16,
                b'\\' as u16,
                b'U' as u16,
                b'N' as u16,
                b'C' as u16,
                b'\\' as u16,
            ]);
            prefixed.extend_from_slice(&wide[2..]);
            wide = prefixed;
        } else if wide.get(1) == Some(&(b':' as u16)) {
            let mut prefixed = Vec::with_capacity(wide.len() + 4);
            prefixed.extend_from_slice(&[b'\\' as u16, b'\\' as u16, b'?' as u16, b'\\' as u16]);
            prefixed.extend_from_slice(&wide);
            wide = prefixed;
        }
    }
    if wide.last() != Some(&(b'\\' as u16)) {
        wide.push(b'\\' as u16);
    }
    wide.push(b'*' as u16);
    wide.push(0);
    wide
}

#[derive(Debug, Clone, Copy)]
struct FastDirEntryMeta {
    attrs: u32,
    is_dir: bool,
    is_symlink: bool,
    logical_size: u64,
    modified_unix_sec: i64,
    created_unix_sec: i64,
}

/// Enumerates direct children of `dir_path` using `FindFirstFileExW` with
/// `FindExInfoBasic` and `FIND_FIRST_EX_LARGE_FETCH` on Windows to minimize
/// kernel round-trips on large NTFS directories, without opening file contents
/// or following reparse points.
///
/// Returns `Ok(cancelled)` when enumeration succeeded or was cancelled, or `Err(())`
/// if opening the directory failed.
fn for_each_dir_entry<F>(
    dir_path: &Path,
    cancel_token: &AtomicBool,
    mut on_entry: F,
) -> Result<bool, ()>
where
    F: FnMut(&OsStr, FastDirEntryMeta),
{
    #[cfg(windows)]
    {
        if cancel_token.load(Ordering::Acquire) {
            return Ok(true);
        }

        let pattern = build_find_pattern(dir_path);
        let mut find_data = WIN32_FIND_DATAW::default();

        // SAFETY: `pattern` is null-terminated UTF-16 valid for the call, and
        // `find_data` is a properly initialized mutable `WIN32_FIND_DATAW` on the stack.
        // The returned handle is immediately wrapped in `FindHandle` for guaranteed `FindClose`.
        let handle = unsafe {
            FindFirstFileExW(
                PCWSTR(pattern.as_ptr()),
                FindExInfoBasic,
                (&mut find_data as *mut WIN32_FIND_DATAW).cast(),
                FindExSearchNameMatch,
                None,
                FIND_FIRST_EX_LARGE_FETCH,
            )
            .map_err(|_| ())?
        };
        let _guard = FindHandle(handle);

        loop {
            if cancel_token.load(Ordering::Acquire) {
                return Ok(true);
            }

            let name_len = find_data
                .cFileName
                .iter()
                .position(|&c| c == 0)
                .unwrap_or(find_data.cFileName.len());
            let name_slice = &find_data.cFileName[..name_len];
            let is_dot = name_len == 1 && name_slice[0] == b'.' as u16;
            let is_dot_dot =
                name_len == 2 && name_slice[0] == b'.' as u16 && name_slice[1] == b'.' as u16;

            if name_len > 0 && !is_dot && !is_dot_dot {
                let attrs = find_data.dwFileAttributes;
                let is_dir = (attrs & FILE_ATTRIBUTE_DIRECTORY.0) != 0;
                let logical_size =
                    (u64::from(find_data.nFileSizeHigh) << 32) | u64::from(find_data.nFileSizeLow);
                let name = std::ffi::OsString::from_wide(name_slice);
                on_entry(
                    &name,
                    FastDirEntryMeta {
                        attrs,
                        is_dir,
                        is_symlink: false,
                        logical_size,
                        modified_unix_sec: filetime_to_unix_sec(find_data.ftLastWriteTime),
                        created_unix_sec: filetime_to_unix_sec(find_data.ftCreationTime),
                    },
                );
            }

            // SAFETY: `handle` is live and owned by `_guard`, and `find_data` is a valid
            // stack-allocated buffer of type `WIN32_FIND_DATAW`.
            let next_res = unsafe { FindNextFileW(handle, &mut find_data) };
            if let Err(err) = next_res {
                if err.code() == ERROR_NO_MORE_FILES.into() {
                    break;
                }
                break;
            }
        }

        Ok(false)
    }

    #[cfg(not(windows))]
    {
        if cancel_token.load(Ordering::Acquire) {
            return Ok(true);
        }
        let entries = fs::read_dir(dir_path).map_err(|_| ())?;
        for entry_res in entries {
            if cancel_token.load(Ordering::Acquire) {
                return Ok(true);
            }
            let Ok(entry) = entry_res else {
                continue;
            };
            let Ok(meta) = entry.metadata() else {
                continue;
            };
            on_entry(
                &entry.file_name(),
                FastDirEntryMeta {
                    attrs: 0,
                    is_dir: meta.is_dir(),
                    is_symlink: meta.file_type().is_symlink(),
                    logical_size: meta.len(),
                    modified_unix_sec: system_time_to_unix_sec(meta.modified()),
                    created_unix_sec: system_time_to_unix_sec(meta.created()),
                },
            );
        }
        Ok(false)
    }
}

struct DevArtifactAcc {
    path: PathBuf,
    modified_unix_sec: i64,
    created_unix_sec: i64,
    is_cloud_synced: bool,
    total_bytes: AtomicU64,
    total_files: AtomicU64,
    pending_dirs: AtomicUsize,
}

struct WalkJob {
    dir_path: PathBuf,
    depth: usize,
    dir_in_cloud: bool,
    dev_acc: Option<Arc<DevArtifactAcc>>,
}

struct ParallelWalkQueue {
    pending: Vec<WalkJob>,
    active_workers: usize,
}

/// Multi-threaded directory walker using a bounded worker pool over `FindFirstFileExW`
/// on Windows (`fs::read_dir` elsewhere).
/// Preserves every safety invariant from [`walk_safe`]:
/// - Never follows NTFS junctions, symlinks, or reparse points.
/// - Never opens cloud-only placeholder files (`OFFLINE`, `RECALL_ON_OPEN`, `RECALL_ON_DATA_ACCESS`).
/// - Skips `excluded_roots` before descending and propagates `is_cloud_synced` from parent dirs.
/// - Shares `dev_artifact_dir_names` subtrees across the same worker pool without nested thread spawns.
/// - Responds to `cancel_token` within milliseconds across all workers.
pub fn walk_safe_parallel<F>(
    root: &Path,
    options: &WalkOptions,
    max_workers: usize,
    cancel_token: &AtomicBool,
    on_batch: F,
) -> WalkStats
where
    F: Fn(Vec<WalkEntry>) + Sync,
{
    let mut total_stats = WalkStats::default();
    if cancel_token.load(Ordering::Acquire) {
        total_stats.cancelled = true;
        return total_stats;
    }

    let root_meta = match fs::symlink_metadata(root) {
        Ok(m) => m,
        Err(_) => {
            total_stats.skipped_errors += 1;
            return total_stats;
        }
    };

    let (root_reparse, root_cloud_only, _) = metadata_flags(&root_meta, false);
    if root_cloud_only {
        total_stats.skipped_cloud_placeholders += 1;
        return total_stats;
    }
    if root_reparse {
        total_stats.skipped_reparse_points += 1;
        return total_stats;
    }
    if !root_meta.is_dir() {
        return total_stats;
    }

    let excluded_roots = NormalizedRoots::from_paths(&options.excluded_roots);
    let cloud_roots = NormalizedRoots::from_paths(&options.cloud_roots);
    let root_in_cloud = cloud_roots.contains_path(root);

    total_stats.visited_dirs = 1;
    if options.emit_dirs {
        on_batch(vec![WalkEntry {
            path: root.to_path_buf(),
            is_dir: true,
            logical_size: 0,
            physical_size: 0,
            modified_unix_sec: system_time_to_unix_sec(root_meta.modified()),
            created_unix_sec: system_time_to_unix_sec(root_meta.created()),
            is_cloud_synced: root_in_cloud,
            is_dev_artifact: false,
            dev_artifact_item_count: 0,
        }]);
    }

    if options.max_depth == Some(0) {
        return total_stats;
    }

    let worker_count = max_workers.clamp(1, 8);
    let queue = Mutex::new(ParallelWalkQueue {
        pending: vec![WalkJob {
            dir_path: root.to_path_buf(),
            depth: 0,
            dir_in_cloud: root_in_cloud,
            dev_acc: None,
        }],
        active_workers: 0,
    });
    let cvar = Condvar::new();
    let merged_stats = Mutex::new(total_stats);

    std::thread::scope(|scope| {
        for _ in 0..worker_count {
            scope.spawn(|| {
                let mut local_stats = WalkStats::default();
                let mut local_batch: Vec<WalkEntry> = Vec::with_capacity(PARALLEL_BATCH_FLUSH_SIZE);
                let mut new_subdirs: Vec<WalkJob> = Vec::new();

                loop {
                    let job = {
                        let Ok(mut guard) = queue.lock() else {
                            break;
                        };
                        loop {
                            if cancel_token.load(Ordering::Acquire) {
                                local_stats.cancelled = true;
                                cvar.notify_all();
                                break None;
                            }
                            if let Some(item) = guard.pending.pop() {
                                guard.active_workers += 1;
                                break Some(item);
                            }
                            if guard.active_workers == 0 {
                                cvar.notify_all();
                                break None;
                            }
                            let Ok((next_guard, _)) = cvar.wait_timeout(guard, PARALLEL_WAIT_SLICE)
                            else {
                                break None;
                            };
                            guard = next_guard;
                        }
                    };

                    let Some(job) = job else {
                        break;
                    };

                    new_subdirs.clear();
                    let child_depth = job.depth + 1;
                    let can_descend = options
                        .max_depth
                        .map(|max_d| child_depth < max_d)
                        .unwrap_or(true);

                    if let Some(acc) = job.dev_acc {
                        let mut dev_bytes = 0u64;
                        let mut dev_files = 0u64;
                        let walk_res = for_each_dir_entry(&job.dir_path, cancel_token, |name, meta| {
                            if is_cloud_placeholder_attr(meta.attrs) {
                                local_stats.skipped_cloud_placeholders += 1;
                                return;
                            }
                            if is_reparse_point_attr(meta.attrs) || meta.is_symlink {
                                local_stats.skipped_reparse_points += 1;
                                return;
                            }
                            if meta.is_dir {
                                local_stats.visited_dirs += 1;
                                new_subdirs.push(WalkJob {
                                    dir_path: job.dir_path.join(name),
                                    depth: child_depth,
                                    dir_in_cloud: job.dir_in_cloud,
                                    dev_acc: Some(Arc::clone(&acc)),
                                });
                            } else {
                                let phys = if options.compute_physical_size
                                    && needs_compressed_size_query(meta.attrs)
                                {
                                    physical_file_size(&job.dir_path.join(name), meta.logical_size)
                                } else {
                                    meta.logical_size
                                };
                                dev_bytes = dev_bytes.saturating_add(phys);
                                dev_files = dev_files.saturating_add(1);
                                local_stats.visited_files += 1;
                            }
                        });

                        match walk_res {
                            Ok(true) => {
                                local_stats.cancelled = true;
                            }
                            Ok(false) => {}
                            Err(()) => {
                                local_stats.skipped_errors += 1;
                            }
                        }

                        let cancelled = cancel_token.load(Ordering::Acquire);
                        if !cancelled {
                            acc.total_bytes.fetch_add(dev_bytes, Ordering::Relaxed);
                            acc.total_files.fetch_add(dev_files, Ordering::Relaxed);
                            if !new_subdirs.is_empty() {
                                acc.pending_dirs
                                    .fetch_add(new_subdirs.len(), Ordering::Relaxed);
                            }
                        }

                        if let Ok(mut guard) = queue.lock() {
                            guard.active_workers = guard.active_workers.saturating_sub(1);
                            if !cancelled && !new_subdirs.is_empty() {
                                guard.pending.append(&mut new_subdirs);
                                cvar.notify_all();
                            } else if guard.pending.is_empty() && guard.active_workers == 0 {
                                cvar.notify_all();
                            }
                        }

                        if acc.pending_dirs.fetch_sub(1, Ordering::AcqRel) == 1 && !cancelled {
                            let phys_bytes = acc.total_bytes.load(Ordering::Acquire);
                            let file_count = acc.total_files.load(Ordering::Acquire);
                            local_batch.push(WalkEntry {
                                path: acc.path.clone(),
                                is_dir: true,
                                logical_size: phys_bytes,
                                physical_size: phys_bytes,
                                modified_unix_sec: acc.modified_unix_sec,
                                created_unix_sec: acc.created_unix_sec,
                                is_cloud_synced: acc.is_cloud_synced,
                                is_dev_artifact: true,
                                dev_artifact_item_count: file_count,
                            });
                        }

                        if !local_batch.is_empty() && !cancel_token.load(Ordering::Acquire) {
                            on_batch(std::mem::take(&mut local_batch));
                        }
                        continue;
                    }

                    let walk_res = for_each_dir_entry(&job.dir_path, cancel_token, |name, meta| {
                        if is_cloud_placeholder_attr(meta.attrs) {
                            local_stats.skipped_cloud_placeholders += 1;
                            return;
                        }
                        if is_reparse_point_attr(meta.attrs) || meta.is_symlink {
                            local_stats.skipped_reparse_points += 1;
                            return;
                        }

                        if meta.is_dir {
                            if is_excluded_name(name, &options.excluded_dir_names) {
                                return;
                            }
                            let path = job.dir_path.join(name);
                            if excluded_roots.contains_path(&path) {
                                return;
                            }
                            let child_in_cloud =
                                job.dir_in_cloud || cloud_roots.contains_path(&path);
                            local_stats.visited_dirs += 1;

                            if is_excluded_name(name, &options.dev_artifact_dir_names) {
                                let acc = Arc::new(DevArtifactAcc {
                                    path: path.clone(),
                                    modified_unix_sec: meta.modified_unix_sec,
                                    created_unix_sec: meta.created_unix_sec,
                                    is_cloud_synced: child_in_cloud,
                                    total_bytes: AtomicU64::new(0),
                                    total_files: AtomicU64::new(0),
                                    pending_dirs: AtomicUsize::new(1),
                                });
                                new_subdirs.push(WalkJob {
                                    dir_path: path,
                                    depth: child_depth,
                                    dir_in_cloud: child_in_cloud,
                                    dev_acc: Some(acc),
                                });
                                return;
                            }

                            if options.emit_dirs {
                                local_batch.push(WalkEntry {
                                    path: path.clone(),
                                    is_dir: true,
                                    logical_size: 0,
                                    physical_size: 0,
                                    modified_unix_sec: meta.modified_unix_sec,
                                    created_unix_sec: meta.created_unix_sec,
                                    is_cloud_synced: child_in_cloud,
                                    is_dev_artifact: false,
                                    dev_artifact_item_count: 0,
                                });
                                if local_batch.len() >= PARALLEL_BATCH_FLUSH_SIZE {
                                    on_batch(std::mem::take(&mut local_batch));
                                }
                            }

                            if can_descend {
                                new_subdirs.push(WalkJob {
                                    dir_path: path,
                                    depth: child_depth,
                                    dir_in_cloud: child_in_cloud,
                                    dev_acc: None,
                                });
                            }
                        } else {
                            let path = job.dir_path.join(name);
                            let logical_size = meta.logical_size;
                            let physical_size = if options.compute_physical_size {
                                physical_file_size_with_attrs(&path, logical_size, meta.attrs)
                            } else {
                                logical_size
                            };
                            local_stats.visited_files += 1;
                            local_batch.push(WalkEntry {
                                path,
                                is_dir: false,
                                logical_size,
                                physical_size,
                                modified_unix_sec: meta.modified_unix_sec,
                                created_unix_sec: meta.created_unix_sec,
                                is_cloud_synced: job.dir_in_cloud,
                                is_dev_artifact: false,
                                dev_artifact_item_count: 0,
                            });
                            if local_batch.len() >= PARALLEL_BATCH_FLUSH_SIZE {
                                on_batch(std::mem::take(&mut local_batch));
                            }
                        }
                    });

                    match walk_res {
                        Ok(true) => {
                            local_stats.cancelled = true;
                        }
                        Ok(false) => {}
                        Err(()) => {
                            local_stats.skipped_errors += 1;
                        }
                    }

                    if !local_batch.is_empty() && !cancel_token.load(Ordering::Acquire) {
                        on_batch(std::mem::take(&mut local_batch));
                    }

                    if let Ok(mut guard) = queue.lock() {
                        guard.active_workers = guard.active_workers.saturating_sub(1);
                        if !cancel_token.load(Ordering::Acquire) && !new_subdirs.is_empty() {
                            guard.pending.append(&mut new_subdirs);
                            cvar.notify_all();
                        } else if guard.pending.is_empty() && guard.active_workers == 0 {
                            cvar.notify_all();
                        }
                    }
                }

                if !local_batch.is_empty() && !cancel_token.load(Ordering::Acquire) {
                    on_batch(local_batch);
                }
                if let Ok(mut guard) = merged_stats.lock() {
                    guard.merge_from(&local_stats);
                }
            });
        }
    });

    merged_stats.into_inner().unwrap_or_default()
}

/// Computes the total physical size and file count of a directory on the calling thread
/// using an explicit stack (no recursion and no nested thread spawning). Safe against
/// junctions/reparse points and cloud-only placeholders.
pub fn directory_physical_size_single_thread(
    root: &Path,
    cancel_token: &AtomicBool,
) -> (u64, u64, bool) {
    if cancel_token.load(Ordering::Acquire) {
        return (0, 0, true);
    }

    let Ok(root_meta) = fs::symlink_metadata(root) else {
        return (0, 0, false);
    };
    let (root_reparse, root_cloud_only, _) = metadata_flags(&root_meta, false);
    if root_reparse || root_cloud_only || !root_meta.is_dir() {
        return (0, 0, false);
    }

    let mut stack = vec![root.to_path_buf()];
    let mut total_bytes = 0u64;
    let mut total_files = 0u64;

    while let Some(dir_path) = stack.pop() {
        if cancel_token.load(Ordering::Acquire) {
            return (total_bytes, total_files, true);
        }
        let walk_res = for_each_dir_entry(&dir_path, cancel_token, |name, meta| {
            if is_reparse_point_attr(meta.attrs)
                || meta.is_symlink
                || is_cloud_placeholder_attr(meta.attrs)
            {
                return;
            }
            if meta.is_dir {
                stack.push(dir_path.join(name));
            } else {
                let phys = if needs_compressed_size_query(meta.attrs) {
                    physical_file_size(&dir_path.join(name), meta.logical_size)
                } else {
                    meta.logical_size
                };
                total_bytes = total_bytes.saturating_add(phys);
                total_files = total_files.saturating_add(1);
            }
        });
        if matches!(walk_res, Ok(true)) {
            return (total_bytes, total_files, true);
        }
    }

    (total_bytes, total_files, false)
}

/// Computes the total physical size and file count of a directory safely without
/// following junctions or recalling cloud-only files, using an explicit worker cap.
/// Falls back to direct single-thread traversal when `worker_count <= 1`.
pub fn directory_physical_size_with_workers(
    root: &Path,
    worker_count: usize,
    cancel_token: &AtomicBool,
) -> (u64, u64, bool) {
    let effective_workers = worker_count.max(1);
    if effective_workers == 1 {
        return directory_physical_size_single_thread(root, cancel_token);
    }

    if cancel_token.load(Ordering::Acquire) {
        return (0, 0, true);
    }

    let Ok(root_meta) = fs::symlink_metadata(root) else {
        return (0, 0, false);
    };
    let (root_reparse, root_cloud_only, _) = metadata_flags(&root_meta, false);
    if root_reparse || root_cloud_only || !root_meta.is_dir() {
        return (0, 0, false);
    }

    let queue = Mutex::new(ParallelWalkQueue {
        pending: vec![WalkJob {
            dir_path: root.to_path_buf(),
            depth: 0,
            dir_in_cloud: false,
            dev_acc: None,
        }],
        active_workers: 0,
    });
    let cvar = Condvar::new();
    let total_bytes = AtomicU64::new(0);
    let total_files = AtomicU64::new(0);

    std::thread::scope(|scope| {
        for _ in 0..effective_workers {
            scope.spawn(|| {
                let mut local_bytes = 0u64;
                let mut local_files = 0u64;
                let mut new_subdirs: Vec<WalkJob> = Vec::new();

                loop {
                    let job = {
                        let Ok(mut guard) = queue.lock() else {
                            break;
                        };
                        loop {
                            if cancel_token.load(Ordering::Acquire) {
                                cvar.notify_all();
                                break None;
                            }
                            if let Some(item) = guard.pending.pop() {
                                guard.active_workers += 1;
                                break Some(item);
                            }
                            if guard.active_workers == 0 {
                                cvar.notify_all();
                                break None;
                            }
                            let Ok((next_guard, _)) = cvar.wait_timeout(guard, PARALLEL_WAIT_SLICE)
                            else {
                                break None;
                            };
                            guard = next_guard;
                        }
                    };

                    let Some(job) = job else {
                        break;
                    };

                    new_subdirs.clear();
                    let _ = for_each_dir_entry(&job.dir_path, cancel_token, |name, meta| {
                        if is_reparse_point_attr(meta.attrs)
                            || meta.is_symlink
                            || is_cloud_placeholder_attr(meta.attrs)
                        {
                            return;
                        }
                        if meta.is_dir {
                            new_subdirs.push(WalkJob {
                                dir_path: job.dir_path.join(name),
                                depth: 0,
                                dir_in_cloud: false,
                                dev_acc: None,
                            });
                        } else {
                            let phys = if needs_compressed_size_query(meta.attrs) {
                                physical_file_size(&job.dir_path.join(name), meta.logical_size)
                            } else {
                                meta.logical_size
                            };
                            local_bytes = local_bytes.saturating_add(phys);
                            local_files = local_files.saturating_add(1);
                        }
                    });

                    if let Ok(mut guard) = queue.lock() {
                        guard.active_workers = guard.active_workers.saturating_sub(1);
                        if !cancel_token.load(Ordering::Acquire) && !new_subdirs.is_empty() {
                            guard.pending.append(&mut new_subdirs);
                            cvar.notify_all();
                        } else if guard.pending.is_empty() && guard.active_workers == 0 {
                            cvar.notify_all();
                        }
                    }
                }

                total_bytes.fetch_add(local_bytes, Ordering::Relaxed);
                total_files.fetch_add(local_files, Ordering::Relaxed);
            });
        }
    });

    (
        total_bytes.load(Ordering::Relaxed),
        total_files.load(Ordering::Relaxed),
        cancel_token.load(Ordering::Acquire),
    )
}

/// Computes the total physical size and file count of a directory safely without
/// following junctions or recalling cloud-only files, using adaptive parallel traversal
/// and avoiding `WalkEntry` path allocations for ordinary files.
pub fn directory_physical_size(root: &Path, cancel_token: &AtomicBool) -> (u64, u64, bool) {
    directory_physical_size_with_workers(root, recommended_scan_workers(), cancel_token)
}

#[cfg(test)]
#[path = "walker_tests.rs"]
mod tests;
