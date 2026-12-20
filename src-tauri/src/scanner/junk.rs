use std::collections::HashSet;
use std::fs;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{SystemTime, UNIX_EPOCH};

use uuid::Uuid;

use crate::classifier::app_registry::AppIndex;
use crate::classifier::rules::{dev_cache_roots, shader_cache_roots, ClassificationEnv};
use crate::classifier::{classify_item, ClassifyInput};
use crate::models::{FindingCategory, SafetyLevel, ScanItem};
use crate::scanner::walker::{
    directory_physical_size_with_workers, is_reparse_or_cloud_placeholder, is_reparse_point,
    normalize_path_key, physical_file_size_from_meta, recommended_scan_workers, NormalizedRoots,
};

/// Minimum age (1 hour) before `%TEMP%` entries are considered safe junk (`SR-JNK-TEMP`),
/// preventing interference with active installers or running programs.
pub const DEFAULT_TEMP_MIN_AGE_SECS: u64 = 3600;

const CHROMIUM_FULL_CACHE_TARGETS: &[&[&str]] = &[
    &["Cache", "Cache_Data"],
    &["Code Cache"],
    &["GPUCache"],
    &["Service Worker", "CacheStorage"],
];

const CHROMIUM_BASIC_CACHE_TARGETS: &[&[&str]] =
    &[&["Cache", "Cache_Data"], &["Code Cache"], &["GPUCache"]];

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

/// Scans strictly allowlisted junk & pure cache locations (`SR-JNK-*`).
/// Browser and daily app caches are packaged as single parent folder units with
/// `associated_process` set, while developer caches (`SR-JNK-DEV-*`) are packaged per
/// direct child with `default_checked = false`. Cookies, logins, sessions, and
/// `%APPDATA%\Mozilla\Firefox` are never touched.
pub fn scan_junk<F>(
    env: &ClassificationEnv,
    app_index: &AppIndex,
    options: JunkScanOptions,
    cancel_token: &AtomicBool,
    on_progress: F,
) -> Vec<ScanItem>
where
    F: FnMut(&Path, u64, u64),
{
    scan_junk_with_exclusions(env, app_index, options, &[], cancel_token, on_progress)
}

/// Scans strictly allowlisted junk & pure cache locations (`SR-JNK-*`) while skipping
/// any folder or file matching `user_excluded_roots`.
pub fn scan_junk_with_exclusions<F>(
    env: &ClassificationEnv,
    app_index: &AppIndex,
    options: JunkScanOptions,
    user_excluded_roots: &[PathBuf],
    cancel_token: &AtomicBool,
    on_progress: F,
) -> Vec<ScanItem>
where
    F: FnMut(&Path, u64, u64),
{
    scan_junk_with_exclusions_and_workers(
        env,
        app_index,
        options,
        user_excluded_roots,
        recommended_scan_workers(),
        cancel_token,
        on_progress,
    )
}

