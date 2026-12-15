use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use walkdir::WalkDir;

#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;
#[cfg(windows)]
use std::os::windows::fs::MetadataExt;
#[cfg(windows)]
use windows::core::PCWSTR;
#[cfg(windows)]
use windows::Win32::Foundation::{GetLastError, SetLastError, NO_ERROR};
#[cfg(windows)]
use windows::Win32::Storage::FileSystem::{GetCompressedFileSizeW, INVALID_FILE_SIZE};

/// Windows `FILE_ATTRIBUTE_REPARSE_POINT` (junctions, symlinks, mount points).
pub const FILE_ATTRIBUTE_REPARSE_POINT: u32 = 0x0000_0400;
/// Windows `FILE_ATTRIBUTE_OFFLINE` (file data is not immediately available locally).
pub const FILE_ATTRIBUTE_OFFLINE: u32 = 0x0000_1000;
/// Windows `FILE_ATTRIBUTE_RECALL_ON_OPEN` (cloud placeholder recalled on handle open).
pub const FILE_ATTRIBUTE_RECALL_ON_OPEN: u32 = 0x0004_0000;
/// Windows `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS` (OneDrive Files On-Demand placeholder).
pub const FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS: u32 = 0x0040_0000;

const CLOUD_PLACEHOLDER_MASK: u32 =
    FILE_ATTRIBUTE_OFFLINE | FILE_ATTRIBUTE_RECALL_ON_OPEN | FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS;

/// Configuration for [`walk_safe`].
#[derive(Debug, Clone)]
pub struct WalkOptions {
    pub max_depth: Option<usize>,
    pub cloud_roots: Vec<PathBuf>,
    pub excluded_roots: Vec<PathBuf>,
    pub compute_physical_size: bool,
    pub emit_dirs: bool,
}

impl Default for WalkOptions {
    fn default() -> Self {
        Self {
            max_depth: None,
            cloud_roots: detect_cloud_roots(),
            excluded_roots: Vec::new(),
            compute_physical_size: true,
            emit_dirs: false,
        }
    }
}

/// Metadata snapshot for a single safe entry yielded by [`walk_safe`].
#[derive(Debug, Clone)]
pub struct WalkEntry {
    pub path: PathBuf,
    pub is_dir: bool,
    pub logical_size: u64,
    pub physical_size: u64,
    pub modified_unix_sec: i64,
    pub created_unix_sec: i64,
    pub is_cloud_synced: bool,
}

/// Summary counters returned when [`walk_safe`] finishes or is cancelled.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct WalkStats {
    pub visited_files: u64,
    pub visited_dirs: u64,
    pub skipped_reparse_points: u64,
    pub skipped_cloud_placeholders: u64,
    pub skipped_errors: u64,
    pub cancelled: bool,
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

/// Checks whether `path` is a reparse point or symlink without following it.
pub fn is_reparse_point(path: &Path) -> bool {
    let Ok(meta) = std::fs::symlink_metadata(path) else {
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
    let Ok(meta) = std::fs::symlink_metadata(path) else {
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

/// Returns true if `path` equals `root` or lies strictly inside `root` (case-insensitive).
pub fn is_path_under_root(path: &Path, root: &Path) -> bool {
    let path_key = normalize_path_key(path);
    let root_key = normalize_path_key(root);
    if root_key.is_empty() {
        return false;
    }
    if path_key == root_key {
        return true;
    }
    if root_key.ends_with('\\') {
        path_key.starts_with(&root_key)
    } else {
        path_key.len() > root_key.len()
            && path_key.starts_with(&root_key)
            && path_key.as_bytes()[root_key.len()] == b'\\'
    }
}

/// Returns true if `path` matches or is contained within any path in `roots`.
pub fn is_under_any_root(path: &Path, roots: &[PathBuf]) -> bool {
    roots.iter().any(|root| is_path_under_root(path, root))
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

/// Safely traverses `root` without following NTFS junctions/reparse points and without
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
    if cancel_token.load(Ordering::Relaxed) {
        stats.cancelled = true;
        return stats;
    }

    let mut builder = WalkDir::new(root).follow_links(false);
    if let Some(depth) = options.max_depth {
        builder = builder.max_depth(depth);
    }

    let mut iter = builder.into_iter();
    while let Some(next_item) = iter.next() {
        if cancel_token.load(Ordering::Relaxed) {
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

        #[cfg(windows)]
        let (is_reparse, is_cloud_only) = {
            let attrs = meta.file_attributes();
            (
                is_reparse_point_attr(attrs) || entry.path_is_symlink(),
                is_cloud_placeholder_attr(attrs),
            )
        };
        #[cfg(not(windows))]
        let (is_reparse, is_cloud_only) = (entry.path_is_symlink(), false);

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
            if entry.depth() > 0 && is_under_any_root(path, &options.excluded_roots) {
                iter.skip_current_dir();
                continue;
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
                    is_cloud_synced: is_under_any_root(path, &options.cloud_roots),
                });
            }
            continue;
        }

        if !meta.is_file() {
            continue;
        }

        let logical_size = meta.len();
        let physical_size = if options.compute_physical_size {
            physical_file_size(path, logical_size)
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
            is_cloud_synced: is_under_any_root(path, &options.cloud_roots),
        });
    }

    stats
}

/// Computes the total physical size and file count of a directory safely without
/// following junctions or recalling cloud-only files.
pub fn directory_physical_size(
    root: &Path,
    cancel_token: &AtomicBool,
) -> (u64, u64, bool) {
    let options = WalkOptions {
        cloud_roots: Vec::new(),
        ..WalkOptions::default()
    };
    let mut total_bytes = 0u64;
    let stats = walk_safe(root, &options, cancel_token, |entry| {
        total_bytes = total_bytes.saturating_add(entry.physical_size);
    });
    (total_bytes, stats.visited_files, stats.cancelled)
}

#[cfg(test)]
#[path = "walker_tests.rs"]
mod tests;
