use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use uuid::Uuid;

use crate::classifier::app_registry::AppIndex;
use crate::classifier::rules::ClassificationEnv;
use crate::classifier::{classify_item, ClassifyInput};
use crate::models::{FindingCategory, SafetyLevel, ScanItem};
use crate::scanner::walker::{
    directory_physical_size, is_cloud_placeholder, is_reparse_point, physical_file_size,
};

/// Minimum age (1 hour) before `%TEMP%` entries are considered safe junk (`SR-JNK-TEMP`),
/// preventing interference with active installers or running programs.
pub const DEFAULT_TEMP_MIN_AGE_SECS: u64 = 3600;

/// Options for [`scan_junk`].
#[derive(Debug, Clone, Copy)]
pub struct JunkScanOptions {
    pub temp_min_age_secs: u64,
    pub now_unix_sec: u64,
}

impl Default for JunkScanOptions {
    fn default() -> Self {
        let now = SystemTime::now()
            .duration_since(UNIX_EPOCH)
            .map(|d| d.as_secs())
            .unwrap_or(0);
        Self {
            temp_min_age_secs: DEFAULT_TEMP_MIN_AGE_SECS,
            now_unix_sec: now,
        }
    }
}

/// Scans strictly allowlisted junk & pure browser cache locations (`SR-JNK-*`).
/// Browser caches are packaged as single parent folder units with `associated_process` set,
/// and cookies/logins/sessions/Firefox Roaming profiles are never touched.
pub fn scan_junk<F>(
    env: &ClassificationEnv,
    app_index: &AppIndex,
    options: JunkScanOptions,
    cancel_token: &AtomicBool,
    mut on_progress: F,
) -> Vec<ScanItem>
where
    F: FnMut(&Path, u64, u64),
{
    let mut items = Vec::new();
    let mut scanned_files = 0u64;
    let mut discovered_bytes = 0u64;

    // 1. Browser pure cache folders packaged as single parent units.
    for cache_dir in discover_browser_cache_dirs(env) {
        if cancel_token.load(Ordering::Relaxed) {
            break;
        }
        if is_reparse_point(&cache_dir) || is_cloud_placeholder(&cache_dir) {
            continue;
        }

        let (size_bytes, file_count, cancelled) = directory_physical_size(&cache_dir, cancel_token);
        scanned_files = scanned_files.saturating_add(file_count);
        if cancelled || size_bytes == 0 {
            continue;
        }

        let input = ClassifyInput::dir(&cache_dir);
        let classified = classify_item(&input, env, app_index);
        if classified.safety_level != SafetyLevel::SafeToDelete {
            continue;
        }

        discovered_bytes = discovered_bytes.saturating_add(size_bytes);
        on_progress(&cache_dir, scanned_files, discovered_bytes);
        items.push(build_junk_scan_item(
            &cache_dir,
            true,
            size_bytes,
            read_modified_unix(&cache_dir),
            classified,
        ));
    }

    // 2. Windows %TEMP% direct children older than `temp_min_age_secs`.
    if !cancel_token.load(Ordering::Relaxed) && env.temp_dir.is_dir() && !is_reparse_point(&env.temp_dir) {
        if let Ok(read_dir) = fs::read_dir(&env.temp_dir) {
            for entry in read_dir.flatten() {
                if cancel_token.load(Ordering::Relaxed) {
                    break;
                }
                let path = entry.path();
                if is_reparse_point(&path) || is_cloud_placeholder(&path) {
                    continue;
                }
                let Ok(meta) = fs::symlink_metadata(&path) else {
                    continue;
                };
                let modified = system_time_to_u64(meta.modified());
                if options.now_unix_sec.saturating_sub(modified) < options.temp_min_age_secs {
                    continue;
                }

                let is_dir = meta.is_dir();
                let (size_bytes, count) = if is_dir {
                    let (sz, cnt, cancelled) = directory_physical_size(&path, cancel_token);
                    if cancelled {
                        break;
                    }
                    (sz, cnt.max(1))
                } else if meta.is_file() {
                    (physical_file_size(&path, meta.len()), 1)
                } else {
                    continue;
                };

                scanned_files = scanned_files.saturating_add(count);
                if size_bytes == 0 {
                    continue;
                }

                let input = if is_dir {
                    ClassifyInput::dir(&path)
                } else {
                    ClassifyInput::file(&path)
                };
                let classified = classify_item(&input, env, app_index);
                if classified.safety_level != SafetyLevel::SafeToDelete {
                    continue;
                }

                discovered_bytes = discovered_bytes.saturating_add(size_bytes);
                on_progress(&path, scanned_files, discovered_bytes);
                items.push(build_junk_scan_item(
                    &path,
                    is_dir,
                    size_bytes,
                    modified,
                    classified,
                ));
            }
        }
    }

    // 3. GPU Shader Caches (`SR-JNK-DXCACHE`) packaged per direct child or shader folder.
    let shader_roots = [
        env.local_app_data.join("D3DSCache"),
        env.local_app_data.join("NVIDIA").join("DXCache"),
        env.local_app_data.join("AMD").join("DxCache"),
    ];
    for shader_root in shader_roots {
        if cancel_token.load(Ordering::Relaxed) {
            break;
        }
        if !shader_root.is_dir() || is_reparse_point(&shader_root) {
            continue;
        }
        let Ok(read_dir) = fs::read_dir(&shader_root) else {
            continue;
        };
        for entry in read_dir.flatten() {
            if cancel_token.load(Ordering::Relaxed) {
                break;
            }
            let path = entry.path();
            if is_reparse_point(&path) || is_cloud_placeholder(&path) {
                continue;
            }
            let Ok(meta) = fs::symlink_metadata(&path) else {
                continue;
            };
            let is_dir = meta.is_dir();
            let (size_bytes, count) = if is_dir {
                let (sz, cnt, cancelled) = directory_physical_size(&path, cancel_token);
                if cancelled {
                    break;
                }
                (sz, cnt.max(1))
            } else if meta.is_file() {
                (physical_file_size(&path, meta.len()), 1)
            } else {
                continue;
            };

            scanned_files = scanned_files.saturating_add(count);
            if size_bytes == 0 {
                continue;
            }

            let input = if is_dir {
                ClassifyInput::dir(&path)
            } else {
                ClassifyInput::file(&path)
            };
            let classified = classify_item(&input, env, app_index);
            if classified.safety_level != SafetyLevel::SafeToDelete {
                continue;
            }

            discovered_bytes = discovered_bytes.saturating_add(size_bytes);
            on_progress(&path, scanned_files, discovered_bytes);
            items.push(build_junk_scan_item(
                &path,
                is_dir,
                size_bytes,
                system_time_to_u64(meta.modified()),
                classified,
            ));
        }
    }

    items.sort_by_key(|a| std::cmp::Reverse(a.size_bytes));
    items
}

