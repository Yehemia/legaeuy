use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};

use crate::scanner::walker::{is_reparse_point, walk_safe, WalkOptions};

#[cfg(windows)]
use std::ffi::c_void;
#[cfg(windows)]
use std::os::windows::ffi::OsStrExt;
#[cfg(windows)]
use windows::core::PCWSTR;
#[cfg(windows)]
use windows::Win32::Storage::FileSystem::{
    GetFileVersionInfoSizeW, GetFileVersionInfoW, VerQueryValueW,
};

/// Metadata extracted safely from a Windows PE executable without running it.
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct PeVersionInfo {
    pub product_name: Option<String>,
    pub company_name: Option<String>,
    pub file_description: Option<String>,
    pub original_filename: Option<String>,
}

/// Returns true if `path` has an installer extension (`.exe` or `.msi`).
pub fn is_installer_extension(path: &Path) -> bool {
    matches!(lowercase_ext(path).as_deref(), Some("exe" | "msi"))
}

/// Returns true if `path` is a common extractable archive (`.zip`, `.7z`, `.rar`).
pub fn is_extractable_archive(path: &Path) -> bool {
    matches!(lowercase_ext(path).as_deref(), Some("zip" | "7z" | "rar"))
}

/// Returns true if `path` is an archive or disc image (`.zip`, `.7z`, `.rar`, `.iso`).
pub fn is_archive_or_image(path: &Path) -> bool {
    matches!(
        lowercase_ext(path).as_deref(),
        Some("zip" | "7z" | "rar" | "iso")
    )
}

/// Returns true if `path` looks like an installer package based on extension, filename, or PE metadata.
pub fn looks_like_installer(path: &Path, pe: Option<&PeVersionInfo>) -> bool {
    let ext = lowercase_ext(path);
    if ext.as_deref() == Some("msi") {
        return true;
    }
    if ext.as_deref() != Some("exe") {
        return false;
    }

    let keywords = [
        "setup",
        "installer",
        "install",
        "uninstall",
        "redist",
        "bootstrapper",
        "updater",
    ];

    if let Some(stem) = path.file_stem().and_then(|s| s.to_str()) {
        let lower = stem.to_ascii_lowercase();
        if keywords.iter().any(|kw| lower.contains(kw)) {
            return true;
        }
    }

    if let Some(info) = pe {
        for field in [
            info.file_description.as_deref(),
            info.original_filename.as_deref(),
            info.product_name.as_deref(),
        ]
        .into_iter()
        .flatten()
        {
            let lower = field.to_ascii_lowercase();
            if keywords.iter().any(|kw| lower.contains(kw)) {
                return true;
            }
        }
    }

    false
}

/// Checks `SR-DL-ARCHIVE-EXTRACTED`: returns the non-empty sibling directory with the exact
/// same stem as `archive_path` inside the same parent directory, if one exists.
pub fn find_extracted_sibling_dir(archive_path: &Path) -> Option<PathBuf> {
    if !is_extractable_archive(archive_path) {
        return None;
    }
    let parent = archive_path.parent()?;
    let stem = archive_path.file_stem()?;
    let sibling = parent.join(stem);

    if !sibling.exists() || is_reparse_point(&sibling) {
        return None;
    }
    let meta = std::fs::symlink_metadata(&sibling).ok()?;
    if !meta.is_dir() {
        return None;
    }
    let mut entries = std::fs::read_dir(&sibling).ok()?;
    if entries.next().is_some() {
        Some(sibling)
    } else {
        None
    }
}

/// Safely checks whether `dir` contains any `.exe`, `.sys`, or `.com` binary without following
/// NTFS junctions or opening cloud-only placeholder files.
pub fn dir_contains_binary_extensions(dir: &Path, extensions: &[&str], max_depth: usize) -> bool {
    if !dir.is_dir() || is_reparse_point(dir) {
        return false;
    }

    let stop = AtomicBool::new(false);
    let options = WalkOptions {
        max_depth: Some(max_depth),
        cloud_roots: Vec::new(),
        excluded_roots: Vec::new(),
        excluded_dir_names: Vec::new(),
        dev_artifact_dir_names: Vec::new(),
        compute_physical_size: false,
        emit_dirs: false,
    };

    let mut found = false;
    walk_safe(dir, &options, &stop, |entry| {
        if let Some(ext) = lowercase_ext(&entry.path) {
            if extensions.iter().any(|target| *target == ext) {
                found = true;
                stop.store(true, Ordering::Relaxed);
            }
        }
    });
    found
}

