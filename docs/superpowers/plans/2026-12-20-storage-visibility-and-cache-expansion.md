# Implementation Plan: Perluasan Cache Aman, Inspeksi AppData, & Peta Folder (Treemap + Drill-Down)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Memperluas cakupan pembersihan cache aman untuk audiens mahasiswa (browser tambahan, aplikasi harian, Windows/MSIX, dan cache developer tidak tercentang otomatis), mengaktifkan inspeksi folder besar `AppData`, serta membangun tab **Peta Folder** (*Split Visual Treemap + Unified Ledger*) lengkap dengan kalkulasi ukuran folder developer akurat, propagasi kunci keamanan induk, dan validasi penghapusan 4 gerbang di backend Rust.

**Architecture:** Backend Rust memperluas `classifier/rules.rs` + `scanner/junk.rs`, menambahkan inspeksi aman `AppData` di `scanner/mod.rs`, membangun indeks pohon ringan `FolderTreeStore` (`scanner/folder_tree.rs`) dalam satu pass pemindaian yang disajikan secara *lazy* lewat command IPC `get_folder_children`, dan memperkuat `cleaner/mod.rs` (propagasi kunci induk, Gate 3 berbasis cakupan path untuk folder, serta deduplikasi path bersarang). Frontend React/TypeScript menambahkan kategori seleksi `folderMap`, 6 tab filter `JunkView`, modal konfirmasi override duplikat untuk folder, utilitas layout *squarified treemap* murni (`src/utils/treemap.ts`), serta layar `FolderMapView` yang tersinkronisasi penuh dengan `SafetyPanel`.

**Tech Stack:** Rust (Edition 2021, Tauri v2, `serde`, `sysinfo`, `walkdir`, `blake3`, `windows`), TypeScript 5+, React 18+, Vite 6, Vitest + Testing Library.