/// Scans strictly allowlisted junk & pure cache locations (`SR-JNK-*`) while skipping
/// `user_excluded_roots` and honoring the caller's media-aware worker cap.
pub fn scan_junk_with_exclusions_and_workers<F>(
    env: &ClassificationEnv,
    app_index: &AppIndex,
    options: JunkScanOptions,
    user_excluded_roots: &[PathBuf],
    workers: usize,
    cancel_token: &AtomicBool,
    mut on_progress: F,
) -> Vec<ScanItem>
where
    F: FnMut(&Path, u64, u64),
{
    let user_excluded = NormalizedRoots::from_paths(user_excluded_roots);
    let mut items = Vec::new();
    let mut seen_paths = HashSet::new();
    let mut scanned_files = 0u64;
    let mut discovered_bytes = 0u64;

    // 1. Browser, daily app, and MSIX pure cache folders packaged as single parent units.
    let parent_cache_dirs = discover_browser_cache_dirs(env)
        .into_iter()
        .chain(discover_daily_app_cache_dirs(env))
        .chain(discover_msix_cache_dirs(env));

    for cache_dir in parent_cache_dirs {
        if cancel_token.load(Ordering::Acquire) {
            break;
        }
        if user_excluded.contains_path(&cache_dir) {
            continue;
        }
        if !seen_paths.insert(normalize_path_key(&cache_dir)) {
            continue;
        }
        if is_reparse_or_cloud_placeholder(&cache_dir) {
            continue;
        }

        let (size_bytes, file_count, cancelled) =
            directory_physical_size_with_workers(&cache_dir, workers, cancel_token);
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

    // 2. Windows %TEMP% direct children older than `temp_min_age_secs` (`SR-JNK-TEMP`).
    scan_direct_children_in_root(
        &env.temp_dir,
        Some((options.temp_min_age_secs, options.now_unix_sec)),
        env,
        app_index,
        &user_excluded,
        workers,
        cancel_token,
        &mut seen_paths,
        &mut scanned_files,
        &mut discovered_bytes,
        &mut items,
        &mut on_progress,
    );

    // 3. Windows CrashDumps direct children (`SR-JNK-CRASHDUMP`).
    let crash_dumps_root = env.local_app_data.join("CrashDumps");
    scan_direct_children_in_root(
        &crash_dumps_root,
        None,
        env,
        app_index,
        &user_excluded,
        workers,
        cancel_token,
        &mut seen_paths,
        &mut scanned_files,
        &mut discovered_bytes,
        &mut items,
        &mut on_progress,
    );

    // 4. GPU Shader Caches (`SR-JNK-DXCACHE`) packaged per direct child.
    for shader_root in shader_cache_roots(env) {
        if cancel_token.load(Ordering::Acquire) {
            break;
        }
        if has_reparse_ancestor_under(&shader_root, &env.local_app_data) {
            continue;
        }
        scan_direct_children_in_root(
            &shader_root,
            None,
            env,
            app_index,
            &user_excluded,
            workers,
            cancel_token,
            &mut seen_paths,
            &mut scanned_files,
            &mut discovered_bytes,
            &mut items,
            &mut on_progress,
        );
    }

    // 5. Developer package manager caches (`SR-JNK-DEV-*`) packaged per direct child
    // with `default_checked = false` and `associated_process = None`.
    for dev_root in dev_cache_roots(env) {
        if cancel_token.load(Ordering::Acquire) {
            break;
        }
        if has_reparse_ancestor_in_env(&dev_root, env) {
            continue;
        }
        scan_direct_children_in_root(
            &dev_root,
            None,
            env,
            app_index,
            &user_excluded,
            workers,
            cancel_token,
            &mut seen_paths,
            &mut scanned_files,
            &mut discovered_bytes,
            &mut items,
            &mut on_progress,
        );
    }

    items.sort_by_key(|a| std::cmp::Reverse(a.size_bytes));
    items
}

#[allow(clippy::too_many_arguments)]
fn scan_direct_children_in_root<F>(
    root: &Path,
    min_age: Option<(u64, u64)>,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    user_excluded: &NormalizedRoots,
    workers: usize,
    cancel_token: &AtomicBool,
    seen_paths: &mut HashSet<String>,
    scanned_files: &mut u64,
    discovered_bytes: &mut u64,
    items: &mut Vec<ScanItem>,
    on_progress: &mut F,
) where
    F: FnMut(&Path, u64, u64),
{
    if cancel_token.load(Ordering::Acquire)
        || !root.is_dir()
        || is_reparse_point(root)
        || user_excluded.contains_path(root)
    {
        return;
    }
    let Ok(read_dir) = fs::read_dir(root) else {
        return;
    };

    for entry in read_dir.flatten() {
        if cancel_token.load(Ordering::Acquire) {
            break;
        }
        let path = entry.path();
        if user_excluded.contains_path(&path) {
            continue;
        }
        if !seen_paths.insert(normalize_path_key(&path)) {
            continue;
        }
        if is_reparse_or_cloud_placeholder(&path) {
            continue;
        }
        let Ok(meta) = fs::symlink_metadata(&path) else {
            continue;
        };
        let modified = system_time_to_u64(meta.modified());
        if let Some((min_age_secs, now_unix_sec)) = min_age {
            if now_unix_sec.saturating_sub(modified) < min_age_secs {
                continue;
            }
        }

        let is_dir = meta.is_dir();
        let (size_bytes, count) = if is_dir {
            let (sz, cnt, cancelled) =
                directory_physical_size_with_workers(&path, workers, cancel_token);
            if cancelled {
                break;
            }
            (sz, cnt.max(1))
        } else if meta.is_file() {
            (physical_file_size_from_meta(&path, &meta), 1)
        } else {
            continue;
        };

        *scanned_files = scanned_files.saturating_add(count);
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

        *discovered_bytes = discovered_bytes.saturating_add(size_bytes);
        on_progress(&path, *scanned_files, *discovered_bytes);
        items.push(build_junk_scan_item(
            &path,
            is_dir,
            size_bytes,
            modified,
            classified,
        ));
    }
}

fn discover_browser_cache_dirs(env: &ClassificationEnv) -> Vec<PathBuf> {
    let mut dirs = Vec::new();

    // Chromium browsers under %LocalAppData%\...\User Data\<Profile>
    let chromium_specs: [(PathBuf, &[&[&str]]); 4] = [
        (
            env.local_app_data
                .join("Google")
                .join("Chrome")
                .join("User Data"),
            CHROMIUM_FULL_CACHE_TARGETS,
        ),
        (
            env.local_app_data
                .join("Microsoft")
                .join("Edge")
                .join("User Data"),
            CHROMIUM_FULL_CACHE_TARGETS,
        ),
        (
            env.local_app_data
                .join("BraveSoftware")
                .join("Brave-Browser")
                .join("User Data"),
            CHROMIUM_BASIC_CACHE_TARGETS,
        ),
        (
            env.local_app_data.join("Vivaldi").join("User Data"),
            CHROMIUM_FULL_CACHE_TARGETS,
        ),
    ];

    for (user_data_root, rel_targets) in chromium_specs {
        if has_reparse_ancestor_under(&user_data_root, &env.local_app_data) {
            continue;
        }
        collect_profile_cache_dirs(&user_data_root, rel_targets, &mut dirs);
    }

    // Opera Stable & Opera GX Stable (supports both direct and <Profile> layout).
    let opera_root = env.local_app_data.join("Opera Software");
    if !has_reparse_ancestor_under(&opera_root, &env.local_app_data) {
        for edition in ["Opera Stable", "Opera GX Stable"] {
            let edition_root = opera_root.join(edition);
            if !edition_root.is_dir() || is_reparse_point(&edition_root) {
                continue;
            }
            for segments in CHROMIUM_FULL_CACHE_TARGETS {
                push_safe_dir_segments(&edition_root, segments, &mut dirs);
            }
            collect_profile_cache_dirs(&edition_root, CHROMIUM_FULL_CACHE_TARGETS, &mut dirs);
        }
    }

    // Firefox strictly under %LocalAppData% (NEVER %APPDATA% Roaming!)
    let firefox_profiles = env
        .local_app_data
        .join("Mozilla")
        .join("Firefox")
        .join("Profiles");
    if !has_reparse_ancestor_under(&firefox_profiles, &env.local_app_data) {
        let firefox_targets: &[&[&str]] = &[&["cache2"], &["startupCache"], &["shader-cache"]];
        collect_profile_cache_dirs(&firefox_profiles, firefox_targets, &mut dirs);
    }

    dirs
}

fn discover_daily_app_cache_dirs(env: &ClassificationEnv) -> Vec<PathBuf> {
    let mut dirs = Vec::new();

    let app_specs: [(PathBuf, &Path, &[&[&str]]); 6] = [
        (
            env.roaming_app_data.join("discord"),
            &env.roaming_app_data,
            CHROMIUM_BASIC_CACHE_TARGETS,
        ),
        (
            env.local_app_data.join("Spotify"),
            &env.local_app_data,
            &[&["Data"], &["Storage"]],
        ),
        (
            env.roaming_app_data.join("Code"),
            &env.roaming_app_data,
            &[
                &["Cache", "Cache_Data"],
                &["CachedData"],
                &["GPUCache"],
                &["CachedExtensionVSIXs"],
            ],
        ),
        (
            env.local_app_data.join("Steam").join("htmlcache"),
            &env.local_app_data,
            CHROMIUM_BASIC_CACHE_TARGETS,
        ),
        (
            env.roaming_app_data.join("Microsoft").join("Teams"),
            &env.roaming_app_data,
            CHROMIUM_BASIC_CACHE_TARGETS,
        ),
        (
            env.local_app_data.join("Packages"),
            &env.local_app_data,
            &[&[
                "MSTeams_8wekyb3d8bbwe",
                "LocalCache",
                "Microsoft",
                "MSTeams",
                "EBWebView",
                "Default",
                "Cache",
                "Cache_Data",
            ]],
        ),
    ];

    for (app_root, env_base, rel_targets) in app_specs {
        if !app_root.is_dir() || has_reparse_ancestor_under(&app_root, env_base) {
            continue;
        }
        for segments in rel_targets {
            push_safe_dir_segments(&app_root, segments, &mut dirs);
        }
    }

    dirs
}

fn discover_msix_cache_dirs(env: &ClassificationEnv) -> Vec<PathBuf> {
    let mut dirs = Vec::new();
    let packages_root = env.local_app_data.join("Packages");
    if !packages_root.is_dir() || is_reparse_point(&packages_root) {
        return dirs;
    }
    let Ok(entries) = fs::read_dir(&packages_root) else {
        return dirs;
    };

    for entry in entries.flatten() {
        let pkg_dir = entry.path();
        if !pkg_dir.is_dir() || is_reparse_point(&pkg_dir) {
            continue;
        }
        push_safe_dir_segments(&pkg_dir, &["AC", "INetCache"], &mut dirs);
        push_safe_dir_segments(&pkg_dir, &["TempState"], &mut dirs);
    }

    dirs
}

fn push_safe_dir_segments(base: &Path, segments: &[&str], out: &mut Vec<PathBuf>) {
    let mut cur = base.to_path_buf();
    for seg in segments {
        cur.push(seg);
        if !cur.is_dir() || is_reparse_point(&cur) {
            return;
        }
    }
    out.push(cur);
}

fn has_reparse_ancestor_under(target: &Path, base: &Path) -> bool {
    let mut cur = Some(target);
    while let Some(p) = cur {
        if is_reparse_point(p) {
            return true;
        }
        if normalize_path_key(p) == normalize_path_key(base) {
            break;
        }
        cur = p.parent();
    }
    false
}

fn has_reparse_ancestor_in_env(target: &Path, env: &ClassificationEnv) -> bool {
    for base in [&env.local_app_data, &env.roaming_app_data, &env.user_profile] {
        if target.starts_with(base) {
            return has_reparse_ancestor_under(target, base);
        }
    }
    is_reparse_point(target)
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
            push_safe_dir_segments(&profile_dir, segments, out);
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
        default_checked: classified.default_checked,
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
