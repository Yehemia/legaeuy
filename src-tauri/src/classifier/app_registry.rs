use std::path::{Path, PathBuf};

use crate::scanner::walker::{is_path_under_root, normalize_path_key};

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum AppSource {
    Win32Registry,
    MsixPackage,
}

/// Represents an installed Windows application (Win32 or MSIX/Store).
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InstalledApp {
    pub display_name: String,
    pub publisher: Option<String>,
    pub source: AppSource,
    pub package_family_name: Option<String>,
    /// Concrete installation directories and MSIX data directories owned by this app.
    pub owned_dirs: Vec<PathBuf>,
}

/// Result when a filesystem path matches an active installed application.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct AppPathMatch {
    pub display_name: String,
    pub publisher: Option<String>,
    pub source: AppSource,
    pub matched_root: PathBuf,
}

/// In-memory index of active Win32 and MSIX applications on Windows.
#[derive(Debug, Default, Clone)]
pub struct AppIndex {
    apps: Vec<InstalledApp>,
}

impl AppIndex {
    /// Creates an index directly from provided entries (ideal for deterministic unit tests).
    pub fn from_entries(apps: Vec<InstalledApp>) -> Self {
        Self { apps }
    }

    /// Scans Windows Registry Uninstall hives and MSIX PackageManager into an in-memory index.
    pub fn load_from_windows() -> Self {
        let mut apps = Vec::new();
        #[cfg(windows)]
        {
            apps.extend(read_win32_uninstall_entries());
            apps.extend(read_msix_packages());
        }
        Self { apps }
    }

    pub fn len(&self) -> usize {
        self.apps.len()
    }

    pub fn is_empty(&self) -> bool {
        self.apps.is_empty()
    }

    /// Returns the most specific active application that owns `path`, if any.
    pub fn find_owner_for_path(&self, path: &Path) -> Option<AppPathMatch> {
        let mut best: Option<(usize, AppPathMatch)> = None;

        for app in &self.apps {
            for dir in &app.owned_dirs {
                if is_path_under_root(path, dir) {
                    let specificity = normalize_path_key(dir).len();
                    let replace = best
                        .as_ref()
                        .map(|(best_len, _)| specificity > *best_len)
                        .unwrap_or(true);
                    if replace {
                        best = Some((
                            specificity,
                            AppPathMatch {
                                display_name: app.display_name.clone(),
                                publisher: app.publisher.clone(),
                                source: app.source,
                                matched_root: dir.clone(),
                            },
                        ));
                    }
                }
            }
        }

        best.map(|(_, m)| m)
    }

    /// Returns an active installed application whose owned directory equals or sits inside `candidate_dir`.
    pub fn find_app_under_dir(&self, candidate_dir: &Path) -> Option<&InstalledApp> {
        self.apps.iter().find(|app| {
            app.owned_dirs
                .iter()
                .any(|dir| is_path_under_root(dir, candidate_dir))
        })
    }

    /// Checks whether a candidate installer (via PE `ProductName`/`CompanyName` or MSI name)
    /// matches an already-installed application on the machine.
    pub fn find_matching_installed_app(
        &self,
        product_name: Option<&str>,
        company_name: Option<&str>,
        filename_stem: Option<&str>,
    ) -> Option<&InstalledApp> {
        let norm_product = product_name.map(normalize_app_token).filter(|s| s.len() >= 3);
        let norm_company = company_name.map(normalize_app_token).filter(|s| s.len() >= 3);
        let norm_stem = filename_stem
            .map(clean_installer_stem)
            .filter(|s| s.len() >= 3);

        for app in &self.apps {
            let app_name = normalize_app_token(&app.display_name);
            if app_name.len() < 3 {
                continue;
            }
            let app_pub = app
                .publisher
                .as_deref()
                .map(normalize_app_token)
                .filter(|s| s.len() >= 3);

            if let Some(ref prod) = norm_product {
                if names_match(&app_name, prod) {
                    if let (Some(ref c), Some(ref p)) = (&norm_company, &app_pub) {
                        if publishers_compatible(c, p) {
                            return Some(app);
                        }
                    } else {
                        return Some(app);
                    }
                }
            }

            if norm_product.is_none() {
                if let Some(ref stem) = norm_stem {
                    if names_match(&app_name, stem) {
                        return Some(app);
                    }
                }
            }
        }

        None
    }
}

