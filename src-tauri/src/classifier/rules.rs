use std::path::{Path, PathBuf};

use crate::scanner::walker::{detect_cloud_roots, is_path_under_root, normalize_path_key};

/// Environment paths used by the deterministic safety classifier.
/// Configurable so unit tests can run completely isolated inside a `TempDir`.
#[derive(Debug, Clone)]
pub struct ClassificationEnv {
    pub windows_dir: PathBuf,
    pub program_files: PathBuf,
    pub program_files_x86: PathBuf,
    pub program_data: PathBuf,
    pub local_app_data: PathBuf,
    pub roaming_app_data: PathBuf,
    pub temp_dir: PathBuf,
    pub downloads_dir: PathBuf,
    pub cloud_roots: Vec<PathBuf>,
}

impl ClassificationEnv {
    /// Builds paths from standard Windows environment variables.
    pub fn from_system() -> Self {
        let windows_dir = std::env::var_os("SystemRoot")
            .or_else(|| std::env::var_os("WINDIR"))
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Windows"));

        let program_files = std::env::var_os("ProgramFiles")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Program Files"));

        let program_files_x86 = std::env::var_os("ProgramFiles(x86)")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Program Files (x86)"));

        let program_data = std::env::var_os("ProgramData")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\ProgramData"));

        let local_app_data = std::env::var_os("LOCALAPPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Users\Default\AppData\Local"));

        let roaming_app_data = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .unwrap_or_else(|| PathBuf::from(r"C:\Users\Default\AppData\Roaming"));

        let temp_dir = std::env::temp_dir();

        let downloads_dir = std::env::var_os("USERPROFILE")
            .map(|p| PathBuf::from(p).join("Downloads"))
            .unwrap_or_else(|| PathBuf::from(r"C:\Users\Default\Downloads"));

        Self {
            windows_dir,
            program_files,
            program_files_x86,
            program_data,
            local_app_data,
            roaming_app_data,
            temp_dir,
            downloads_dir,
            cloud_roots: detect_cloud_roots(),
        }
    }
}

/// Metadata for a verified allowlisted junk target (`SR-JNK-*`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct JunkAllowlistMatch {
    pub rule_code: &'static str,
    pub label: &'static str,
    pub associated_process: Option<&'static str>,
}

/// Built-in Windows folders directly inside `Program Files` / `Program Files (x86)` that must
/// never be treated as orphan leftovers.
const BUILTIN_PROGRAM_FILES_FOLDERS: &[&str] = &[
    "common files",
    "windows defender",
    "windows defender advanced threat protection",
    "windows nt",
    "internet explorer",
    "modifiablewindowsapps",
    "windowsapps",
    "windows mail",
    "windows media player",
    "windows photo viewer",
    "windows sidebar",
    "windowspowershell",
    "msbuild",
    "reference assemblies",
    "uninstall information",
];

/// Priority 1 (`SR-SYS-*`): returns the matching system rule code if `path` is absolutely locked.
pub fn match_system_lock(path: &Path, env: &ClassificationEnv) -> Option<&'static str> {
    let key = normalize_path_key(path);

    // SR-SYS-WIN: C:\Windows\** (or configured SystemRoot)
    if is_path_under_root(path, &env.windows_dir) || is_path_under_root(path, Path::new(r"C:\Windows")) {
        return Some("SR-SYS-WIN");
    }

    // Drive-root system structures (<Drive>:\...)
    if let Some(after_drive) = strip_drive_prefix(&key) {
        // SR-SYS-BOOT
        if matches_segment_or_prefix(after_drive, "boot")
            || matches_segment_or_prefix(after_drive, "recovery")
            || matches_segment_or_prefix(after_drive, "efi")
            || after_drive == "bootmgr"
        {
            return Some("SR-SYS-BOOT");
        }

        // SR-SYS-VOL
        if matches_segment_or_prefix(after_drive, "system volume information")
            || matches_segment_or_prefix(after_drive, "$recycle.bin")
            || matches_segment_or_prefix(after_drive, "config.msi")
        {
            return Some("SR-SYS-VOL");
        }

        // SR-SYS-MEM
        if matches!(
            after_drive,
            "pagefile.sys" | "hiberfil.sys" | "swapfile.sys" | "dumpstack.log.tmp"
        ) {
            return Some("SR-SYS-MEM");
        }
    }

    // SR-SYS-MSFT: ProgramData\Microsoft, WindowsApps, LocalAppData\Microsoft\Windows,
    // and built-in Windows folders inside Program Files.
    if is_path_under_root(path, &env.program_data.join("Microsoft"))
        || is_path_under_root(path, &env.program_files.join("WindowsApps"))
        || is_path_under_root(path, &env.local_app_data.join("Microsoft").join("Windows"))
    {
        return Some("SR-SYS-MSFT");
    }

    if is_builtin_program_files_path(path, env) {
        return Some("SR-SYS-MSFT");
    }

    None
}