/// Reads PE `VersionInfo` strings (`ProductName`, `CompanyName`, `FileDescription`,
/// `OriginalFilename`) via Win32 `GetFileVersionInfoW` without executing the file.
pub fn read_pe_version_info(path: &Path) -> Option<PeVersionInfo> {
    #[cfg(windows)]
    {
        if lowercase_ext(path).as_deref() != Some("exe") {
            return None;
        }
        let wide_path: Vec<u16> = path
            .as_os_str()
            .encode_wide()
            .chain(std::iter::once(0))
            .collect();

        let mut handle: u32 = 0;
        // SAFETY: `wide_path` is a valid null-terminated UTF-16 string alive during the call,
        // and `handle` is an aligned mutable `u32` on the stack.
        let size = unsafe { GetFileVersionInfoSizeW(PCWSTR(wide_path.as_ptr()), Some(&mut handle)) };
        if size == 0 {
            return None;
        }

        let mut buffer = vec![0u8; size as usize];
        // SAFETY: `buffer` has length `size` bytes and remains valid and exclusively owned
        // throughout the Win32 call.
        let ok = unsafe {
            GetFileVersionInfoW(
                PCWSTR(wide_path.as_ptr()),
                Some(0),
                size,
                buffer.as_mut_ptr().cast::<c_void>(),
            )
        };
        if ok.is_err() {
            return None;
        }

        let mut locales = Vec::with_capacity(4);
        if let Some(detected) = query_translation_locale(&buffer) {
            locales.push(detected);
        }
        for fallback in [(0x0409u16, 0x04B0u16), (0x0409, 0x04E4), (0x0000, 0x04B0)] {
            if !locales.contains(&fallback) {
                locales.push(fallback);
            }
        }

        let mut info = PeVersionInfo::default();
        for (lang, cp) in locales {
            if info.product_name.is_none() {
                info.product_name = query_version_string(&buffer, lang, cp, "ProductName");
            }
            if info.company_name.is_none() {
                info.company_name = query_version_string(&buffer, lang, cp, "CompanyName");
            }
            if info.file_description.is_none() {
                info.file_description = query_version_string(&buffer, lang, cp, "FileDescription");
            }
            if info.original_filename.is_none() {
                info.original_filename =
                    query_version_string(&buffer, lang, cp, "OriginalFilename");
            }
            if info.product_name.is_some() && info.company_name.is_some() {
                break;
            }
        }

        if info == PeVersionInfo::default() {
            None
        } else {
            Some(info)
        }
    }
    #[cfg(not(windows))]
    {
        let _ = path;
        None
    }
}

#[cfg(windows)]
fn query_translation_locale(buffer: &[u8]) -> Option<(u16, u16)> {
    let sub_block: Vec<u16> = r"\VarFileInfo\Translation"
        .encode_utf16()
        .chain(std::iter::once(0))
        .collect();
    let mut ptr: *mut c_void = std::ptr::null_mut();
    let mut len: u32 = 0;

    // SAFETY: `buffer` holds initialized version info data, `sub_block` is null-terminated UTF-16,
    // and `ptr`/`len` are valid stack out-parameters.
    let found = unsafe {
        VerQueryValueW(
            buffer.as_ptr().cast::<c_void>(),
            PCWSTR(sub_block.as_ptr()),
            &mut ptr,
            &mut len,
        )
    };
    if !found.as_bool() || ptr.is_null() || len < 4 {
        return None;
    }

    let base = buffer.as_ptr() as usize;
    let end = base.checked_add(buffer.len())?;
    let addr = ptr as usize;
    if addr < base || addr.checked_add(4)? > end {
        return None;
    }

    // SAFETY: Verified `addr..addr+4` lies completely within `buffer`; reading unaligned bytes
    // via `read_unaligned` avoids any alignment assumptions on untrusted PE resources.
    let bytes = unsafe { std::ptr::read_unaligned(ptr as *const [u8; 4]) };
    let lang = u16::from_le_bytes([bytes[0], bytes[1]]);
    let codepage = u16::from_le_bytes([bytes[2], bytes[3]]);
    Some((lang, codepage))
}

#[cfg(windows)]
fn query_version_string(buffer: &[u8], lang: u16, codepage: u16, field: &str) -> Option<String> {
    let query = format!(r"\StringFileInfo\{lang:04X}{codepage:04X}\{field}");
    let sub_block: Vec<u16> = query.encode_utf16().chain(std::iter::once(0)).collect();
    let mut ptr: *mut c_void = std::ptr::null_mut();
    let mut len_u16: u32 = 0;

    // SAFETY: `buffer` contains valid version info bytes, `sub_block` is null-terminated UTF-16,
    // and `ptr`/`len_u16` are valid stack out-parameters.
    let found = unsafe {
        VerQueryValueW(
            buffer.as_ptr().cast::<c_void>(),
            PCWSTR(sub_block.as_ptr()),
            &mut ptr,
            &mut len_u16,
        )
    };
    if !found.as_bool() || ptr.is_null() || len_u16 == 0 {
        return None;
    }

    let byte_len = (len_u16 as usize).checked_mul(2)?;
    let base = buffer.as_ptr() as usize;
    let end = base.checked_add(buffer.len())?;
    let addr = ptr as usize;
    if addr < base || addr.checked_add(byte_len)? > end {
        return None;
    }

    let mut units = Vec::with_capacity(len_u16 as usize);
    for i in 0..(len_u16 as usize) {
        // SAFETY: Each 2-byte offset lies strictly within `buffer`, and `read_unaligned`
        // safely handles arbitrary alignment inside untrusted PE resource blocks.
        let unit = unsafe { std::ptr::read_unaligned((ptr as *const u16).add(i)) };
        if unit == 0 {
            break;
        }
        units.push(unit);
    }

    let decoded = String::from_utf16_lossy(&units).trim().to_string();
    if decoded.is_empty() {
        None
    } else {
        Some(decoded)
    }
}

pub fn lowercase_ext(path: &Path) -> Option<String> {
    path.extension()
        .and_then(|e| e.to_str())
        .map(|s| s.to_ascii_lowercase())
}