/// Normalizes an application or publisher name into lowercase alphanumeric tokens.
pub fn normalize_app_token(raw: &str) -> String {
    let mut out = String::with_capacity(raw.len());
    let mut prev_space = true;
    for ch in raw.chars() {
        if ch.is_ascii_alphanumeric() {
            out.push(ch.to_ascii_lowercase());
            prev_space = false;
        } else if !prev_space {
            out.push(' ');
            prev_space = true;
        }
    }
    out.trim().to_string()
}

fn clean_installer_stem(stem: &str) -> String {
    let norm = normalize_app_token(stem);
    let noise = [
        "setup",
        "installer",
        "install",
        "x64",
        "x86",
        "win64",
        "win32",
        "amd64",
        "arm64",
        "exe",
        "msi",
        "user",
        "system",
        "offline",
        "online",
        "standalone",
    ];
    let kept: Vec<&str> = norm
        .split_whitespace()
        .filter(|tok| !noise.contains(tok) && !tok.chars().all(|c| c.is_ascii_digit()))
        .collect();
    kept.join(" ")
}

fn names_match(installed_norm: &str, candidate_norm: &str) -> bool {
    if installed_norm == candidate_norm {
        return true;
    }
    let shorter = if installed_norm.len() <= candidate_norm.len() {
        installed_norm
    } else {
        candidate_norm
    };
    let longer = if installed_norm.len() <= candidate_norm.len() {
        candidate_norm
    } else {
        installed_norm
    };

    // Guard against overly short generic tokens like "app" or "pro".
    if shorter.len() < 4 {
        return false;
    }

    // Whole-word boundary check so "code" does not match "codec".
    let padded_longer = format!(" {longer} ");
    let padded_shorter = format!(" {shorter} ");
    padded_longer.contains(&padded_shorter)
}

fn publishers_compatible(a: &str, b: &str) -> bool {
    if a == b || a.contains(b) || b.contains(a) {
        return true;
    }
    let first_a = a.split_whitespace().next().unwrap_or("");
    let first_b = b.split_whitespace().next().unwrap_or("");
    first_a.len() >= 3 && first_a == first_b
}

/// Extracts a safe concrete application directory from a Windows `DisplayIcon` or `UninstallString`.
pub fn extract_app_dir_from_command(raw: &str) -> Option<PathBuf> {
    let trimmed = raw.trim();
    if trimmed.is_empty() {
        return None;
    }

    let extracted = if let Some(rest) = trimmed.strip_prefix('"') {
        rest.split('"').next().unwrap_or("")
    } else if let Some(idx) = trimmed.to_ascii_lowercase().find(".exe") {
        &trimmed[..idx + 4]
    } else if let Some(idx) = trimmed.to_ascii_lowercase().find(".ico") {
        &trimmed[..idx + 4]
    } else {
        trimmed.split(',').next().unwrap_or(trimmed).trim()
    };

    let clean = extracted.trim().trim_matches('"');
    let path = Path::new(clean);
    if !path.is_absolute() {
        return None;
    }

    let lower = clean.to_ascii_lowercase();
    if lower.ends_with("msiexec.exe") || lower.ends_with("rundll32.exe") {
        return None;
    }

    let candidate = if path.extension().is_some() {
        path.parent()?.to_path_buf()
    } else {
        path.to_path_buf()
    };

    if is_too_broad_app_dir(&candidate) {
        None
    } else {
        Some(candidate)
    }
}

/// Rejects generic top-level OS or shared roots from ever being attributed to a single app.
pub fn is_too_broad_app_dir(path: &Path) -> bool {
    let key = normalize_path_key(path);
    if key.len() <= 3 {
        return true;
    }
    let broad_exact = [
        r"c:\windows",
        r"c:\windows\system32",
        r"c:\windows\syswow64",
        r"c:\program files",
        r"c:\program files (x86)",
        r"c:\programdata",
        r"c:\users",
    ];
    if broad_exact.contains(&key.as_str()) {
        return true;
    }
    if key.starts_with(r"c:\windows\") {
        return true;
    }
    if key.ends_with(r"\appdata\local")
        || key.ends_with(r"\appdata\roaming")
        || key.ends_with(r"\appdata\local\programs")
        || key.ends_with(r"\downloads")
        || key.ends_with(r"\desktop")
    {
        return true;
    }
    false
}