/// Checks whether `path` is inside a built-in Windows folder under `Program Files` / `(x86)`.
pub fn is_builtin_program_files_path(path: &Path, env: &ClassificationEnv) -> bool {
    for pf in [&env.program_files, &env.program_files_x86] {
        if let Some(rel) = relative_segments_under(path, pf) {
            if let Some(first) = rel.first() {
                if BUILTIN_PROGRAM_FILES_FOLDERS.contains(&first.as_str()) {
                    return true;
                }
            }
        }
    }
    false
}

/// Checks whether `path` is an allowlisted MSIX cache subfolder (`AC\INetCache` or `LocalCache`)
/// inside `%LocalAppData%\Packages\<Family>`.
pub fn is_msix_allowlisted_cache(path: &Path, env: &ClassificationEnv) -> bool {
    let packages_root = env.local_app_data.join("Packages");
    let Some(rel) = relative_segments_under(path, &packages_root) else {
        return false;
    };
    // rel[0] = <PackageFamilyName>
    if rel.len() >= 3 && rel[1] == "ac" && rel[2] == "inetcache" {
        return true;
    }
    if rel.len() >= 2 && rel[1] == "localcache" {
        return true;
    }
    false
}

/// Priority 4 (`SR-JNK-*`): strictly matches only allowlisted junk/cache paths.
/// NEVER matches browser cookies, login data, sessions, or `%APPDATA%\Mozilla\Firefox`.
pub fn match_junk_allowlist(path: &Path, env: &ClassificationEnv) -> Option<JunkAllowlistMatch> {
    // SR-JNK-TEMP: files or subfolders strictly inside %TEMP% (not %TEMP% itself).
    if let Some(rel) = relative_segments_under(path, &env.temp_dir) {
        if !rel.is_empty() {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-TEMP",
                label: "File sementara Windows (Temp)",
                associated_process: None,
            });
        }
    }

    // Chromium-based browsers under %LocalAppData%
    let chromium_targets = [
        (
            env.local_app_data
                .join("Google")
                .join("Chrome")
                .join("User Data"),
            "SR-JNK-CHROME",
            "Cache browser Google Chrome",
            "chrome.exe",
            true,
        ),
        (
            env.local_app_data
                .join("Microsoft")
                .join("Edge")
                .join("User Data"),
            "SR-JNK-EDGE",
            "Cache browser Microsoft Edge",
            "msedge.exe",
            true,
        ),
        (
            env.local_app_data
                .join("BraveSoftware")
                .join("Brave-Browser")
                .join("User Data"),
            "SR-JNK-BRAVE",
            "Cache browser Brave",
            "brave.exe",
            false,
        ),
    ];

    for (user_data_root, rule_code, label, process, allow_sw_cache) in chromium_targets {
        if let Some(rel) = relative_segments_under(path, &user_data_root) {
            if is_chromium_cache_subpath(&rel, allow_sw_cache) {
                return Some(JunkAllowlistMatch {
                    rule_code,
                    label,
                    associated_process: Some(process),
                });
            }
        }
    }

    // SR-JNK-FIREFOX: strictly %LocalAppData%\Mozilla\Firefox\Profiles\<Profile>\(cache2|startupCache|shader-cache)
    let firefox_local = env
        .local_app_data
        .join("Mozilla")
        .join("Firefox")
        .join("Profiles");
    if let Some(rel) = relative_segments_under(path, &firefox_local) {
        if rel.len() >= 2 && matches!(rel[1].as_str(), "cache2" | "startupcache" | "shader-cache") {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-FIREFOX",
                label: "Cache browser Mozilla Firefox",
                associated_process: Some("firefox.exe"),
            });
        }
    }

    // SR-JNK-DXCACHE: shader caches under %LocalAppData%
    let shader_roots = [
        env.local_app_data.join("D3DSCache"),
        env.local_app_data.join("NVIDIA").join("DXCache"),
        env.local_app_data.join("AMD").join("DxCache"),
    ];
    for shader_root in shader_roots {
        if let Some(rel) = relative_segments_under(path, &shader_root) {
            if !rel.is_empty() {
                return Some(JunkAllowlistMatch {
                    rule_code: "SR-JNK-DXCACHE",
                    label: "Cache shader grafis (DirectX/GPU)",
                    associated_process: None,
                });
            }
        }
    }

    None
}

