use std::fs;
use std::path::Path;

use crate::models::SkipReasonCode;
use crate::scanner::walker::is_reparse_point;

/// Moves a file or directory to the Windows Recycle Bin using COM `IFileOperation` on a
/// dedicated STA thread, with `FOFX_SHOWELEVATIONPROMPT` for on-demand UAC when needed.
pub fn move_to_recycle_bin(path: &Path) -> Result<(), (SkipReasonCode, String)> {
    if !path.exists() {
        return Err((
            SkipReasonCode::NotFound,
            "Berkas atau folder sudah tidak ditemukan di lokasi asalnya.".to_string(),
        ));
    }

    #[cfg(windows)]
    {
        let owned_path = path.to_path_buf();
        let handle = std::thread::spawn(move || move_to_recycle_bin_sta(&owned_path));
        match handle.join() {
            Ok(result) => result,
            Err(_) => Err((
                SkipReasonCode::PermissionDenied,
                "Thread pembersihan COM Windows berhenti tak terduga.".to_string(),
            )),
        }
    }

    #[cfg(not(windows))]
    {
        let _ = path;
        Err((
            SkipReasonCode::PermissionDenied,
            "Mode Recycle Bin COM hanya tersedia di Windows.".to_string(),
        ))
    }
}

/// Permanently deletes a file or directory in standard user space after confirming it is
/// neither missing nor an NTFS reparse point / junction.
pub fn delete_permanently_standard(
    path: &Path,
    is_directory: bool,
) -> Result<(), (SkipReasonCode, String)> {
    let meta = match fs::symlink_metadata(path) {
        Ok(m) => m,
        Err(err) => return Err(map_io_error(&err)),
    };

    if is_reparse_point(path) || meta.file_type().is_symlink() {
        return Err((
            SkipReasonCode::PermissionDenied,
            "Target adalah junction atau symlink NTFS sehingga ditolak demi keamanan.".to_string(),
        ));
    }

    let op = if is_directory || meta.is_dir() {
        fs::remove_dir_all(path)
    } else {
        fs::remove_file(path)
    };

    op.map_err(|err| map_io_error(&err))
}

pub fn map_io_error(err: &std::io::Error) -> (SkipReasonCode, String) {
    match err.raw_os_error() {
        Some(32 | 33) => (
            SkipReasonCode::FileInUse,
            "Berkas sedang dipakai oleh proses atau aplikasi lain.".to_string(),
        ),
        Some(1223) => (
            SkipReasonCode::UacCancelled,
            "Permintaan izin Administrator (UAC) dibatalkan oleh pengguna.".to_string(),
        ),
        Some(2 | 3) => (
            SkipReasonCode::NotFound,
            "Berkas atau folder sudah tidak ditemukan di lokasi asalnya.".to_string(),
        ),
        Some(5) => (
            SkipReasonCode::PermissionDenied,
            "Akses ditolak oleh Windows saat mencoba menghapus berkas ini.".to_string(),
        ),
        _ => match err.kind() {
            std::io::ErrorKind::NotFound => (
                SkipReasonCode::NotFound,
                "Berkas atau folder sudah tidak ditemukan di lokasi asalnya.".to_string(),
            ),
            std::io::ErrorKind::PermissionDenied => (
                SkipReasonCode::PermissionDenied,
                "Akses ditolak oleh Windows saat mencoba menghapus berkas ini.".to_string(),
            ),
            _ => (
                SkipReasonCode::FileInUse,
                format!("Gagal menghapus berkas: {err}"),
            ),
        },
    }
}

#[cfg(windows)]
struct ComStaGuard;

#[cfg(windows)]
impl ComStaGuard {
    fn initialize() -> Result<Self, windows::core::Error> {
        use windows::Win32::System::Com::{CoInitializeEx, COINIT_APARTMENTTHREADED};

        // SAFETY: Called once on a freshly spawned worker thread dedicated to this COM STA
        // operation; paired with `CoUninitialize` in `Drop`.
        unsafe { CoInitializeEx(None, COINIT_APARTMENTTHREADED).ok()? };
        Ok(Self)
    }
}

#[cfg(windows)]
impl Drop for ComStaGuard {
    fn drop(&mut self) {
        use windows::Win32::System::Com::CoUninitialize;

        // SAFETY: Always matches a successful `CoInitializeEx` on the same thread.
        unsafe {
            CoUninitialize();
        }
    }
}

