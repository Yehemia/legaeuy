<p align="center">
  <img src="src-tauri/icons/128x128@2x.png" alt="LegaEuy logo" width="96" height="96" />
</p>

<h1 align="center">LegaEuy</h1>

<p align="center">
  <strong>A safe, 100% offline Windows storage cleaner that explains every file before you delete it.</strong>
</p>

<p align="center">
  <a href="https://github.com/Yehemia/legaeuy/releases/latest"><strong>Download Latest Release (v1.1.0)</strong></a>
</p>

LegaEuy helps you free up disk space on Windows 10 and Windows 11 (x64) without guessing what is safe. Every finding is classified into **Safe to Delete**, **Check First**, or **Locked** with clear explanations, active app protection, and Recycle Bin cleanup by default.

> **Bahasa Indonesia:** Aplikasi pembersih penyimpanan Windows 10/11 (x64) yang bekerja 100% offline dan selalu menjelaskan alasan keamanan setiap file sebelum dihapus. Pilihan bahasa **English (default)** dan **Bahasa Indonesia** bisa diganti langsung di menu **Settings** tanpa perlu scan ulang.

---

## Download & Install

Grab the installer that fits your PC from the [GitHub Releases](https://github.com/Yehemia/legaeuy/releases/latest) page:

- **`LegaEuy_1.1.0_x64-setup.exe` (Recommended):** Lightweight NSIS installer (~2.3 MB) that installs per-user without requiring Administrator/UAC rights.
- **`LegaEuy_1.1.0_x64_en-US.msi`:** Standard Windows Installer package (~3.4 MB) for managed setups.

### System Requirements

- Windows 10 (1809+ with WebView2) or Windows 11 (x64)
- Microsoft Edge WebView2 Runtime (already built into Windows 11 and most Windows 10 PCs; the installer fetches it automatically if missing)

### Note on Windows SmartScreen

Because `v1.1.0` is an independent open-source release without a paid code-signing certificate, Windows SmartScreen may show **"Windows protected your PC"** the first time you run the installer.

1. Make sure you downloaded the file directly from `https://github.com/Yehemia/legaeuy/releases`.
2. Optionally verify the file checksum in PowerShell:
   ```powershell
   Get-FileHash .\LegaEuy_1.1.0_x64-setup.exe -Algorithm SHA256
   ```
3. Click **More info**, then **Run anyway** if the file matches the official release.

---

## Why LegaEuy Is Safe to Use

- **Explain before you delete:** Click any file, folder, or treemap tile to see what owns it, why it is marked safe or locked, and what happens if you remove it.
- **Protects your logins and sessions:** Browser and daily app cleaning strictly targets pure cache folders on an allowlist. Cookies, saved passwords, Local Storage, Sessions, and `%APPDATA%\Mozilla\Firefox` are never touched.
- **Locks Windows and active apps:** `C:\Windows`, boot/system paths, Microsoft Store packages (MSIX), and installed apps in `Program Files` and `%LocalAppData%\Programs` are locked in both the UI and the Rust backend.
- **Recycle Bin by default:** Standard cleanup moves items to the Windows Recycle Bin so you can restore them anytime. Permanent deletion and UAC elevation only run when explicitly requested.
- **Safe with OneDrive & NTFS junctions:** Skips reparse points/junctions and never opens or downloads cloud-only OneDrive placeholders.
- **100% offline & zero telemetry:** No accounts, no tracking, no background daemon, and no external network requests.

## Key Features

- **Quick Scan & Deep Drive / Folder Scan:** Start with a fast Quick Scan of Downloads, user folders, AppData caches, and installed apps, or inspect any full drive or custom folder.
- **Strict Junk & Cache Allowlist:** Cleans old `%TEMP%` files, Windows `CrashDumps`, GPU shader caches, browser caches (Chrome, Edge, Brave, Opera, Vivaldi, Firefox), daily app caches (Discord, Spotify, VS Code, Steam, Teams), narrow MSIX caches, and opt-in developer caches (`npm`, `pnpm`, `Yarn`, `pip`, `Cargo`, `Gradle`, `NuGet`, unchecked by default).
- **3-Stage `BLAKE3` Duplicate Finder:** Groups identical files by exact size, partial 8 KB fingerprint, and full 128 KB streaming `BLAKE3` hash. Always protects at least one original copy per group unless you explicitly unlock full deletion.
- **Folder Map & Visual Treemap:** Drill down folder by folder with a squarified treemap, smart dev-folder summaries (`node_modules`, `target`, `.venv`, `.git`), and instant size updates after cleanup.
- **Exclusion List & Compact History:** Exclude personal folders or files straight from the Safety Panel or Settings, and review compact per-category cleanup totals (up to 100 sessions, with **Clear All History**).
- **HDD-Aware Scanning:** Automatically uses 1 worker thread on mechanical HDDs to avoid seek thrashing while scaling adaptively on SSD/NVMe drives.
- **Bilingual UI & Two Themes:** Switch instantly between **English (default)** and **Bahasa Indonesia**, plus **Warm Daylight (default)** and **Warm Espresso Night** (WCAG AA contrast) in **Settings**.

---

## Ringkasan Cepat (Bahasa Indonesia)

- **Unduh:** Buka [GitHub Releases terbaru](https://github.com/Yehemia/legaeuy/releases/latest), pilih `.exe` (NSIS, paling ringan dan tanpa wajib izin Administrator) atau `.msi`.
- **Ganti Bahasa ke Indonesia:** Buka aplikasi, masuk ke menu **Settings**, lalu pilih **Bahasa Indonesia**. Seluruh menu, peta folder, dan penjelasan keamanan langsung berubah tanpa perlu scan ulang.
- **Privasi & Keamanan:** 100% offline, tidak mencuri data atau cookies browser, selalu mengunci folder Windows/aplikasi aktif, dan memindahkan file ke Recycle Bin secara default.
- **Peringatan SmartScreen:** Karena build `v1.1.0` belum memakai sertifikat *code signing* berbayar, klik **More info** lalu **Run anyway** hanya jika file diunduh dari halaman Releases resmi repositori ini.

---

## Build from Source

Prerequisites on Windows 10/11 (x64):

- **Node.js** 18+ and `npm`
- **Rust stable** (`x86_64-pc-windows-msvc`)
- **Visual Studio Build Tools** (*Desktop development with C++* / Windows SDK)
- **Microsoft Edge WebView2 Runtime**

```powershell
npm install

# Run desktop app in development mode
npm run tauri dev

# Run backend & frontend checks
cargo test --manifest-path src-tauri/Cargo.toml
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
npm run typecheck
npm test

# Build release executable and NSIS / MSI installers
npm run tauri build
```

Built installers are written to:

- `src-tauri/target/release/bundle/nsis/`
- `src-tauri/target/release/bundle/msi/`

## Tech Stack

- **Desktop shell & backend:** Tauri v2, Rust, Win32 APIs (`FindFirstFileExW`, COM `IFileOperation`), `blake3`, `sysinfo`
- **Frontend:** React 18, TypeScript 5, Vite 6, Vitest

## License

Released under the [MIT License](LICENSE). Copyright (c) 2026 Yehemia.