**Spec:** [2026-12-20-storage-visibility-and-cache-expansion-design.md](file:///C:/Users/rexzy/CleanerProject/docs/superpowers/specs/2026-12-20-storage-visibility-and-cache-expansion-design.md)

## Global Constraints

- Seluruh 5 invarian keamanan data di `AGENTS.md` pantang dilanggar (strict allowlist `SR-JNK-*`, tidak pernah sentuh cookies/login/sessions/Firefox Roaming, tidak pernah ikuti NTFS junction/cloud-only placeholder, kunci penuh sistem & aplikasi aktif, jaga minimal 1 salinan duplikat kecuali override eksplisit).
- Kepatuhan visual `DESIGN.md`: 0% `backdrop-filter: blur` (`R-10`), kontras WCAG AA `>= 4.5:1` teks dan `>= 3.0:1` komponen non-teks pada kedua tema (`darkLiquidGlass` dan `cleanAiryLight`), font lokal `Figtree` + `tabular-nums`, jendela responsif 4 tahap hingga `560 x 480 px`, navigasi keyboard penuh (`R-32`).
- Dilarang menggunakan karakter *em dash* pada seluruh teks UI, pesan error, dokumen, komentar, maupun pesan commit (`R-02`).
- Setiap perubahan modul Rust di `src-tauri/` wajib dibarengi catatan belajar Rust ramah pemula di folder lokal `learn/` (tidak di-commit ke Git).
- Commit per tugas logis dengan format `<type>: <short plain-English summary>` setelah pengujian tugas terkait lulus.

## User Review Required

> [!IMPORTANT]
> **Perubahan Kontrak Data & UI Utama:**
> 1. `FindingCategory` bertambah menjadi 4 varian (`"junk" | "duplicate" | "largeAndApps" | "folderMap"`) agar rincian item terpilih dari Peta Folder tampil terpisah di Panel Keamanan dan Modal Konfirmasi.
> 2. `is_msix_allowlisted_cache` di `classifier/rules.rs` diperketat ke `AC\INetCache` dan `TempState` (tidak lagi mengizinkan `LocalCache` menyeluruh), dengan pengecualian sempit khusus untuk `EBWebView\Default\Cache\Cache_Data` milik Microsoft Teams baru.
> 3. Menghapus folder dari Peta Folder yang berisi 100% anggota suatu grup duplikat (Keputusan 2B) akan ditahan oleh Gate 3 sampai pengguna mencentang konfirmasi eksplisit di `CleanupConfirmModal`; menghapus subfolder seperti `dist/` saja saat `src/` masih ada tetap lolos langsung tanpa hambatan.

## Review Focus

Lima kelas input dan mode kegagalan tersembunyi yang diuji secara eksplisit di tugas pemiliknya:

1. **Sinkronisasi pasca-hapus lintas tab & pohon:** Menghapus folder di Peta Folder yang di dalamnya memuat file besar atau anggota duplikat harus memperbarui `FolderTreeStore` (mengurangi ukuran leluhur) sekaligus memangkas ID terkait dari sesi aktif tanpa scan ulang (diuji di Task 3 & Task 4).
2. **Selisih negatif / nol pada ubin sintetis `DeepDrive C:\`:** Jika `totalScannedBytes >= drive.usedBytes` (misal karena hardlink atau perubahan disk cepat), kalkulasi ubin `"Area Sistem Windows & Terproteksi"` wajib memakai `saturating_sub` dan menyembunyikan ubin bila sisanya `0` byte (diuji di Task 3).
3. **Tabrakan awalan nama folder (`C:\Users\Dev` vs `C:\Users\Dev2`):** Pengecekan leluhur kunci (Gate 2), cakupan path duplikat (Gate 3), dan deduplikasi path bersarang wajib memakai perbandingan batas segmen path (`is_path_under_root`), bukan `starts_with` string mentah (diuji di Task 4).
4. **Ketimpangan ekstrem di Treemap (1 folder 99.9% + 11 file kecil):** Algoritma `computeSquarifiedTreemap` tidak boleh menghasilkan `NaN`/`Infinity`, koordinat di luar batas `[0..100]`, atau ubin tumpang tindih, dan ubin sangat kecil menyembunyikan teks berlebih secara bersih (diuji di Task 6).
5. **Balapan respon IPC saat klik drill-down cepat (*race condition*):** Navigasi folder cepat di `FolderMapView` wajib memakai penghitung urutan permintaan (*request sequence ID*) agar respon IPC lama yang datang terlambat tidak menimpa isi folder aktif (diuji di Task 7).

---

## Architecture Overview

```mermaid
flowchart LR
    subgraph Rust["Backend Mesin Inti (src-tauri)"]
        Rules["classifier/rules.rs\n(Allowlist Baru + MSIX/Teams)"]
        Junk["scanner/junk.rs\n(Browser, App, Win, Dev)"]
        Walker["scanner/walker.rs\n(Hitung Dev Artifact Size)"]
        Tree["scanner/folder_tree.rs [NEW]\n(Arena Tree + Lock Propagation)"]
        ScanMod["scanner/mod.rs\n(AppData + Tree + Quick/Deep)"]
        Clean["cleaner/mod.rs\n(Gate 1-4 + Path Gate 3 + Dedup)"]
        Cmds["commands.rs\n(get_folder_children)"]
    end

    subgraph Web["Frontend UI (src)"]
        IPC["ipc/types.ts + client.ts"]
        Store["state/appStore.ts\n(folderMap + Nested Dedup)"]
        JunkUI["JunkView.tsx\n(6 Filter RuleCode)"]
        Treemap["utils/treemap.ts [NEW]\nTreemapPanel.tsx [NEW]"]
        MapUI["FolderMapView.tsx [NEW]\n(Split Treemap + Ledger)"]
        Modal["CleanupConfirmModal.tsx\n(Folder Duplicate Override)"]
    end

    Rules --> Junk
    Rules --> ScanMod
    Walker --> ScanMod
    ScanMod --> Tree
    Tree --> Cmds
    Tree --> Clean
    Cmds --> IPC
    IPC --> Store
    Store --> JunkUI
    Store --> MapUI
    Treemap --> MapUI
    Store --> Modal
```

---

## Proposed Changes & Task Breakdown

### Task 0: Finalisasi & Commit Dokumen Desain dan Rencana Kerja

**Files:**
- Modify: `docs/superpowers/specs/2026-12-20-storage-visibility-and-cache-expansion-design.md` (ubah status menjadi `Disetujui`)
- Create: `docs/superpowers/plans/2026-12-20-storage-visibility-and-cache-expansion.md` (salinan rencana kerja ini di repositori)

- [ ] **Step 1:** Perbarui baris `Status:` pada spec desain menjadi `Disetujui` dan salin rencana ini ke `docs/superpowers/plans/2026-12-20-storage-visibility-and-cache-expansion.md`.
- [ ] **Step 2:** Commit dokumen desain dan rencana kerja.
  - Run: `git add docs/superpowers/specs/2026-12-20-storage-visibility-and-cache-expansion-design.md docs/superpowers/plans/2026-12-20-storage-visibility-and-cache-expansion.md; git commit -m "docs: add approved design and plan for folder map and cache expansion"`

---

### Task 1: Perluasan Aturan Allowlist Cache & Pengecualian MSIX/Teams (`classifier/`)

**Files:**
- Modify: `src-tauri/src/classifier/rules.rs`
- Modify: `src-tauri/src/classifier/mod.rs`
- Test: `src-tauri/src/classifier/classifier_tests.rs`

**Interfaces:**
- Consumes: `ClassificationEnv`, `classify_item`, `is_path_under_root`, `relative_segments_under`
- Produces:
  - `ClassificationEnv.user_profile: PathBuf`
  - `JunkAllowlistMatch { rule_code: &'static str, label: &'static str, associated_process: Option<&'static str>, default_checked: bool }`
  - `pub fn is_msix_allowlisted_cache(path: &Path, env: &ClassificationEnv) -> bool` (khusus `AC\INetCache`, `TempState`, dan jalur sempit `MSTeams_8wekyb3d8bbwe\LocalCache\Microsoft\MSTeams\EBWebView\Default\Cache\Cache_Data`)
  - `pub fn is_pure_junk_root_dir(path: &Path, env: &ClassificationEnv) -> bool`
  - `ClassificationResult.default_checked: bool`

- [ ] **Step 1: Tulis unit test gagal di `src-tauri/src/classifier/classifier_tests.rs`**
  - Uji seluruh rule baru menghasilkan `SafeToDelete` + kode aturan + `associated_process` + `default_checked` yang tepat:
    - `SR-JNK-OPERA` (Opera Stable & Opera GX Stable, `opera.exe`, `default_checked = true`)
    - `SR-JNK-VIVALDI` (`vivaldi.exe`, `default_checked = true`)
    - `SR-JNK-APP-DISCORD` (`Discord.exe`), `SR-JNK-APP-SPOTIFY` (`Spotify.exe`), `SR-JNK-APP-VSCODE` (`Code.exe`), `SR-JNK-APP-STEAM` (`steam.exe`), `SR-JNK-APP-TEAMS` (`ms-teams.exe` untuk MSIX Teams & `Teams.exe` untuk classic)
    - `SR-JNK-CRASHDUMP`, `SR-JNK-MSIX-CACHE` (`AC\INetCache` & `TempState`, `default_checked = true`)
    - `SR-JNK-DEV-NPM`, `SR-JNK-DEV-PNPM`, `SR-JNK-DEV-YARN`, `SR-JNK-DEV-PIP`, `SR-JNK-DEV-CARGO`, `SR-JNK-DEV-GRADLE`, `SR-JNK-DEV-NUGET` (`default_checked = false`, `associated_process = None`)
  - Uji negatif keamanan (pantang `SafeToDelete`):
    - `%APPDATA%\discord\Local Storage`, `%APPDATA%\Spotify\prefs`, `%APPDATA%\Code\User\settings.json`, `%LocalAppData%\Steam\userdata`, `%USERPROFILE%\.cargo\bin`, `%USERPROFILE%\.cargo\credentials.toml`, `%USERPROFILE%\.gradle\gradle.properties` -> semua jatuh ke `CheckFirst`.
    - `%LocalAppData%\Packages\SomeStoreApp\LocalCache\data.db` -> tetap `Locked` (`SR-APP-MSIX`), sedangkan `MSTeams_8wekyb3d8bbwe\LocalCache\Microsoft\MSTeams\EBWebView\Default\Cache\Cache_Data` -> `SafeToDelete` (`SR-JNK-APP-TEAMS`).
- [ ] **Step 2: Jalankan test untuk verifikasi gagal**
  - Run: `cargo test --manifest-path src-tauri/Cargo.toml classifier::tests`
  - Expected: FAIL karena field `user_profile` / aturan baru belum ada.
- [ ] **Step 3: Implementasikan perubahan pada `src-tauri/src/classifier/rules.rs` dan `src-tauri/src/classifier/mod.rs`**
  - Tambah `user_profile: PathBuf` pada `ClassificationEnv` (di `from_system()` baca `USERPROFILE`, fallback ke parent `downloads_dir`), dan perbarui helper pembuatan `ClassificationEnv` di seluruh test.
  - Perketat `is_msix_allowlisted_cache` ke `AC\INetCache`, `TempState`, dan jalur sempit `MSTeams_8wekyb3d8bbwe\LocalCache\Microsoft\MSTeams\EBWebView\Default\Cache\Cache_Data`.
  - Implementasikan seluruh aturan baru pada `match_junk_allowlist`, set `default_checked` per kelompok, dan tambahkan `is_pure_junk_root_dir`.
  - Di `classifier/mod.rs`, perbarui `ClassificationResult` dengan `default_checked: bool` dan tambahkan teks penjelasan bahasa Indonesia lugas untuk cache developer (menyebutkan paket akan diunduh ulang otomatis saat build berikutnya, tanpa *em dash*).
- [ ] **Step 4: Jalankan test classifier hingga seluruhnya lulus**
  - Run: `cargo test --manifest-path src-tauri/Cargo.toml classifier::tests`
  - Expected: PASS (0 gagal).
- [ ] **Step 5: Commit**
  - Run: `git add src-tauri/src/classifier/; git commit -m "feat: expand strict cache allowlists and tighten MSIX cache rules"`

---

### Task 2: Pemindai Junk Diperluas & Inspeksi Folder Besar `AppData` (`scanner/junk.rs`, `scanner/mod.rs`)

**Files:**
- Modify: `src-tauri/src/scanner/junk.rs`
- Modify: `src-tauri/src/scanner/mod.rs`
- Test: `src-tauri/src/scanner/scanner_tests.rs`

**Interfaces:**
- Consumes: `ClassificationEnv.user_profile`, `ClassificationResult.default_checked`, `is_pure_junk_root_dir` (Task 1)
- Produces:
  - `scan_junk(...) -> Vec<ScanItem>` mencakup browser tambahan, aplikasi harian, CrashDumps, MSIX `AC\INetCache` & `TempState`, serta cache developer dikemas per anak langsung dengan `default_checked = false`
  - `inspect_appdata_dirs(...)` berjalan di `Quick` dan `DeepDrive` (drive OS), turun 1 level pada `%LocalAppData%\Programs` & `%LocalAppData%\Microsoft` (melewati `Windows`)
  - `quick_scan_user_roots` menyertakan `Music`

- [ ] **Step 1: Tulis unit test gagal di `src-tauri/src/scanner/scanner_tests.rs`**
  - `scan_junk_discovers_daily_apps_msix_and_unchecked_dev_caches`: buat struktur tiruan Discord cache, Opera GX cache, CrashDumps, MSIX `AC\INetCache`, dan `.gradle\caches\modules-2` + `npm-cache\_cacache`; verifikasi item harian `default_checked == true`, dev caches dikemas per anak langsung dengan `default_checked == false` dan `associated_process == None`.
  - `quick_and_deep_os_scan_inspect_appdata_and_lock_per_user_programs`: buat `%LocalAppData%\Programs\VSCode\Code.exe` (terdaftar/ber-`.exe`), `%LocalAppData%\Microsoft\Windows\big.dat`, `%LocalAppData%\Android\big.img`, `%LocalAppData%\npm-cache\pkg.tgz`; verifikasi `VSCode` berstatus `Locked`, `Microsoft\Windows` tidak muncul sebagai `CheckFirst`, `Android` muncul sebagai `CheckFirst` (`SR-APP-APPDATA`), dan `npm-cache` tidak terduplikasi di `large_and_app_items`.
  - `quick_scan_includes_music_folder`: verifikasi file besar di `Music` ikut ditemukan.
- [ ] **Step 2: Jalankan test untuk verifikasi gagal**
  - Run: `cargo test --manifest-path src-tauri/Cargo.toml scanner::tests`
  - Expected: FAIL pada 3 test baru.
- [ ] **Step 3: Implementasikan perluasan di `src-tauri/src/scanner/junk.rs` dan `src-tauri/src/scanner/mod.rs`**
  - Di `junk.rs`: perluas `discover_browser_cache_dirs` (Opera Stable, Opera GX Stable, Vivaldi); tambah `discover_daily_app_cache_dirs` (Discord, Spotify, VS Code, Steam, Teams classic & MSIX); tambah pemindaian `CrashDumps` dan MSIX `Packages\*\AC\INetCache` + `TempState`; tambah pemindaian per anak langsung untuk 7 akar cache developer; gunakan `classified.default_checked` saat membangun `ScanItem`.
  - Di `scanner/mod.rs`: tambahkan `inspect_appdata_dirs` (turun 1 level untuk `Programs` dan `Microsoft` selain `Windows`; lewati `Packages`, `Temp`, `LegaEuy`, dan `is_pure_junk_root_dir`); panggil di `ScanMode::Quick` dan di `ScanMode::DeepDrive` ketika target mencakup `env.local_app_data` / `env.roaming_app_data`; tambahkan `"Music"` pada `quick_scan_user_roots`.
- [ ] **Step 4: Jalankan test scanner hingga seluruhnya lulus**
  - Run: `cargo test --manifest-path src-tauri/Cargo.toml scanner::tests`
  - Expected: PASS.
- [ ] **Step 5: Commit**
  - Run: `git add src-tauri/src/scanner/junk.rs src-tauri/src/scanner/mod.rs src-tauri/src/scanner/scanner_tests.rs; git commit -m "feat: scan daily app caches, dev caches, and large AppData folders"`

---

### Task 3: Mesin Pohon Folder (`FolderTreeStore`), Kalkulasi Akurat Folder Dev, & IPC `get_folder_children`

**Files:**
- Create: `src-tauri/src/scanner/folder_tree.rs`
- Modify: `src-tauri/src/models.rs`
- Modify: `src-tauri/src/scanner/walker.rs`
- Modify: `src-tauri/src/scanner/mod.rs`
- Modify: `src-tauri/src/commands.rs`
- Modify: `src-tauri/src/lib.rs`
- Test: `src-tauri/src/scanner/folder_tree.rs` (modul `#[cfg(test)]`), `src-tauri/src/scanner/walker_tests.rs`, `src-tauri/src/scanner/scanner_tests.rs`

**Interfaces:**
- Consumes: `classify_item`, `match_system_lock`, `AppIndex`, `walk_safe_parallel`, `directory_physical_size`
- Produces:
  - `models.rs`: `FindingCategory::FolderMap`, `FolderTreeRootSummary`, `FolderNodeSummary`, `FolderBreadcrumb`, `FolderMapEntry`, `GetFolderChildrenRequest`, `FolderChildrenPayload`, `ScanResultPayload.folder_map_root: Option<FolderTreeRootSummary>`
  - `walker.rs`: `WalkOptions.dev_artifact_dir_names: Vec<String>`, `WalkEntry.is_dev_artifact: bool`, `WalkEntry.dev_artifact_item_count: u64` (mengeluarkan 1 ringkasan direktori dev tanpa meneruskan file kecil di dalamnya ke kandidat duplikat)
  - `folder_tree.rs`: `FolderTreeStore` dengan metode:
    - `build_for_quick(...)`, `build_for_target(..., drive_used_bytes: Option<u64>)`
    - `get_children(node_id: &str, offset: usize, limit: usize, env: &ClassificationEnv, app_index: &AppIndex, active_procs: &[PathBuf]) -> Result<FolderChildrenPayload, String>`
    - `resolve_item_by_id(item_id: &str, env: &ClassificationEnv, app_index: &AppIndex, active_procs: &[PathBuf]) -> Option<ResolvedTreeItem>` (dipakai Task 4)
    - `prune_deleted_paths(deleted_paths: &[PathBuf])` (dipakai Task 4)
  - `commands.rs` & `lib.rs`: `#[tauri::command] pub fn get_folder_children(request: GetFolderChildrenRequest, state: State<'_, AppState>) -> Result<FolderChildrenPayload, String>`

- [ ] **Step 1: Tulis unit test gagal untuk `walker.rs` & `folder_tree.rs`**
  - Di `walker_tests.rs`: `walker_summarizes_dev_artifact_dir_without_emitting_inner_files` (folder proyek berisi `node_modules` dengan 50 file -> walker menghasilkan 1 entry `is_dev_artifact = true` dengan total ukuran akurat + `item_count == 50`, bukan 50 file terpisah).
  - Di `folder_tree.rs`:
    - `propagates_locked_descendant_to_ancestors`: jika `root\a\b` terkunci (`SR-APP-WIN32` atau `SR-SYS-*`), maka `root\a` ikut `contains_locked_descendant == true` dan `safety_level == Locked` (`SR-TREE-CONTAINS-LOCKED`).
    - `synthetic_windows_tile_uses_saturating_sub_and_hides_when_zero` *(Review Focus #2)*: saat `drive_used_bytes = 1000` dan `scanned = 400`, muncul ubin sintetis `"Area Sistem Windows & Terproteksi"` sebesar `600` byte (`is_synthetic_summary = true`, `Locked`); saat `scanned >= drive_used_bytes`, ubin sintetis tidak dibuat (tidak pernah underflow atau 0 byte).
    - `prune_deleted_paths_deducts_ancestor_sizes_and_counts` *(Review Focus #1)*: setelah menghapus subfolder `a\child` (500 byte), ukuran `a` dan `root` langsung berkurang 500 byte dan `child` hilang dari `get_children`.
  - Di `scanner_tests.rs`: `dev_folder_size_counted_in_tree_but_skipped_from_duplicates` (2 file identik di dalam `node_modules` tidak menghasilkan `DuplicateGroup`, tetapi ukuran `node_modules` muncul akurat di `FolderTreeStore`).
- [ ] **Step 2: Jalankan test untuk verifikasi gagal**
  - Run: `cargo test --manifest-path src-tauri/Cargo.toml folder_tree`
  - Expected: FAIL (modul belum ada).
- [ ] **Step 3: Implementasikan model IPC, peningkatan `walker.rs`, `FolderTreeStore`, integrasi `scanner/mod.rs`, dan command `get_folder_children`**
  - Perbarui `models.rs` dengan seluruh struct bertipe `#[serde(rename_all = "camelCase")]`.
  - Di `walker.rs`: tambahkan `dev_artifact_dir_names` pada `WalkOptions` (`node_modules`, `.venv`, `target`, `.git`, `.cargo`, `.rustup`, `.gradle`, `.nuget`, `__pycache__`); saat menemui direktori tersebut, hitung ukuran & jumlah file lewat `directory_physical_size` lalu emit 1 `WalkEntry` direktori dengan `is_dev_artifact = true`.
  - Implementasikan `FolderTreeStore` di `scanner/folder_tree.rs` memakai arena `Vec<FolderNode>` + indeks `HashMap` berdasarkan `node_id` (UUID stabil per sesi) dan jalur ter-normalisasi; propagasi ukuran + `item_count` + `contains_locked_descendant` secara bottom-up; untuk `Quick` bangun pohon penuh folder pengguna + `AppData` (kecuali `Microsoft\Windows` & `Packages` sebagai node terkunci) + `Program Files`; untuk `DeepDrive` drive OS bangun ubin sintetis `"Area Sistem Windows & Terproteksi"` dari `drive_used_bytes.saturating_sub(scanned_bytes)`.
  - Simpan `folder_tree: Option<FolderTreeStore>` + `active_process_paths: Vec<PathBuf>` pada `CachedScanSession` dan daftarkan `commands::get_folder_children` di `lib.rs`.
- [ ] **Step 4: Jalankan test Rust terkait**
  - Run: `cargo test --manifest-path src-tauri/Cargo.toml`
  - Expected: PASS seluruh test Rust yang ada dan yang baru.
- [ ] **Step 5: Commit**
  - Run: `git add src-tauri/src/models.rs src-tauri/src/scanner/ src-tauri/src/commands.rs src-tauri/src/lib.rs; git commit -m "feat: build folder tree store with dev sizing and lazy children IPC"`

---

### Task 4: Perkuat 4 Gerbang `cleaner/mod.rs` untuk Penghapusan Folder, Gate 3 Ketat (2B), & Deduplikasi Bersarang

**Files:**
- Modify: `src-tauri/src/cleaner/mod.rs`
- Modify: `src-tauri/src/scanner/mod.rs` (`CachedScanSession::remove_deleted_items`)
- Modify: `src-tauri/src/commands.rs` (passing `app_index` / `active_process_paths` ke `execute_guarded_cleanup`)
- Test: `src-tauri/src/cleaner/cleaner_tests.rs`

**Interfaces:**
- Consumes: `CachedScanSession.folder_tree`, `FolderTreeStore::resolve_item_by_id`, `FolderTreeStore::prune_deleted_paths`, `is_path_under_root` (Task 3)
- Produces:
  - `execute_guarded_cleanup` menerima `app_index: &AppIndex` untuk verifikasi leluhur aplikasi aktif pada Gate 2
  - `CleanupExecutionOutcome.deleted_paths: Vec<PathBuf>` agar `remove_deleted_items` memangkas `items_by_id`, `duplicate_groups`, `large_and_app_items`, dan `folder_tree` sekaligus

- [ ] **Step 1: Tulis unit test gagal di `src-tauri/src/cleaner/cleaner_tests.rs`**
  - `gate2_rejects_folder_containing_locked_descendant_or_system_ancestor`: menolak folder dengan `contains_locked_descendant == true`, menolak ubin sintetis `is_synthetic_summary == true`, dan menolak folder leluhur dari `Program Files` / aplikasi aktif `AppIndex`.
  - `gate2_does_not_confuse_sibling_prefix_paths` *(Review Focus #3)*: folder `C:\Users\Dev2\Old` tidak salah dianggap leluhur/turunan dari `C:\Users\Dev\ActiveApp`.
  - `gate3_allows_deleting_build_dist_folder_when_src_copy_remains` *(Keputusan 2B)*: grup duplikat `{proj\src\logo.png, proj\dist\logo.png}`; memilih hapus folder `proj\dist` saja -> LULUS tanpa error.
  - `gate3_blocks_parent_folder_deleting_all_duplicate_copies_without_override` *(Keputusan 2B)*: memilih hapus folder induk `proj` (yang memuat `src\logo.png` dan `dist\logo.png` sekaligus) tanpa `allow_delete_all_duplicate_group_ids` -> DITOLAK; dengan `group_id` di `allow_delete_all_duplicate_group_ids` -> LULUS.
  - `gate3_blocks_cross_tab_folder_plus_duplicate_wiping_100_percent` *(Keputusan 2B)*: folder `dirA` (memuat asli) dipilih di Peta Folder + `dirB\copy.pdf` dipilih di *File Duplikat* -> DITOLAK tanpa override.
  - `deduplicates_nested_parent_and_child_selections`: memilih folder `D:\Kuliah\Lama` (10 MB) sekaligus `D:\Kuliah\Lama\video.mp4` (8 MB) hanya mengeksekusi 1 kali penghapusan pada induk dan melaporkan `reclaimed_bytes == 10 MB` (tanpa double-counting dan tanpa error `NotFound`).
  - `post_cleanup_prunes_tree_and_descendant_items_across_tabs` *(Review Focus #1)*: setelah hapus folder induk, `CachedScanSession::remove_deleted_items` menghapus node dari `folder_tree` serta menghapus `large_and_app_items` / anggota duplikat yang berada di bawah path folder tersebut.
- [ ] **Step 2: Jalankan test cleaner untuk verifikasi gagal**
  - Run: `cargo test --manifest-path src-tauri/Cargo.toml cleaner::tests`
  - Expected: FAIL pada test baru.
- [ ] **Step 3: Implementasikan pembaruan Gate 1-3, deduplikasi bersarang, dan pruning pasca-hapus**
  - Gate 1: resolusi ID dari `session.items_by_id` lalu fallback ke `session.folder_tree.resolve_item_by_id(...)`.
  - Gate 2: tolak `Locked`, `match_system_lock`, `contains_locked_descendant`, `is_synthetic_summary`, dan direktori yang merupakan leluhur (`is_path_under_root(protected, candidate)`) dari direktori sistem/MSIX atau `InstallLocation` aplikasi aktif pada `app_index`.
  - Gate 3: hitung anggota terdampak tiap grup duplikat menggunakan himpunan ID terpilih **dan** pengecekan `is_path_under_root(member_path, selected_dir_path)` untuk setiap direktori terpilih; tolak jika seluruh anggota grup terdampak kecuali `group_id` terdaftar di `allow_delete_all_duplicate_group_ids`.
  - Deduplikasi bersarang: urutkan target dari path terpendek (kedalaman segmen tersedikit) dan buang target anak yang `is_path_under_root(child, kept_parent_dir)`.
  - Perbarui `CachedScanSession::remove_deleted_items` agar juga menerima `deleted_paths: &[PathBuf]`, memangkas `folder_tree`, dan membuang item tab lain yang path-nya berada di dalam direktori terhapus.
- [ ] **Step 4: Jalankan seluruh test Rust**
  - Run: `cargo test --manifest-path src-tauri/Cargo.toml`
  - Expected: PASS seluruh test Rust.
- [ ] **Step 5: Commit**
  - Run: `git add src-tauri/src/cleaner/ src-tauri/src/scanner/mod.rs src-tauri/src/commands.rs; git commit -m "feat: enforce folder lock propagation, path-based duplicate guard, and nested dedup"`

---

### Task 5: Kontrak IPC Frontend, State `appStore`, 6 Filter `JunkView`, & Modal Override Duplikat Folder

**Files:**
- Modify: `src/ipc/types.ts`
- Modify: `src/ipc/client.ts`
- Modify: `src/state/appStore.ts`
- Modify: `src/components/views/JunkView.tsx`
- Modify: `src/components/modals/CleanupConfirmModal.tsx`
- Modify: `src/components/layout/SafetyPanel.tsx`
- Test: `src/state/appStore.test.ts`, `src/ipc/types.test.tsx`

**Interfaces:**
- Consumes: `get_folder_children` IPC & payload dari Task 3, aturan `allowDeleteAllDuplicateGroupIds` dari Task 4
- Produces:
  - `NavTab` mencakup `"folderMap"`
  - `FindingCategory` mencakup `"folderMap"`
  - `useAppStore()` mengekspos:
    - `registerFolderMapItems(items: ScanItem[])` (menyimpan cache item yang sedang/pernah dibuka di Peta Folder agar `focusedItem` & `selectedIds` tersinkron penuh)
    - `selectionSummary.byCategory.folderMap`, `selectionSummary.nestedCoveredItemIds: ReadonlySet<string>`, `selectionSummary.threatenedDuplicateGroups: Array<{ groupId: string; sampleName: string; memberCount: number }>` (grup yang akan terhapus 100% akibat seleksi folder/lintas tab namun belum di-override)
    - `confirmAllowDeleteAllGroups(groupIds: string[])` / toggle di `CleanupConfirmModal`
    - `folderMapRevision: number` (bertambah setelah cleanup berhasil agar `FolderMapView` memuat ulang anak folder aktif)

- [ ] **Step 1: Tulis unit test gagal di `src/state/appStore.test.ts` dan `src/ipc/types.test.tsx`**
  - Uji `selectAllSafeJunk()` hanya mencentang item dengan `defaultChecked === true` (tidak otomatis mencentang `SR-JNK-DEV-*`).
  - Uji `SelectionSummary` menghitung `byCategory.folderMap`, mendeteksi nested selection (folder induk + anak terpilih tidak menghitung ganda `totalBytes` dan menandai anak di `nestedCoveredItemIds`), serta mendeteksi `threatenedDuplicateGroups` ketika folder induk mengandung 100% anggota grup duplikat (Keputusan 2B) tetapi kosong ketika hanya subfolder `dist/` yang dipilih.
  - Uji `folderMapRevision` naik setelah `CLEANUP_COMPLETED` sehingga `FolderMapView` tahu harus refresh.
- [ ] **Step 2: Jalankan Vitest untuk verifikasi gagal**
  - Run: `npm test -- src/state/appStore.test.ts src/ipc/types.test.tsx`
  - Expected: FAIL pada test baru.
- [ ] **Step 3: Implementasikan perubahan pada `ipc/types.ts`, `ipc/client.ts`, `appStore.ts`, `JunkView.tsx`, `CleanupConfirmModal.tsx`, dan `SafetyPanel.tsx`**
  - Tambah tipe Peta Folder dan fungsi `getFolderChildren` di `ipc/`.
  - Perbarui `appStore.ts` untuk `folderMapItemsById`, deduplikasi nested path memakai normalisasi batas path Windows (`\`), deteksi `threatenedDuplicateGroups`, serta perbaikan `SELECT_ALL_SAFE_JUNK` agar menghormati `item.defaultChecked`.
  - Perbarui `JunkView.tsx` ke 6 tab filter berbasis awalan `ruleCode` (`Semua`, `Cache Browser`, `Cache Aplikasi`, `Cache Developer`, `File Sementara & Sistem`, `Cache GPU`) dan catatan singkat saat tab `Cache Developer` aktif.
  - Perbarui `SafetyPanel.tsx` (tampilkan chip `Peta Folder` di footer seleksi) dan `CleanupConfirmModal.tsx` (tampilkan baris rincian `Peta Folder`, plus kotak centang persetujuan eksplisit bila `threatenedDuplicateGroups.length > 0` yang menyalakan tombol konfirmasi hanya setelah dicentang dan mengirim ID grup ke `allowDeleteAllDuplicateGroupIds`).
- [ ] **Step 4: Jalankan typecheck dan test frontend terkait**
  - Run: `npm run typecheck; npm test -- src/state/appStore.test.ts src/ipc/types.test.tsx`
  - Expected: PASS.
- [ ] **Step 5: Commit**
  - Run: `git add src/ipc/ src/state/ src/components/views/JunkView.tsx src/components/modals/CleanupConfirmModal.tsx src/components/layout/SafetyPanel.tsx; git commit -m "feat: add folder map state, 6 junk filters, and folder duplicate confirmation"`

---

### Task 6: Utilitas Layout *Squarified Treemap* & Komponen `TreemapPanel`

**Files:**
- Create: `src/utils/treemap.ts`
- Create: `src/utils/treemap.test.ts`
- Create: `src/components/views/TreemapPanel.tsx`

**Interfaces:**
- Consumes: `FolderMapEntry`, `SafetyLevel` (Task 5)
- Produces:
  - `computeSquarifiedTreemap(entries: FolderMapEntry[], maxPrimaryTiles?: number): TreemapTileRect[]` (koordinat persentase `x, y, width, height` dalam `[0, 100]`, maksimal 12 ubin utama + 1 ubin gabungan `isOthersBucket = true` untuk sisa item kecil)
  - `<TreemapPanel entries focusedItemId isCollapsed onToggleCollapse onFocusEntry onDrillDown onFocusOthers />`

- [ ] **Step 1: Tulis unit test gagal di `src/utils/treemap.test.ts`**
  - `returns_empty_for_no_positive_entries`
  - `caps_visible_tiles_to_12_plus_others_bucket`: 20 entri menghasilkan 12 ubin utama terurut besar ke kecil + 1 ubin `"Lainnya (8 item)"` dengan total luas persentase ~100%.
  - `handles_extreme_skew_without_nan_or_out_of_bounds` *(Review Focus #4)*: 1 entri `10_000_000_000` byte + 11 entri `1_024` byte -> semua `x, y, width, height` finite, `width > 0`, `height > 0`, `x + width <= 100.01`, `y + height <= 100.01`, tidak ada ubin tumpang tindih.
- [ ] **Step 2: Jalankan test treemap untuk verifikasi gagal**
  - Run: `npm test -- src/utils/treemap.test.ts`
  - Expected: FAIL karena `src/utils/treemap.ts` belum ada.
- [ ] **Step 3: Implementasikan `src/utils/treemap.ts` dan `src/components/views/TreemapPanel.tsx`**
  - Algoritma Bruls-Huizing-van Wijk *squarified treemap* murni (tanpa dependensi eksternal) dalam koordinat persentase `0..100` sehingga responsif terhadap segala lebar kontainer.
  - `TreemapPanel.tsx`: setiap ubin berupa `<button type="button">` dengan `aria-label` lengkap (nama, ukuran, persen, status keamanan), palet spektrum matte teruji WCAG AA untuk kedua tema (memakai CSS custom properties), menyembunyikan teks sekunder otomatis jika `width < 14 || height < 28` agar tidak terpotong tumpang tindih, mendukung klik tunggal (fokus ke Panel Keamanan), klik ganda / `Enter` (drill down bila `hasChildren`), dan klik ubin `"Lainnya"` (gulir ke ledger item ke-13).
- [ ] **Step 4: Jalankan test treemap & typecheck**
  - Run: `npm run typecheck; npm test -- src/utils/treemap.test.ts`
  - Expected: PASS.
- [ ] **Step 5: Commit**
  - Run: `git add src/utils/treemap.ts src/utils/treemap.test.ts src/components/views/TreemapPanel.tsx; git commit -m "feat: add squarified treemap layout utility and accessible TreemapPanel"`

---

### Task 7: Layar `FolderMapView`, Integrasi `IconRail` / `App`, Styling WCAG AA, & Test UI

**Files:**
- Create: `src/components/views/FolderMapView.tsx`
- Modify: `src/components/icons/LegaEuyIcons.tsx` (tambah `FolderMapIcon`)
- Modify: `src/components/layout/IconRail.tsx` (tambah tab ke-5 `Peta Folder`)
- Modify: `src/App.tsx` (hubungkan `case "folderMap"`)
- Modify: `src/styles/tokens.css` & `src/styles/views.css` (token warna treemap Dark/Light teruji WCAG AA + layout Split Treemap & Ledger responsif 4 tahap)
- Test: `src/components/views/ViewsAndModals.test.tsx`, `src/components/layout/AppShell.test.tsx`

**Interfaces:**
- Consumes: `useAppStore`, `legaeuyIpc.getFolderChildren`, `TreemapPanel`, `SafetyBadge`, `ScanActivityPanel` (Task 5 & 6)
- Produces: Halaman lengkap **Peta Folder** terintegrasi di aplikasi dengan navigasi breadcrumb, split treemap + ledger, keyboard shortcuts, dan responsivitas 4 tahap.

- [ ] **Step 1: Tulis test UI gagal di `src/components/views/ViewsAndModals.test.tsx` dan `src/components/layout/AppShell.test.tsx`**
  - `renders_folder_map_tab_and_drills_down_with_breadcrumbs`: klik tab `Peta Folder`, tampil treemap + ledger root, klik masuk subfolder -> `getFolderChildren` dipanggil, breadcrumb bertambah, klik breadcrumb / tekan `Backspace` kembali ke induk.
  - `syncs_treemap_and_ledger_focus_with_safety_panel_and_disables_locked_parent`: klik baris / ubin mengupdate `SafetyPanel`; folder `containsLockedDescendant` memiliki checkbox `disabled`.
  - `ignores_stale_ipc_response_on_rapid_drill_down` *(Review Focus #5)*: kirim dua navigasi folder berurutan di mana respon pertama selesai setelah respon kedua -> UI tetap menampilkan folder kedua, bukan tertimpa folder pertama.
  - `shows_duplicate_override_checkbox_in_confirm_modal_for_folder_selection`: saat folder yang mencakup 100% grup duplikat dipilih, tombol konfirmasi di `CleanupConfirmModal` nonaktif sampai checkbox persetujuan dicentang.
- [ ] **Step 2: Jalankan test UI untuk verifikasi gagal**
  - Run: `npm test -- src/components/views/ViewsAndModals.test.tsx src/components/layout/AppShell.test.tsx`
  - Expected: FAIL pada test baru.
- [ ] **Step 3: Implementasikan `FolderMapIcon`, `IconRail`, `App.tsx`, `FolderMapView.tsx`, dan CSS Dark/Light WCAG AA**
  - `FolderMapView.tsx`:
    - Empty state (belum scan -> tombol `Jalankan Scan Cepat` & `Pilih Drive / Folder`), Scanning state (`ScanActivityPanel`), Error state (`Muat Ulang`).
    - Toolbar atas: Breadcrumb interaktif di dalam `--bg-well`, tombol **Naik 1 Level** (plus shortcut `Backspace` saat fokus bukan di input), info total ukuran folder aktif, tombol **Sembunyikan/Tampilkan Peta**, dan tombol **Pindai Drive Penuh** (`onOpenTargetPicker`).
    - Auto-collapse treemap pada lebar jendela `< 720px` (via `matchMedia("(max-width: 719px)")`) dengan tombol buka manual.
    - Guard *request sequence ID* (`useRef`) untuk mencegah respon IPC stale menimpa folder aktif.
    - Reload otomatis level aktif saat `folderMapRevision` berubah pasca-cleanup (fallback ke induk bila folder aktif sendiri baru saja dihapus).
    - Unified Ledger di bawah: checkbox (nonaktif jika `Locked`, indikator `"Termasuk di folder terpilih"` jika tercakup induk tercentang), ikon folder/file, nama + badge kecil `Folder Proyek/Dev` bila `isDevArtifact` + jumlah item, bilah proporsi horizontal `%`, `SafetyBadge`, ukuran `tabular-nums`, tombol panah masuk (`>`) bila `hasChildren`, filter pencarian (`Ctrl+F`), sort (`Terbesar`/`Nama A-Z`), dan tombol paginasi `"Muat lebih banyak"` bila `children.length < totalChildrenCount`.
  - `tokens.css` & `views.css`: tambah token warna ubin treemap khusus `darkLiquidGlass` dan `cleanAiryLight` yang semua pasangan latar/teksnya `>= 4.5:1` WCAG AA, 0% blur, tanpa em dash.
- [ ] **Step 4: Jalankan seluruh test frontend dan build**
  - Run: `npm run typecheck; npm test; npm run build`
  - Expected: PASS seluruh test dan Vite build bersih tanpa error.
- [ ] **Step 5: Commit**
  - Run: `git add src/; git commit -m "feat: add FolderMapView with split treemap, breadcrumbs, and synced ledger"`

---

### Task 8: Sinkronisasi Dokumentasi, Catatan Belajar Rust (`learn/`), & Verifikasi Menyeluruh

**Files:**
- Modify: `docs/SAFETY-RULES.md` (dokumentasikan seluruh kode `SR-JNK-*` baru, `SR-TREE-CONTAINS-LOCKED`, serta pengetatan MSIX/Teams)
- Modify: `docs/PRD.md` (tambahkan cakupan Peta Folder & perluasan cache mahasiswa)
- Modify: `docs/TDD.md` (tambahkan `folder_tree.rs`, `get_folder_children`, dan `FindingCategory::FolderMap`)
- Create (lokal, tidak di-commit sesuai `.gitignore`): `learn/08-peta-folder-arena-tree-dan-allowlist-cache.md`

- [ ] **Step 1:** Perbarui `docs/SAFETY-RULES.md`, `docs/PRD.md`, dan `docs/TDD.md` agar 100% sinkron dengan kode baru (tanpa karakter *em dash*).
- [ ] **Step 2:** Tulis catatan belajar Rust ramah pemula di `learn/08-peta-folder-arena-tree-dan-allowlist-cache.md` menjelaskan pola *arena tree* (`Vec<FolderNode>` + indeks `usize` vs pointer rekursif `Rc<RefCell<...>>` di Rust), `saturating_sub`, `Option`/`Result`, serta bagaimana propagasi kunci dan deduplikasi path bekerja.
- [ ] **Step 3:** Jalankan verifikasi penuh seluruh proyek:
  - Run: `cargo test --manifest-path src-tauri/Cargo.toml`
  - Run: `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets`
  - Run: `npm run typecheck; npm test; npm run build`
  - Cek tidak ada karakter *em dash* pada file yang diubah dan pastikan `learn/` tidak ikut masuk `git status`.
- [ ] **Step 4:** Commit pembaruan dokumentasi.
  - Run: `git add docs/SAFETY-RULES.md docs/PRD.md docs/TDD.md; git commit -m "docs: update safety rules, PRD, and TDD for folder map and cache expansion"`

---

## Verification Plan

### Automated Tests
1. Backend Rust unit & integration tests:
   ```powershell
   cargo test --manifest-path src-tauri/Cargo.toml
   cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets
   ```
2. Frontend TypeScript typecheck, Vitest suite, dan production bundle:
   ```powershell
   npm run typecheck
   npm test
   npm run build
   ```

### Manual Verification
1. Jalankan aplikasi desktop (`npm run tauri dev`) di Windows dan lakukan **Scan Cepat**:
   - Buka tab **File Sampah**: pastikan 6 tab filter muncul, cache harian (Discord/VS Code/Spotify/browser jika terpasang) tercentang otomatis, sedangkan **Cache Developer** (`npm`/`pip`/`cargo`/`Gradle`/`NuGet`) tidak tercentang otomatis sampai dipilih manual.
   - Buka tab **File Besar & Aplikasi**: pastikan folder besar di `AppData` muncul sebagai `Cek Dulu`, sementara aplikasi aktif di `%LocalAppData%\Programs` tetap `Dikunci`.
   - Buka tab **Peta Folder**: uji klik ubin Treemap (sinkron dengan `SafetyPanel`), klik ganda / `Enter` untuk masuk subfolder, klik breadcrumb / `Backspace` untuk naik, uji tombol **Sembunyikan/Tampilkan Peta**, dan perkecil jendela ke `< 720px` untuk memastikan treemap otomatis terlipat rapi.
2. Jalankan **Scan Mendalam** pada drive `C:\` dan satu folder proyek coding:
   - Pada `C:\`, pastikan ubin `"Area Sistem Windows & Terproteksi"` tampil terkunci dan total kapasitas masuk akal.
   - Pada folder proyek, pastikan `node_modules` / `.venv` / `target` terhitung akurat pada total ukuran folder di Peta Folder namun tidak membanjiri tab *File Duplikat*.
3. Uji kedua tema (**Mineral Studio Dark** dan **Warm Paper Light**) untuk keterbacaan teks di atas ubin treemap, kontras badge, dan ketiadaan *horizontal overflow*.
4. Uji eksekusi hapus (mode **Recycle Bin**) pada satu file/subfolder tes di Peta Folder dan pastikan ukuran folder induk langsung berkurang seketika tanpa perlu scan ulang.