fn discover_browser_cache_dirs(env: &ClassificationEnv) -> Vec<PathBuf> {
    let mut dirs = Vec::new();

    // Chromium browsers under %LocalAppData%
    let chromium_specs: [(PathBuf, &[&[&str]]); 3] = [
        (
            env.local_app_data
                .join("Google")
                .join("Chrome")
                .join("User Data"),
            &[
                &["Cache", "Cache_Data"],
                &["Code Cache"],
                &["GPUCache"],
                &["Service Worker", "CacheStorage"],
            ],
        ),
        (
            env.local_app_data
                .join("Microsoft")
                .join("Edge")
                .join("User Data"),
            &[
                &["Cache", "Cache_Data"],
                &["Code Cache"],
                &["GPUCache"],
                &["Service Worker", "CacheStorage"],
            ],
        ),
        (
            env.local_app_data
                .join("BraveSoftware")
                .join("Brave-Browser")
                .join("User Data"),
            &[&["Cache", "Cache_Data"], &["Code Cache"], &["GPUCache"]],
        ),
    ];

    for (user_data_root, rel_targets) in chromium_specs {
        collect_profile_cache_dirs(&user_data_root, rel_targets, &mut dirs);
    }

    // Firefox strictly under %LocalAppData% (NEVER %APPDATA% Roaming!)
    let firefox_profiles = env
        .local_app_data
        .join("Mozilla")
        .join("Firefox")
        .join("Profiles");
    let firefox_targets: &[&[&str]] = &[&["cache2"], &["startupCache"], &["shader-cache"]];
    collect_profile_cache_dirs(&firefox_profiles, firefox_targets, &mut dirs);

    dirs
}

fn collect_profile_cache_dirs(
    profiles_root: &Path,
    relative_targets: &[&[&str]],
    out: &mut Vec<PathBuf>,
) {
    if !profiles_root.is_dir() || is_reparse_point(profiles_root) {
        return;
    }
    let Ok(entries) = fs::read_dir(profiles_root) else {
        return;
    };
    for entry in entries.flatten() {
        let profile_dir = entry.path();
        if !profile_dir.is_dir() || is_reparse_point(&profile_dir) {
            continue;
        }
        for segments in relative_targets {
            let mut target = profile_dir.clone();
            for seg in *segments {
                target.push(seg);
            }
            if target.is_dir() && !is_reparse_point(&target) {
                out.push(target);
            }
        }
    }
}

fn build_junk_scan_item(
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
        category: FindingCategory::Junk,
        safety_level: classified.safety_level,
        explanation: classified.explanation,
        // Per PRD Section 5.1: only verified SafeToDelete Junk items are checked by default.
        default_checked: classified.safety_level == SafetyLevel::SafeToDelete,
        associated_process: classified.associated_process,
    }
}

fn read_modified_unix(path: &Path) -> u64 {
    fs::symlink_metadata(path)
        .ok()
        .map(|m| system_time_to_u64(m.modified()))
        .unwrap_or(0)
}

fn system_time_to_u64(time: std::io::Result<SystemTime>) -> u64 {
    time.ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}