#[cfg(windows)]
fn read_win32_uninstall_entries() -> Vec<InstalledApp> {
    use winreg::enums::{HKEY_CURRENT_USER, HKEY_LOCAL_MACHINE, KEY_READ};
    use winreg::RegKey;

    let sources = [
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
        (
            HKEY_LOCAL_MACHINE,
            r"SOFTWARE\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
        (
            HKEY_CURRENT_USER,
            r"SOFTWARE\Microsoft\Windows\CurrentVersion\Uninstall",
        ),
    ];

    let mut result = Vec::new();
    for (hive, subkey_path) in sources {
        let Ok(root) = RegKey::predef(hive).open_subkey_with_flags(subkey_path, KEY_READ) else {
            continue;
        };
        for key_name in root.enum_keys().flatten() {
            let Ok(subkey) = root.open_subkey_with_flags(&key_name, KEY_READ) else {
                continue;
            };
            let display_name: String = match subkey.get_value("DisplayName") {
                Ok(v) => v,
                Err(_) => continue,
            };
            let display_name = display_name.trim().to_string();
            if display_name.is_empty() {
                continue;
            }

            let publisher = subkey
                .get_value::<String, _>("Publisher")
                .ok()
                .map(|s| s.trim().to_string())
                .filter(|s| !s.is_empty());

            let mut owned_dirs = Vec::new();
            if let Ok(loc) = subkey.get_value::<String, _>("InstallLocation") {
                let trimmed = loc.trim().trim_matches('"');
                if !trimmed.is_empty() {
                    let p = PathBuf::from(trimmed);
                    if p.is_absolute() && !is_too_broad_app_dir(&p) {
                        push_unique_dir(&mut owned_dirs, p);
                    }
                }
            }
            if let Ok(icon) = subkey.get_value::<String, _>("DisplayIcon") {
                if let Some(dir) = extract_app_dir_from_command(&icon) {
                    push_unique_dir(&mut owned_dirs, dir);
                }
            }
            if let Ok(uninst) = subkey.get_value::<String, _>("UninstallString") {
                if let Some(dir) = extract_app_dir_from_command(&uninst) {
                    push_unique_dir(&mut owned_dirs, dir);
                }
            }

            result.push(InstalledApp {
                display_name,
                publisher,
                source: AppSource::Win32Registry,
                package_family_name: None,
                owned_dirs,
            });
        }
    }

    result
}

#[cfg(windows)]
fn read_msix_packages() -> Vec<InstalledApp> {
    use windows::core::HSTRING;
    use windows::Management::Deployment::PackageManager;

    let Ok(pm) = PackageManager::new() else {
        return Vec::new();
    };
    let Ok(packages) = pm.FindPackagesByUserSecurityId(&HSTRING::new()) else {
        return Vec::new();
    };

    let local_app_data = std::env::var_os("LOCALAPPDATA").map(PathBuf::from);
    let mut result = Vec::new();

    for pkg in packages {
        let Ok(id) = pkg.Id() else {
            continue;
        };
        let family_name = id
            .FamilyName()
            .ok()
            .map(|h| h.to_string())
            .filter(|s| !s.is_empty());
        let display_name = pkg
            .DisplayName()
            .ok()
            .map(|h| h.to_string())
            .filter(|s| !s.trim().is_empty())
            .or_else(|| id.Name().ok().map(|h| h.to_string()))
            .unwrap_or_default();

        if display_name.is_empty() {
            continue;
        }

        let publisher = pkg
            .PublisherDisplayName()
            .ok()
            .map(|h| h.to_string())
            .filter(|s| !s.trim().is_empty());

        let mut owned_dirs = Vec::new();
        if let Ok(path_str) = pkg.InstalledPath() {
            let p = PathBuf::from(path_str.to_string());
            if p.is_absolute() && !is_too_broad_app_dir(&p) {
                push_unique_dir(&mut owned_dirs, p);
            }
        }
        if let (Some(ref lad), Some(ref fam)) = (&local_app_data, &family_name) {
            let pkg_data = lad.join("Packages").join(fam);
            push_unique_dir(&mut owned_dirs, pkg_data);
        }

        result.push(InstalledApp {
            display_name,
            publisher,
            source: AppSource::MsixPackage,
            package_family_name: family_name,
            owned_dirs,
        });
    }

    result
}

#[cfg(windows)]
fn push_unique_dir(dirs: &mut Vec<PathBuf>, candidate: PathBuf) {
    let key = normalize_path_key(&candidate);
    if !dirs.iter().any(|d| normalize_path_key(d) == key) {
        dirs.push(candidate);
    }
}