#[cfg(windows)]
fn move_to_recycle_bin_sta(path: &Path) -> Result<(), (SkipReasonCode, String)> {
    use std::os::windows::ffi::OsStrExt;
    use windows::core::PCWSTR;
    use windows::Win32::System::Com::{CoCreateInstance, CLSCTX_ALL};
    use windows::Win32::UI::Shell::{
        FileOperation, IFileOperation, IShellItem, SHCreateItemFromParsingName,
        FOFX_RECYCLEONDELETE, FOFX_SHOWELEVATIONPROMPT, FOF_ALLOWUNDO, FOF_NOCONFIRMATION,
        FOF_NOERRORUI, FOF_SILENT,
    };

    let _com = ComStaGuard::initialize().map_err(|e| map_hresult(e.code()))?;

    let wide: Vec<u16> = path
        .as_os_str()
        .encode_wide()
        .chain(std::iter::once(0))
        .collect();

    // SAFETY: COM STA is initialized on this thread; `FileOperation` is a standard Windows Shell
    // CLSID and `wide` is a valid null-terminated UTF-16 path alive throughout `SHCreateItemFromParsingName`.
    unsafe {
        let file_op: IFileOperation =
            CoCreateInstance(&FileOperation, None, CLSCTX_ALL).map_err(|e| map_hresult(e.code()))?;

        let flags = FOF_ALLOWUNDO
            | FOF_NOCONFIRMATION
            | FOF_SILENT
            | FOF_NOERRORUI
            | FOFX_SHOWELEVATIONPROMPT
            | FOFX_RECYCLEONDELETE;

        file_op
            .SetOperationFlags(flags)
            .map_err(|e| map_hresult(e.code()))?;

        let shell_item: IShellItem =
            SHCreateItemFromParsingName(PCWSTR(wide.as_ptr()), None)
                .map_err(|e| map_hresult(e.code()))?;

        file_op
            .DeleteItem(&shell_item, None)
            .map_err(|e| map_hresult(e.code()))?;

        if let Err(err) = file_op.PerformOperations() {
            return Err(map_hresult(err.code()));
        }

        if let Ok(aborted) = file_op.GetAnyOperationsAborted() {
            if aborted.as_bool() {
                return Err((
                    SkipReasonCode::UacCancelled,
                    "Operasi penghapusan dibatalkan (termasuk pembatalan dialog UAC).".to_string(),
                ));
            }
        }
    }

    Ok(())
}

#[cfg(windows)]
fn map_hresult(hr: windows::core::HRESULT) -> (SkipReasonCode, String) {
    let code = hr.0 as u32;
    match code {
        // ERROR_CANCELLED (0x800704C7) or COPYENGINE_E_USER_CANCELLED (0x80270000)
        0x8007_04C7 | 0x8027_0000 => (
            SkipReasonCode::UacCancelled,
            "Permintaan izin Administrator (UAC) atau operasi penghapusan dibatalkan.".to_string(),
        ),
        // ERROR_SHARING_VIOLATION / ERROR_LOCK_VIOLATION / COPYENGINE_E_SHARING_VIOLATION_SRC
        0x8007_0020 | 0x8007_0021 | 0x8027_0005 | 0x8027_0006 => (
            SkipReasonCode::FileInUse,
            "Berkas atau folder sedang digunakan oleh aplikasi lain.".to_string(),
        ),
        // E_ACCESSDENIED / COPYENGINE_E_ACCESS_DENIED_SRC
        0x8007_0005 | 0x8027_0004 => (
            SkipReasonCode::PermissionDenied,
            "Akses ditolak oleh Windows saat memindahkan item ke Recycle Bin.".to_string(),
        ),
        // ERROR_FILE_NOT_FOUND / ERROR_PATH_NOT_FOUND
        0x8007_0002 | 0x8007_0003 => (
            SkipReasonCode::NotFound,
            "Berkas atau folder sudah tidak ditemukan di lokasi asalnya.".to_string(),
        ),
        _ => (
            SkipReasonCode::PermissionDenied,
            format!("Operasi Recycle Bin Windows gagal (kode 0x{code:08X})."),
        ),
    }
}
