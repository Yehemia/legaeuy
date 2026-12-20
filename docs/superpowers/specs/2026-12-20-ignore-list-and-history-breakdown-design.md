# Spesifikasi Desain Tahap 2: Daftar Pengecualian & Rincian Kategori Riwayat

Tanggal: 2026-12-20
Status: Disetujui
Target Rilis: LegaEuy `v1.0.0` (Tahap 2 dari 3)

## 1. Latar Belakang & Tujuan

Setelah Tahap 1 (Peta Folder, perluasan allowlist cache, dan optimasi pemindai) selesai di-merge ke `main`, Tahap 2 berfokus pada kontrol pemakaian berulang tanpa menambah beban penyimpanan lokal yang tidak perlu:

1. **Daftar Pengecualian (Ignore / Exclude List):** melindungi folder atau file tertentu milik pengguna (misalnya folder `Skripsi`, proyek kampus, atau data riset) agar tidak pernah dipindai maupun dihapus.
2. **Rincian Kategori Riwayat & Hapus Riwayat:** memperjelas ringkasan sesi pembersihan di `HistoryView` tanpa menyimpan daftar path penuh yang berpotensi membengkakkan `history.json`.

## 2. Keputusan Desain yang Sudah Disepakati

1. **Perilaku Daftar Pengecualian (Pilihan A):** path yang masuk daftar pengecualian dilewati sejak tahap pemindaian (lebih cepat, tidak muncul di File Sampah, Duplikat, File Besar, maupun Peta Folder) dan tetap ditolak keras oleh validator backend `cleaner/mod.rs`.
2. **Riwayat Ramping Tanpa Daftar Path:** tidak menyimpan array path per file di `history.json`. Setiap sesi cukup menyimpan rincian ukuran dan jumlah item per kategori (`junk`, `duplicate`, `largeAndApps`, `folderMap`), menambah sekitar 40 byte per sesi sehingga 100 sesi tetap di bawah `15 KB`.
3. **Kontrol Hapus Riwayat:** menyediakan tombol **Hapus Semua Riwayat** dengan konfirmasi singkat agar pengguna bisa mengosongkan `history.json` kapan saja.

## 3. Bukan Cakupan (Non-Goals)

- Tidak menyimpan daftar path file/folder per sesi di `history.json` (ditunda ke `v1.1` jika diminta pengguna).
- Tidak mendukung pola wildcard/glob (misal `*.iso` atau `**/build`) pada Tahap 2; cukup path folder atau file eksplisit yang dipilih pengguna agar perilaku tetap deterministik dan bebas salah kecualikan.
- Tidak mengubah aturan keselamatan `SR-SYS-*`, `SR-APP-*`, maupun allowlist cache `SR-JNK-*`.

## 4. Desain Backend (Rust / Tauri)

### 4.1 Model Data (`src-tauri/src/models.rs`)

1. **`UserSettings`:**
   - Tambah field `#[serde(default)] pub excluded_paths: Vec<String>`.
   - Kompatibel 100% dengan `settings.json` lama yang belum memiliki field ini (otomatis menjadi `[]`).
2. **`SkipReasonCode`:**
   - Tambah varian `ExcludedByUser` untuk penolakan deterministik di Gerbang 2 `cleaner/mod.rs`.
3. **`HistoryCategoryBreakdown` (baru) & `CleanupHistoryEntry`:**
   - Tambah struct ringkas:
     ```rust
     #[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
     #[serde(rename_all = "camelCase")]
     pub struct HistoryCategoryBreakdown {
         pub junk_bytes: u64,
         pub junk_count: usize,
         pub duplicate_bytes: u64,
         pub duplicate_count: usize,
         pub large_and_apps_bytes: u64,
         pub large_and_apps_count: usize,
         pub folder_map_bytes: u64,
         pub folder_map_count: usize,
     }
     ```
   - Tambah field `#[serde(default)] pub category_breakdown: HistoryCategoryBreakdown` pada `CleanupHistoryEntry` (kompatibel dengan `history.json` lama yang hanya punya ringkasan angka).
   - Tambah field `#[serde(default)] pub category_breakdown: HistoryCategoryBreakdown` pada `DeleteBatchResult` agar laporan hasil hapus langsung membawa rincian per kategori.

### 4.2 Normalisasi & Validasi Path Pengecualian (`src-tauri/src/commands.rs`)

