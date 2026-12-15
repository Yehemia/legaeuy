# Peta Rencana Implementasi: Selaruang v1.0

Dokumen ini menjadi peta eksekusi bertahap untuk membangun **Selaruang** (Tauri v2: Rust + React/TypeScript + Vite) sesuai [PRD.md](PRD.md), [TDD.md](TDD.md), [SAFETY-RULES.md](SAFETY-RULES.md), [DESIGN.md](../DESIGN.md), dan [AGENTS.md](../AGENTS.md).

## Strategi Hemat Token & Minim Error

- **Eksekusi satu fase per tahap:** Selesaikan 1 fase -> jalankan tes otomatis -> buat catatan belajar di `learn/0X-*.md` -> buat commit terfokus -> review singkat sebelum lanjut ke fase berikutnya (atau gunakan `/compact` antar fase).
- **Kunci kontrak data di Fase 0:** `src-tauri/src/models.rs` dan `src/ipc/types.ts` dibuat sinkron 1:1 (`camelCase`) sejak awal.
- **Uji modul Rust secara terisolasi:** Gunakan `cargo test` dengan `tempfile::TempDir` untuk setiap modul inti sebelum menghubungkannya ke UI.
- **Jaga file tetap modular (< 250 baris per file):** Memudahkan pembacaan, pengeditan, dan penghematan token di fase berikutnya.
- **Patuhi seluruh aturan `AGENTS.md`:** 5 invarian keamanan data, larangan karakter *em dash* (`R-02`), format commit `<type>: <short plain-English summary>`, dan catatan belajar lokal di `learn/`.

## Status Kemajuan Fase

- [ ] **Fase 0:** Peta Rencana, Scaffold Tauri v2, Kontrak IPC, & Penyimpanan Atomik
- [ ] **Fase 1:** Penjelajah NTFS Aman (`scanner/walker.rs`)
- [ ] **Fase 2:** Indeks Aplikasi Aktif & Mesin Klasifikasi Keamanan (`classifier/`)
- [ ] **Fase 3:** Pemindai Sampah Allowlist, Pipa Duplikat 3 Tahap BLAKE3, & Orkestrator (`scanner/`)
- [ ] **Fase 4:** Eksekutor Pembersihan Aman, COM `IFileOperation`, UAC, & IPC Lengkap (`cleaner/` + `commands.rs`)
- [ ] **Fase 5:** Sistem Desain Visual, Shell 3 Kolom, Panel Keamanan, & Store (Frontend Fondasi)
- [ ] **Fase 6:** Layar Fitur Lengkap, Daftar Tervirtualisasi, & Modal Konfirmasi (Frontend Views)
- [ ] **Fase 7:** Ikon Aplikasi, Audit Kualitas (`antislop`), Pengujian End-to-End, & Pengemasan

---

## Ringkasan Deliverable & Target Commit per Fase