/// Returns true if `path` is a direct child directory (depth 1) under `Program Files` or `(x86)`.
pub fn is_direct_program_files_subfolder(path: &Path, env: &ClassificationEnv) -> bool {
    for pf in [&env.program_files, &env.program_files_x86] {
        if let Some(rel) = relative_segments_under(path, pf) {
            if rel.len() == 1 {
                return true;
            }
        }
    }
    false
}

/// Returns true if `path` lies inside `Program Files` or `Program Files (x86)`.
pub fn is_inside_program_files(path: &Path, env: &ClassificationEnv) -> bool {
    is_path_under_root(path, &env.program_files)
        || is_path_under_root(path, &env.program_files_x86)
}

/// Returns true if `path` lies strictly inside `Downloads`.
pub fn is_inside_downloads(path: &Path, env: &ClassificationEnv) -> bool {
    relative_segments_under(path, &env.downloads_dir)
        .map(|rel| !rel.is_empty())
        .unwrap_or(false)
}

/// Returns true if `path` lies inside `%LocalAppData%` or `%APPDATA%`.
pub fn is_inside_appdata(path: &Path, env: &ClassificationEnv) -> bool {
    is_path_under_root(path, &env.local_app_data) || is_path_under_root(path, &env.roaming_app_data)
}

fn is_chromium_cache_subpath(rel: &[String], allow_service_worker_cache: bool) -> bool {
    // rel[0] is profile name (e.g. "default", "profile 1").
    if rel.len() < 2 {
        return false;
    }
    if rel.len() >= 3 && rel[1] == "cache" && rel[2] == "cache_data" {
        return true;
    }
    if rel[1] == "code cache" || rel[1] == "gpucache" {
        return true;
    }
    if allow_service_worker_cache
        && rel.len() >= 3
        && rel[1] == "service worker"
        && rel[2] == "cachestorage"
    {
        return true;
    }
    false
}

fn strip_drive_prefix(normalized_key: &str) -> Option<&str> {
    let bytes = normalized_key.as_bytes();
    if bytes.len() >= 3 && bytes[0].is_ascii_alphabetic() && bytes[1] == b':' && bytes[2] == b'\\' {
        Some(&normalized_key[3..])
    } else {
        None
    }
}

fn matches_segment_or_prefix(after_drive: &str, segment: &str) -> bool {
    after_drive == segment
        || (after_drive.len() > segment.len()
            && after_drive.starts_with(segment)
            && after_drive.as_bytes()[segment.len()] == b'\\')
}

/// Returns lowercase relative path segments if `path` lies inside `root`.
pub fn relative_segments_under(path: &Path, root: &Path) -> Option<Vec<String>> {
    if !is_path_under_root(path, root) {
        return None;
    }
    let path_key = normalize_path_key(path);
    let root_key = normalize_path_key(root);
    if path_key == root_key {
        return Some(Vec::new());
    }
    let suffix = if root_key.ends_with('\\') {
        &path_key[root_key.len()..]
    } else {
        &path_key[root_key.len() + 1..]
    };
    Some(
        suffix
            .split('\\')
            .filter(|s| !s.is_empty())
            .map(|s| s.to_string())
            .collect(),
    )
}
