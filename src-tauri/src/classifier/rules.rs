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
    pub user_profile: PathBuf,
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
            .filter(|v| !v.is_empty())
            .map(|p| PathBuf::from(p).join("Downloads"))
            .unwrap_or_else(|| PathBuf::from(r"C:\Users\Default\Downloads"));

        let user_profile = std::env::var_os("USERPROFILE")
            .filter(|v| !v.is_empty())
            .map(PathBuf::from)
            .or_else(|| downloads_dir.parent().map(Path::to_path_buf))
            .unwrap_or_else(|| PathBuf::from(r"C:\Users\Default"));

        Self {
            windows_dir,
            program_files,
            program_files_x86,
            program_data,
            local_app_data,
            roaming_app_data,
            temp_dir,
            user_profile,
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
    pub default_checked: bool,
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

/// Checks whether `path` is an allowlisted MSIX cache subfolder (`AC\INetCache`, `TempState`,
/// or the narrow Microsoft Teams WebView cache) inside `%LocalAppData%\Packages\<Family>`.
pub fn is_msix_allowlisted_cache(path: &Path, env: &ClassificationEnv) -> bool {
    let packages_root = env.local_app_data.join("Packages");
    let Some(rel) = relative_segments_under(path, &packages_root) else {
        return false;
    };
    is_msix_inet_or_temp_segments(&rel) || is_msix_teams_webview_cache_segments(&rel)
}

fn is_msix_inet_or_temp_segments(rel: &[String]) -> bool {
    // rel[0] = <PackageFamilyName>
    if rel.first().is_none_or(String::is_empty) {
        return false;
    }
    if rel.len() >= 3 && rel[1] == "ac" && rel[2] == "inetcache" {
        return true;
    }
    if rel.len() >= 2 && rel[1] == "tempstate" {
        return true;
    }
    false
}

fn is_msix_teams_webview_cache_segments(rel: &[String]) -> bool {
    const TEAMS_CACHE_SEGMENTS: [&str; 8] = [
        "msteams_8wekyb3d8bbwe",
        "localcache",
        "microsoft",
        "msteams",
        "ebwebview",
        "default",
        "cache",
        "cache_data",
    ];
    rel.len() >= TEAMS_CACHE_SEGMENTS.len()
        && rel[..TEAMS_CACHE_SEGMENTS.len()]
            .iter()
            .zip(TEAMS_CACHE_SEGMENTS.iter())
            .all(|(actual, expected)| actual == expected)
}

pub fn shader_cache_roots(env: &ClassificationEnv) -> [PathBuf; 3] {
    [
        env.local_app_data.join("D3DSCache"),
        env.local_app_data.join("NVIDIA").join("DXCache"),
        env.local_app_data.join("AMD").join("DxCache"),
    ]
}

pub fn dev_cache_roots(env: &ClassificationEnv) -> Vec<PathBuf> {
    dev_cache_specs(env)
        .into_iter()
        .map(|(root, _, _)| root)
        .collect()
}

fn dev_cache_specs(env: &ClassificationEnv) -> [(PathBuf, &'static str, &'static str); 11] {
    [
        (
            env.local_app_data.join("npm-cache"),
            "SR-JNK-DEV-NPM",
            "Cache paket npm",
        ),
        (
            env.roaming_app_data.join("npm-cache"),
            "SR-JNK-DEV-NPM",
            "Cache paket npm",
        ),
        (
            env.local_app_data.join("pnpm-store"),
            "SR-JNK-DEV-PNPM",
            "Store paket pnpm",
        ),
        (
            env.local_app_data.join("pnpm").join("store"),
            "SR-JNK-DEV-PNPM",
            "Store paket pnpm",
        ),
        (
            env.local_app_data.join("Yarn").join("Cache"),
            "SR-JNK-DEV-YARN",
            "Cache paket Yarn",
        ),
        (
            env.local_app_data.join("pip").join("Cache"),
            "SR-JNK-DEV-PIP",
            "Cache paket Python pip",
        ),
        (
            env.user_profile
                .join(".cargo")
                .join("registry")
                .join("cache"),
            "SR-JNK-DEV-CARGO",
            "Cache registry Rust Cargo",
        ),
        (
            env.user_profile.join(".cargo").join("registry").join("src"),
            "SR-JNK-DEV-CARGO",
            "Ekstrak source Rust Cargo",
        ),
        (
            env.user_profile.join(".gradle").join("caches"),
            "SR-JNK-DEV-GRADLE",
            "Cache build Gradle",
        ),
        (
            env.user_profile.join(".nuget").join("packages"),
            "SR-JNK-DEV-NUGET",
            "Cache paket NuGet",
        ),
        (
            env.local_app_data.join("NuGet").join("v3-cache"),
            "SR-JNK-DEV-NUGET",
            "Cache indeks NuGet v3",
        ),
    ]
}

/// Returns true if `path` is a root directory of a pure-junk allowlist (such as `Temp`,
/// `CrashDumps`, shader caches, or dev package caches) so `inspect_appdata_dirs` avoids
/// duplicating it as `SR-APP-APPDATA` in Large & Apps.
pub fn is_pure_junk_root_dir(path: &Path, env: &ClassificationEnv) -> bool {
    let key = normalize_path_key(path);
    if key == normalize_path_key(&env.temp_dir)
        || key == normalize_path_key(&env.local_app_data.join("Temp"))
        || key == normalize_path_key(&env.local_app_data.join("CrashDumps"))
    {
        return true;
    }
    if shader_cache_roots(env)
        .iter()
        .any(|root| key == normalize_path_key(root))
    {
        return true;
    }
    dev_cache_specs(env)
        .iter()
        .any(|(root, _, _)| key == normalize_path_key(root))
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
                default_checked: true,
            });
        }
    }

    // Chromium-based browsers under %LocalAppData%\...\User Data\<Profile>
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
        (
            env.local_app_data.join("Vivaldi").join("User Data"),
            "SR-JNK-VIVALDI",
            "Cache browser Vivaldi",
            "vivaldi.exe",
            true,
        ),
    ];

    for (user_data_root, rule_code, label, process, allow_sw_cache) in chromium_targets {
        if let Some(rel) = relative_segments_under(path, &user_data_root) {
            if is_chromium_cache_subpath(&rel, allow_sw_cache) {
                return Some(JunkAllowlistMatch {
                    rule_code,
                    label,
                    associated_process: Some(process),
                    default_checked: true,
                });
            }
        }
    }

    // SR-JNK-OPERA: Opera Stable & Opera GX Stable (supports both direct and <Profile> layout).
    let opera_root = env.local_app_data.join("Opera Software");
    for edition in ["Opera Stable", "Opera GX Stable"] {
        if let Some(rel) = relative_segments_under(path, &opera_root.join(edition)) {
            if is_chromium_cache_segments(&rel, true) || is_chromium_cache_subpath(&rel, true) {
                return Some(JunkAllowlistMatch {
                    rule_code: "SR-JNK-OPERA",
                    label: "Cache browser Opera",
                    associated_process: Some("opera.exe"),
                    default_checked: true,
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
                default_checked: true,
            });
        }
    }

    // Daily student apps (strictly pure cache subdirectories, never sessions/settings/databases).
    // SR-JNK-APP-DISCORD
    if let Some(rel) = relative_segments_under(path, &env.roaming_app_data.join("discord")) {
        if is_chromium_cache_segments(&rel, false) {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-APP-DISCORD",
                label: "Cache aplikasi Discord",
                associated_process: Some("Discord.exe"),
                default_checked: true,
            });
        }
    }

    // SR-JNK-APP-SPOTIFY
    if let Some(rel) = relative_segments_under(path, &env.local_app_data.join("Spotify")) {
        if rel
            .first()
            .is_some_and(|seg| seg == "data" || seg == "storage")
        {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-APP-SPOTIFY",
                label: "Cache aplikasi Spotify",
                associated_process: Some("Spotify.exe"),
                default_checked: true,
            });
        }
    }

    // SR-JNK-APP-VSCODE
    if let Some(rel) = relative_segments_under(path, &env.roaming_app_data.join("Code")) {
        let is_vscode_cache = (rel.len() >= 2 && rel[0] == "cache" && rel[1] == "cache_data")
            || rel.first().is_some_and(|seg| {
                matches!(
                    seg.as_str(),
                    "cacheddata" | "gpucache" | "cachedextensionvsixs"
                )
            });
        if is_vscode_cache {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-APP-VSCODE",
                label: "Cache aplikasi Visual Studio Code",
                associated_process: Some("Code.exe"),
                default_checked: true,
            });
        }
    }

    // SR-JNK-APP-STEAM
    if let Some(rel) =
        relative_segments_under(path, &env.local_app_data.join("Steam").join("htmlcache"))
    {
        if is_chromium_cache_segments(&rel, false) {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-APP-STEAM",
                label: "Cache web aplikasi Steam",
                associated_process: Some("steam.exe"),
                default_checked: true,
            });
        }
    }

    // SR-JNK-APP-TEAMS (MSIX new Teams WebView cache + Classic Teams)
    let packages_root = env.local_app_data.join("Packages");
    if let Some(rel) = relative_segments_under(path, &packages_root) {
        if is_msix_teams_webview_cache_segments(&rel) {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-APP-TEAMS",
                label: "Cache aplikasi Microsoft Teams",
                associated_process: Some("ms-teams.exe"),
                default_checked: true,
            });
        }
        if is_msix_inet_or_temp_segments(&rel) {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-MSIX-CACHE",
                label: "Cache sementara aplikasi Microsoft Store (MSIX)",
                associated_process: None,
                default_checked: true,
            });
        }
    }

    if let Some(rel) = relative_segments_under(
        path,
        &env.roaming_app_data.join("Microsoft").join("Teams"),
    ) {
        if is_chromium_cache_segments(&rel, false) {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-APP-TEAMS",
                label: "Cache aplikasi Microsoft Teams",
                associated_process: Some("Teams.exe"),
                default_checked: true,
            });
        }
    }

    // SR-JNK-CRASHDUMP: strictly inside %LocalAppData%\CrashDumps
    if let Some(rel) = relative_segments_under(path, &env.local_app_data.join("CrashDumps")) {
        if !rel.is_empty() {
            return Some(JunkAllowlistMatch {
                rule_code: "SR-JNK-CRASHDUMP",
                label: "File crash dump aplikasi Windows (CrashDumps)",
                associated_process: None,
                default_checked: true,
            });
        }
    }

    // SR-JNK-DXCACHE: shader caches under %LocalAppData%
    for shader_root in shader_cache_roots(env) {
        if let Some(rel) = relative_segments_under(path, &shader_root) {
            if !rel.is_empty() {
                return Some(JunkAllowlistMatch {
                    rule_code: "SR-JNK-DXCACHE",
                    label: "Cache shader grafis (DirectX/GPU)",
                    associated_process: None,
                    default_checked: true,
                });
            }
        }
    }

    // SR-JNK-DEV-*: developer package manager caches (default_checked = false)
    for (dev_root, rule_code, label) in dev_cache_specs(env) {
        if let Some(rel) = relative_segments_under(path, &dev_root) {
            if !rel.is_empty() {
                return Some(JunkAllowlistMatch {
                    rule_code,
                    label,
                    associated_process: None,
                    default_checked: false,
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

/// Returns true if `path` lies strictly inside `%LocalAppData%\Programs`.
pub fn is_inside_per_user_programs(path: &Path, env: &ClassificationEnv) -> bool {
    relative_segments_under(path, &env.local_app_data.join("Programs"))
        .map(|rel| !rel.is_empty())
        .unwrap_or(false)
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
    is_chromium_cache_segments(&rel[1..], allow_service_worker_cache)
}

fn is_chromium_cache_segments(segs: &[String], allow_service_worker_cache: bool) -> bool {
    if segs.is_empty() {
        return false;
    }
    if segs.len() >= 2 && segs[0] == "cache" && segs[1] == "cache_data" {
        return true;
    }
    if segs[0] == "code cache" || segs[0] == "gpucache" {
        return true;
    }
    if allow_service_worker_cache
        && segs.len() >= 2
        && segs[0] == "service worker"
        && segs[1] == "cachestorage"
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
