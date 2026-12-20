use std::fs;
use std::path::{Path, PathBuf};

use serde::{Deserialize, Serialize};
use uuid::Uuid;

use crate::classifier::app_registry::AppIndex;
use crate::classifier::downloads_inspect::dir_contains_binary_extensions;
use crate::classifier::rules::{
    is_direct_program_files_subfolder, match_system_lock, ClassificationEnv,
};
use crate::models::{SkipReasonCode, SkippedCleanupItem};
use crate::scanner::walker::is_reparse_point;
use crate::storage::local_store::LocalStore;

use super::shell_delete::map_io_error;

/// CLI flag passed when spawning the on-demand elevated worker sub-process.
pub const ELEVATED_DELETE_ARG: &str = "--elevated-permanent-delete";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElevatedTarget {
    pub path: String,
    pub display_name: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElevatedDeleteManifest {
    pub session_token: String,
    pub targets: Vec<ElevatedTarget>,
    pub result_path: String,
}

#[derive(Debug, Clone, Default, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ElevatedDeleteReport {
    pub succeeded_paths: Vec<String>,
    pub skipped_items: Vec<SkippedCleanupItem>,
}

/// Checks CLI args at startup before Tauri launches. If `--elevated-permanent-delete <manifest>`
/// is present, runs the guarded elevated worker and returns `Some(exit_code)` so `main()` exits
/// immediately without opening a second GUI window.
pub fn maybe_run_from_cli_args() -> Option<i32> {
    let mut args = std::env::args().skip(1);
    while let Some(arg) = args.next() {
        if arg == ELEVATED_DELETE_ARG {
            let Some(manifest_str) = args.next() else {
                return Some(2);
            };
            let manifest_path = PathBuf::from(manifest_str);
            let env = ClassificationEnv::from_system();
            let app_index = AppIndex::load_from_windows();
            return match execute_elevated_manifest(&manifest_path, &env, &app_index) {
                Ok(()) => Some(0),
                Err(_) => Some(1),
            };
        }
    }
    None
}

/// Runs inside the elevated child process. Independently re-validates every target in the manifest
/// so even a tampered manifest can NEVER delete system paths, active apps, junctions, or folders
/// containing `.exe`/`.sys`/`.com`.
pub fn execute_elevated_manifest(
    manifest_path: &Path,
    env: &ClassificationEnv,
    app_index: &AppIndex,
) -> Result<(), String> {
    let raw = fs::read_to_string(manifest_path)
        .map_err(|e| format!("Failed to read elevated manifest: {e}"))?;
    let manifest: ElevatedDeleteManifest =
        serde_json::from_str(&raw).map_err(|e| format!("Invalid elevated manifest format: {e}"))?;

    let mut report = ElevatedDeleteReport::default();

    for target in &manifest.targets {
        let path = Path::new(&target.path);
        if let Err((reason_code, user_message)) = validate_elevated_orphan_target(path, env, app_index) {
            report.skipped_items.push(SkippedCleanupItem {
                path: target.path.clone(),
                display_name: target.display_name.clone(),
                size_bytes: target.size_bytes,
                reason_code,
                user_message,
            });
            continue;
        }

        match fs::remove_dir_all(path) {
            Ok(()) => report.succeeded_paths.push(target.path.clone()),
            Err(err) => {
                let (reason_code, user_message) = map_io_error(&err);
                report.skipped_items.push(SkippedCleanupItem {
                    path: target.path.clone(),
                    display_name: target.display_name.clone(),
                    size_bytes: target.size_bytes,
                    reason_code,
                    user_message,
                });
            }
        }
    }

    let result_json =
        serde_json::to_string_pretty(&report).map_err(|e| format!("Failed to serialize report: {e}"))?;
    fs::write(&manifest.result_path, result_json)
        .map_err(|e| format!("Failed to write elevated report: {e}"))?;
    let _ = fs::remove_file(manifest_path);

    Ok(())
}

/// Strict 5-point re-validation run by the elevated worker before removing any folder.
pub fn validate_elevated_orphan_target(
    path: &Path,
    env: &ClassificationEnv,
    app_index: &AppIndex,
) -> Result<(), (SkipReasonCode, String)> {
    if !path.exists() {
        return Err((
            SkipReasonCode::NotFound,
            "Target folder no longer exists.".to_string(),
        ));
    }
    if is_reparse_point(path) {
        return Err((
            SkipReasonCode::PermissionDenied,
            "Target is an NTFS junction or symlink and was rejected by the elevated validator."
                .to_string(),
        ));
    }
    if match_system_lock(path, env).is_some() {
        return Err((
            SkipReasonCode::PermissionDenied,
            "Path belongs to a locked system directory and was rejected by the elevated validator."
                .to_string(),
        ));
    }
    if !is_direct_program_files_subfolder(path, env) {
        return Err((
            SkipReasonCode::PermissionDenied,
            "Elevated permanent delete is only allowed for direct leftover subfolders inside Program Files."
                .to_string(),
        ));
    }
    if app_index.find_owner_for_path(path).is_some() {
        return Err((
            SkipReasonCode::PermissionDenied,
            "Folder is still owned by an active installed Windows application.".to_string(),
        ));
    }
    if dir_contains_binary_extensions(path, &["exe", "sys", "com"], 5) {
        return Err((
            SkipReasonCode::PermissionDenied,
            "Folder still contains executable program files (.exe, .sys, or .com) and was rejected."
                .to_string(),
        ));
    }
    Ok(())
}