### Fase 0: Peta Rencana, Scaffold Tauri v2, Kontrak IPC, & Penyimpanan Atomik
- **Deliverable:**
  - `docs/IMPLEMENTATION-PLAN.md`
  - Konfigurasi Frontend (`package.json`, `tsconfig.json`, `vite.config.ts`, `vitest.config.ts`, `index.html`, `src/main.tsx`, `src/App.tsx`)
  - Konfigurasi Tauri v2 (`src-tauri/Cargo.toml`, `tauri.conf.json`, `capabilities/default.json`, `build.rs`, ikon awal `src-tauri/icons/`)
  - Kontrak data & IPC (`src-tauri/src/models.rs`, `src/ipc/types.ts`, `src/ipc/client.ts`)
  - Penyimpanan atomik (`src-tauri/src/storage/local_store.rs`) untuk `settings.json` dan `history.json` di `%LocalAppData%\Selaruang\`
  - Command awal (`get_drives_overview`, `get_settings`, `update_settings`, `get_cleanup_history`) + unit test `local_store` & `models`
  - Catatan belajar: `learn/01-kerangka-tauri-cargo-dan-models.md`
- **Verifikasi:** `cargo test`, `cargo clippy --all-targets -- -D warnings`, `npx tsc --noEmit`, `npm run test`, `npm run build`
- **Commit:**
  - `docs: add phased implementation plan for Selaruang v1.0`
  - `build: scaffold Tauri v2 React TypeScript project`
  - `feat: add shared IPC models and atomic local store`

### Fase 1: Penjelajah NTFS Aman (`scanner/walker.rs`)
- **Deliverable:** `src-tauri/src/scanner/walker.rs` (skip `FILE_ATTRIBUTE_REPARSE_POINT`, skip konten cloud-only `FILE_ATTRIBUTE_OFFLINE` / `RECALL_ON_OPEN` / `RECALL_ON_DATA_ACCESS`, `GetCompressedFileSizeW`, deteksi root OneDrive, `Arc<AtomicBool>` cancel token) + unit test junction & pembatalan + `learn/02-walker-ntfs-dan-win32-attributes.md`.
- **Commit:** `feat: add safe NTFS walker skipping junctions and cloud placeholders`

### Fase 2: Indeks Aplikasi Aktif & Mesin Klasifikasi Keamanan (`classifier/`)
- **Deliverable:** `app_registry.rs` (Win32 Uninstall Registry + MSIX `PackageManager`), `downloads_inspect.rs` (`GetFileVersionInfoW`, arsip terekstrak, deteksi portable), `classifier/mod.rs` (7 tingkat Strict Precedence `SR-*` + teks bahasa Indonesia standar) + unit test matriks penuh + `learn/03-indeks-registry-dan-klasifikasi-keamanan.md`.
- **Commit:** `feat: add Windows app indexer and deterministic safety classifier`

### Fase 3: Pemindai Sampah Allowlist, Pipa Duplikat 3 Tahap BLAKE3, & Orkestrator (`scanner/`)
- **Deliverable:** `scanner/junk.rs` (allowlist ketat `SR-JNK-*` tanpa menyentuh cookie/login), `scanner/duplicates.rs` (ukuran -> partial 8 KB BLAKE3 -> full 128 KB BLAKE3 + `keptItemId`), `scanner/mod.rs` (`Quick`, `DeepDrive`, `CustomFolder`, streaming event throttled 100 ms, cache `scanId` di `AppState`) + unit test false-positive & allowlist + `learn/04-pemindai-sampah-dan-pipeline-blake3.md`.
- **Commit:**
  - `feat: add allowlist junk scanner and 3-stage BLAKE3 duplicate pipeline`
  - `feat: add scan orchestrator with throttled progress and cancellation`

### Fase 4: Eksekutor Pembersihan Aman, COM `IFileOperation`, UAC, & IPC Lengkap (`cleaner/` + `commands.rs`)
- **Deliverable:** `cleaner/mod.rs` (4 gerbang validasi wajib backend + cek proses browser `sysinfo`), `cleaner/shell_delete.rs` (COM STA `IFileOperation` Recycle Bin + `FOFX_SHOWELEVATIONPROMPT`), `cleaner/elevated_worker.rs` (`ShellExecuteExW` `runas` + validasi ulang di `--elevated-permanent-delete`), integrasi seluruh 9 Tauri Commands di `commands.rs` + unit test 4 gerbang validasi + `learn/05-cleaner-validasi-dan-com-ifileoperation.md`.
- **Commit:**
  - `feat: add guarded cleanup executor with COM Recycle Bin and on-demand UAC`
  - `feat: wire all Tauri IPC commands and history logging`

### Fase 5: Sistem Desain Visual, Shell 3 Kolom, Panel Keamanan, & Store (Frontend Fondasi)
- **Deliverable:** `src/styles/tokens.css` & `global.css` (*Focused Dark Liquid Glass* & *Clean Airy Light*, WCAG AA, `tabular-nums`, batas blur `R-10`), `src/state/appStore.ts`, `AppShell.tsx`, `IconRail.tsx`, `TopSearchHeader.tsx`, `SafetyPanel.tsx` + Vitest untuk `appStore`.
- **Commit:**
  - `feat: add Liquid Glass and Light theme tokens with WCAG AA contrast`
  - `feat: build 3-column AppShell, SafetyPanel, and cross-tab selection store`

### Fase 6: Layar Fitur Lengkap, Daftar Tervirtualisasi, & Modal Konfirmasi (Frontend Views)
- **Deliverable:** `OverviewView`, `StorageDistributionCard`, `DriveRingCard`, `SafetyBadge`, `VirtualFileList` (`@tanstack/react-virtual`), `JunkView`, `DuplicatesView`, `DuplicateGroupCard`, `LargeAndAppsView`, `HistoryView`, `SettingsView`, `CleanupConfirmModal`, `CleanupReportModal`, `ScanTargetDialog` + Vitest 4 UI states & navigasi keyboard.
- **Commit:**
  - `feat: implement overview, virtualized findings views, and duplicate guard UI`
  - `feat: add history, settings, and cross-category cleanup confirmation modals`

### Fase 7: Ikon Aplikasi, Audit Kualitas (`antislop`), Pengujian End-to-End, & Pengemasan
- **Deliverable:** Ikon geometris final Selaruang (`src-tauri/icons/`), audit penuh `antislop`, uji manual Windows 10/11 (`FR-01` s/d `FR-18`), build `NSIS`/`.msi` (`npm run tauri build`), pembaruan `README.md`, dan `learn/06-build-release-dan-ringkasan-arsitektur.md`.
- **Commit:**
  - `chore: add Selaruang app icons and finalize Windows bundle config`
  - `docs: update README with dev, test, and build instructions`