- Fungsi helper `sanitize_excluded_paths(raw: &[String]) -> Result<Vec<String>, String>`:
  - Memangkas spasi dan membuang entri kosong.
  - Menormalkan pemisah `/` ke `\`, menghapus prefiks `\\?\`, dan membuang trailing `\` (kecuali root drive).
  - Menolak bare drive root seperti `C:\` atau `D:\` dengan pesan error bahasa Indonesia yang jelas agar pengguna tidak secara tidak sengaja mematikan pemindaian satu drive penuh.
  - Menghapus duplikat secara case-insensitive memakai `normalize_path_key`.
- Dipanggil di `update_settings` sebelum menyimpan `settings.json` secara atomik.
- `start_scan` membaca `excluded_paths` terbaru dari `state.store.load_settings()` (atau default kosong jika gagal baca) dan meneruskannya ke pemindai.

### 4.3 Penyaringan di Pemindai (`src-tauri/src/scanner/`)

- Tambah `pub excluded_paths: Vec<PathBuf>` pada `ClassificationEnv`? Tidak, simpan sebagai parameter/konteks terpisah (mis. `user_excluded_roots: Vec<PathBuf>` pada `ScanContext` atau argumen fungsi scanner) agar aturan keamanan sistem tidak bercampur dengan preferensi pengguna.
- Titik integrasi utama:
  1. `junk.rs`: lewatkan item atau folder cache yang cocok dengan `is_under_any_root` terhadap `user_excluded_roots`.
  2. `mod.rs`:
     - Gabungkan `user_excluded_roots` ke `excluded_roots` di `collect_quick_appdata_tree_sections` dan `collect_walk_findings` (baik folder maupun file tunggal yang dikecualikan).
     - Lewati root folder pengguna di `quick_scan_user_roots` (mis. `Downloads`, `Documents`, `Music`) bila berada di dalam `user_excluded_roots`.
     - Lewati file tunggal pada loop hasil `walk_safe_parallel` dan `inspect_program_files_dirs` bila cocok dengan `user_excluded_roots` (karena `WalkOptions.excluded_roots` hanya memotong direktori saat turun).
     - Lewati grup/kandidat duplikat yang berada di dalam `user_excluded_roots`.
- Karena `walker.rs` sudah memotong traversal pada `excluded_roots`, folder besar yang dikecualikan (seperti `D:\Skripsi` atau `C:\Projects\Dataset`) benar-benar tidak dimasuki sehingga waktu scan ikut berkurang.

### 4.4 Pengamanan di Cleaner (`src-tauri/src/cleaner/mod.rs`)

- `execute_cleanup` di `commands.rs` memuat `excluded_paths` terbaru dari `store.load_settings()` tepat di dalam `spawn_blocking`.
- Di Gerbang 2 (`execute_guarded_cleanup`): jika target berada di bawah atau sama dengan salah satu `excluded_paths` (cek batas segmen dengan `is_path_under_root` / `NormalizedRoots`), tolak target dengan `SkipReasonCode::ExcludedByUser` dan pesan:
  `"Item ini ada di Daftar Pengecualian kamu sehingga dilewati dan tidak dihapus."`
- Di saat eksekusi berhasil (setelah Gerbang 4): tambahkan `size_bytes` dan `1` ke bucket kategori asal target pada `category_breakdown` (`Junk`, `Duplicate`, `LargeAndApps`, atau `FolderMap`).

### 4.5 Penyimpanan & IPC Riwayat (`src-tauri/src/storage/local_store.rs`, `commands.rs`, `lib.rs`)

- Tambah `LocalStore::clear_history(&self) -> Result<(), StoreError>` yang menulis `[]` secara atomik ke `history.json`.
- Tambah command Tauri `clear_cleanup_history` (didaftarkan di `lib.rs`).
- `execute_cleanup` meneruskan `outcome.batch_result.category_breakdown` ke `CleanupHistoryEntry`.

## 5. Desain Frontend (React / TypeScript)

### 5.1 Tipe IPC & Store (`src/ipc/`, `src/state/appStore.ts`)

- Update `UserSettings` (`excludedPaths: string[]`), `SkipReasonCode` (`"excludedByUser"`), `HistoryCategoryBreakdown`, `CleanupHistoryEntry`, `DeleteBatchResult`.
- Tambah fungsi IPC `clearCleanupHistory()` di `src/ipc/client.ts`.
- Tambah aksi di `appStore`:
  - `addExcludedPath(path: string)`: menambahkan path secara deduplikasi case-insensitive, menyimpan lewat `saveSettings`, lalu langsung memangkas item/descendant yang cocok dari `scanResult` aktif (menggunakan helper pemangkasan lintas tab yang sudah ada + menaikkan `folderMapRevision`) sehingga UI langsung konsisten tanpa menunggu rescan.
  - `removeExcludedPath(path: string)`: menghapus path dari `settings.excludedPaths` dan menyimpan lewat `saveSettings`.
  - `clearHistory()`: memanggil `clearCleanupHistory()` dan mengosongkan `state.history`.

### 5.2 Panel Dossier Kanan (`src/components/layout/SafetyPanel.tsx`)

- Tambahkan tombol sekunder **"Kecualikan dari Scan"** di bawah `"Buka di Explorer"` untuk item yang sedang difokuskan (hanya aktif untuk item nyata non-sintetis yang punya path).
- Saat diklik, panggil `addExcludedPath(focusedItem.path)` dan tampilkan notifikasi ringan di panel dossier bahwa item telah dikecualikan dan akan dilewati pada pemindaian berikutnya.

### 5.3 Pengaturan (`src/components/views/SettingsView.tsx`)

- Tambah kartu baru **"Daftar Pengecualian"** di bawah kartu Ambang Batas Pemindaian:
  - Tombol **"Tambah Folder"** dan **"Tambah File"** yang memanggil `@tauri-apps/plugin-dialog` (`open({ directory: true })` / `open({ directory: false })`), dengan fallback pesan ramah bila dijalankan di luar aplikasi desktop Windows.
  - Daftar path (`mono-path`) lengkap dengan tombol **"Hapus"** per baris (target minimal `44px` sesuai `R-03`/`R-39`).
  - *Empty state* jelas jika daftar masih kosong.
  - Pesan error yang jelas bila path ditolak backend (mis. bare drive root `C:\`).

### 5.4 Riwayat (`src/components/views/HistoryView.tsx`)

- Tampilkan hitungan penyimpanan sesi (`N / 100 sesi tersimpan`).
- Tambah tombol **"Hapus Semua Riwayat"** (nonaktif bila riwayat kosong) dengan konfirmasi dua langkah langsung di halaman (`Konfirmasi Hapus` / `Batal`) agar tidak terhapus akibat salah klik.
- Di setiap baris sesi riwayat, tampilkan chip rincian kategori untuk kategori yang `count > 0` (contoh: `Sampah: 4,2 GB`, `Duplikat: 800 MB`, `File Besar: 1,5 GB`, `Peta Folder: 300 MB`). Entri riwayat lama tanpa rincian kategori tetap tampil normal.

## 6. Kepatuhan Kualitas & Keamanan

- Mematuhi seluruh 5 invarian keamanan di `AGENTS.md`: pengecualian pengguna bersifat *fail-safe* (hanya memblokir/melewati lebih banyak, tidak pernah membuka kunci sistem atau allowlist).
- Mematuhi `DESIGN.md` v2.0 (matte solid, 0% `backdrop-filter: blur`, kontras WCAG AA `R-25`, target klik minimal `44px`, navigasi keyboard `R-32`, dan *empty/error states* `R-27`).
- Tidak ada karakter *em dash* pada teks UI, pesan error, komentar kode, maupun dokumentasi (`R-02`).

## 7. Strategi Pengujian

- **Rust unit tests:**
  - `local_store.rs`: kompatibilitas baca `settings.json` & `history.json` lama tanpa field baru, serta `clear_history`.
  - `commands.rs`: `sanitize_excluded_paths` (trim, normalisasi, dedup case-insensitive, tolak bare drive root `C:\`).
  - `scanner_tests.rs`: folder/file di `excluded_paths` benar-benar dilewati pada `scan_junk`, Quick Scan, Deep/Custom scan, dan deteksi duplikat.
  - `cleaner_tests.rs`: Gerbang 2 menolak item yang ada di `excluded_paths` (termasuk child dari folder yang dikecualikan) dengan `SkipReasonCode::ExcludedByUser`, dan `category_breakdown` mencatat byte/count per kategori secara tepat.
- **Frontend tests (Vitest):**
  - `appStore.test.ts`: `addExcludedPath`, `removeExcludedPath`, pemangkasan lintas tab otomatis, dan `clearHistory`.
  - `ViewsAndModals.test.tsx` & `AppShell.test.tsx`: tombol `"Kecualikan dari Scan"` di `SafetyPanel`, tambah/hapus di `SettingsView`, chip rincian kategori & konfirmasi hapus riwayat di `HistoryView`.