/// Writes a temporary manifest in `%LocalAppData%\LegaEuy\` and invokes `ShellExecuteExW`
/// with `lpVerb = "runas"` so Windows presents the standard UAC prompt on demand.
pub fn invoke_elevated_permanent_delete(
    targets: &[ElevatedTarget],
) -> Result<ElevatedDeleteReport, (SkipReasonCode, String)> {
    let store = LocalStore::from_system_default().map_err(|e| {
        (
            SkipReasonCode::PermissionDenied,
            format!("Failed to open LegaEuy local data directory: {e}"),
        )
    })?;

    let token = Uuid::new_v4().to_string();
    fs::create_dir_all(store.base_dir()).map_err(|e| map_io_error(&e))?;
    let manifest_path = store.base_dir().join(format!("pending_elevated_{token}.json"));
    let result_path = store.base_dir().join(format!("result_elevated_{token}.json"));

    let manifest = ElevatedDeleteManifest {
        session_token: token,
        targets: targets.to_vec(),
        result_path: result_path.to_string_lossy().into_owned(),
    };

    let json = serde_json::to_string_pretty(&manifest).map_err(|e| {
        (
            SkipReasonCode::PermissionDenied,
            format!("Failed to build elevated manifest: {e}"),
        )
    })?;
    fs::write(&manifest_path, json).map_err(|e| map_io_error(&e))?;

    let spawn_res = spawn_elevated_self(&manifest_path);
    let _ = fs::remove_file(&manifest_path);

    match spawn_res {
        Ok(()) => {
            let report_raw = fs::read_to_string(&result_path).map_err(|e| map_io_error(&e))?;
            let _ = fs::remove_file(&result_path);
            serde_json::from_str(&report_raw).map_err(|e| {
                (
                    SkipReasonCode::PermissionDenied,
                    format!("Failed to read elevated worker report: {e}"),
                )
            })
        }
        Err(err) => {
            let _ = fs::remove_file(&result_path);
            Err(err)
        }
    }
}

#[cfg(windows)]
fn spawn_elevated_self(manifest_path: &Path) -> Result<(), (SkipReasonCode, String)> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, GetLastError, ERROR_CANCELLED};
    use windows::Win32::System::Threading::{WaitForSingleObject, INFINITE};
    use windows::Win32::UI::Shell::{
        ShellExecuteExW, SEE_MASK_NOCLOSEPROCESS, SHELLEXECUTEINFOW,
    };
    use windows::Win32::UI::WindowsAndMessaging::SW_HIDE;

    let exe_path = std::env::current_exe().map_err(|e| map_io_error(&e))?;
    let verb_wide: Vec<u16> = "runas".encode_utf16().chain(std::iter::once(0)).collect();
    let exe_wide: Vec<u16> = exe_path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();
    let params = format!("{ELEVATED_DELETE_ARG} \"{}\"", manifest_path.display());
    let params_wide: Vec<u16> = params.encode_utf16().chain(std::iter::once(0)).collect();

    let mut info = SHELLEXECUTEINFOW {
        cbSize: std::mem::size_of::<SHELLEXECUTEINFOW>() as u32,
        fMask: SEE_MASK_NOCLOSEPROCESS,
        lpVerb: PCWSTR(verb_wide.as_ptr()),
        lpFile: PCWSTR(exe_wide.as_ptr()),
        lpParameters: PCWSTR(params_wide.as_ptr()),
        nShow: SW_HIDE.0,
        ..Default::default()
    };

    // SAFETY: All UTF-16 buffers (`verb_wide`, `exe_wide`, `params_wide`) remain alive across
    // `ShellExecuteExW`; `cbSize` matches `SHELLEXECUTEINFOW`, and `hProcess` is always closed.
    unsafe {
        if let Err(err) = ShellExecuteExW(&mut info) {
            let last = GetLastError();
            if last == ERROR_CANCELLED || (err.code().0 as u32) == 0x8007_04C7 {
                return Err((
                    SkipReasonCode::UacCancelled,
                    "Administrator permission (UAC) request was cancelled by the user.".to_string(),
                ));
            }
            return Err((
                SkipReasonCode::PermissionDenied,
                format!("Failed to start elevated UAC process: {err}"),
            ));
        }

        if !info.hProcess.is_invalid() {
            let _ = WaitForSingleObject(info.hProcess, INFINITE);
            let _ = CloseHandle(info.hProcess);
        }
    }

    Ok(())
}

#[cfg(not(windows))]
fn spawn_elevated_self(_manifest_path: &Path) -> Result<(), (SkipReasonCode, String)> {
    Err((
        SkipReasonCode::PermissionDenied,
        "UAC elevation is only available on Windows.".to_string(),
    ))
}
