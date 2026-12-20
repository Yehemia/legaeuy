# Technical Design Document (TDD): LegaEuy

Versi Dokumen: 1.2
Tanggal: 2026-12-20
Teknologi Utama: Tauri v2, Rust (Edition 2021+), TypeScript 5+, React 18+, Vite
Target OS: Windows 10 (1809+ dengan WebView2) & Windows 11 (x64)

## 1. Arsitektur Tingkat Tinggi

LegaEuy memisahkan seluruh pemrosesan sistem file dan integrasi sistem operasi Windows ke dalam proses native **Rust** (`src-tauri`), sedangkan proses antarmuka **React/TypeScript** (`src`) hanya bertugas merender status tampilan, mengelola interaksi pengguna, dan menampilkan hasil tervirtualisasi melalui jembatan IPC bertipe milik Tauri v2.

```mermaid
flowchart TD
    subgraph UI["Frontend (WebView2: React + TypeScript)"]
        Views["Layar Utama, Sampah, Duplikat, File Besar, Peta Folder, Riwayat"]
        Inspector["Panel Penjelasan Keamanan (Liquid Glass)"]
        ConfirmModal["Modal Konfirmasi Lintas Kategori"]
    end

    subgraph IPC["Jembatan IPC Tauri v2"]
        Cmds["Tauri Commands (Request / Response)"]
        Evts["Tauri Events (Streaming Progres & Status)"]
    end

    subgraph Core["Backend Mesin Inti (Rust)"]
        Orchestrator["Scan Orchestrator & Cancellation Token"]
        Walker["Win32 Safe Walker (Skip Junction & Cloud Placeholder)"]
        FolderTree["Arena FolderTreeStore & Lazy Drill-Down"]
        AppIndex["Installed Apps Indexer (Registry + MSIX + PE Info)"]
        DupEngine["3-Stage BLAKE3 Duplicate Pipeline"]
        Classifier["Deterministic Safety Classifier"]
        Cleaner["Deletion Executor & Guard Validator"]
        Store["Atomic JSON Store (settings.json & history.json)"]
    end

    subgraph WinOS["Antarmuka Sistem Operasi Windows"]
        FS["NTFS / exFAT + Cloud Filter Attributes"]
        Reg["Win32 Uninstall Registry & WinRT PackageManager"]
        Shell["COM IFileOperation (Recycle Bin + UAC On-Demand)"]
        Proc["Process Inspector (sysinfo)"]
    end

    Views --> Cmds
    Inspector --> Cmds
    ConfirmModal --> Cmds
    Cmds --> Orchestrator
    Cmds --> Cleaner
    Cmds --> Store
    Evts --> Views

    Orchestrator --> Walker
    Orchestrator --> FolderTree
    Orchestrator --> AppIndex
    Orchestrator --> DupEngine
    Orchestrator --> Classifier
    Orchestrator --> Evts
    Cmds --> FolderTree

    Walker --> FS
    AppIndex --> Reg
    Cleaner --> Shell
    Cleaner --> Proc
```

## 2. Rancangan Struktur Direktori Proyek

```text
CleanerProject/
├── DESIGN.md                        # Sistem desain visual, palet, tipografi, dan dials
├── AGENTS.md                        # Panduan aturan pengerjaan untuk agen pengembang
├── README.md                        # Peta dokumentasi dan ringkasan proyek LegaEuy
├── docs/
│   ├── PRD.md                       # Kebutuhan produk dan alur pengguna
│   ├── TDD.md                       # Arsitektur teknis dan kontrak sistem (dokumen ini)
│   ├── SAFETY-RULES.md              # Matriks deterministik klasifikasi keamanan file
│   └── superpowers/specs/           # Catatan hasil sesi perancangan awal
├── src/                             # Frontend React + TypeScript
│   ├── components/
│   │   ├── layout/                  # AppShell, IconRail, TopSearchHeader, SafetyPanel
│   │   ├── views/                   # OverviewView, JunkView, DuplicatesView, LargeAppsView, FolderMapView, TreemapPanel, HistoryView, SettingsView
│   │   ├── shared/                  # VirtualFileList, SafetyBadge, ScanActivityPanel
│   │   └── modals/                  # CleanupConfirmModal, ScanTargetDialog
│   ├── state/                       # Store seleksi lintas kategori & status scan
│   ├── utils/                       # format.ts, treemap.ts (squarified treemap layout)
│   ├── ipc/                         # Pembungkus bertipe untuk Tauri invoke & listen
│   └── styles/                      # Token CSS Dark Liquid Glass & Clean Airy Light
└── src-tauri/                       # Backend Rust Tauri v2
    ├── Cargo.toml
    ├── tauri.conf.json
    └── src/
        ├── main.rs                  # Titik masuk utama + mode sub-proses elevasi terbatas
        ├── lib.rs                   # Registrasi plugin, state, & handler Tauri Commands
        ├── commands.rs              # Handler Tauri Commands
        ├── models.rs                # Struktur data serialisasi Serde
        ├── scanner/
        │   ├── mod.rs               # Orkestrasi Scan Cepat, DeepDrive, CustomFolder, & inspeksi AppData
        │   ├── walker.rs            # Penjelajah direktori aman (filter symlink/cloud & ringkasan artefak dev)
        │   ├── junk.rs              # Pemindai allowlist Temp, browser, app harian, shader, & cache dev
        │   ├── folder_tree.rs       # Arena FolderTreeStore, pagination anak, propagasi kunci, & prune
        │   └── duplicates.rs        # Pipa 3-tahap ukuran + partial BLAKE3 + full BLAKE3
        ├── classifier/
        │   ├── mod.rs               # Mesin pengambil keputusan 3 tingkat keamanan
        │   ├── rules.rs             # Aturan deterministik SR-SYS-*, SR-APP-*, dan allowlist SR-JNK-*
        │   ├── app_registry.rs      # Pembaca Win32 Registry & paket MSIX/Store
        │   └── downloads_inspect.rs # Pemeriksa metadata PE .exe/.msi, arsip, & portable
        ├── cleaner/
        │   ├── mod.rs               # Validasi 4 gerbang server-side, deduplikasi target, & orkestrasi hapus
        │   ├── shell_delete.rs      # COM IFileOperation (Recycle Bin & UAC prompt)
        │   └── elevated_worker.rs   # Eksekutor hapus permanen terproteksi via runas
        └── storage/
            └── local_store.rs       # Penyimpanan atomik history.json & settings.json
```

## 3. Model Data Utama (Kontrak Rust & TypeScript)

Seluruh komunikasi antara Rust dan TypeScript menggunakan format JSON `camelCase` yang diserialisasi dengan `serde`.

```typescript
export type ScanMode = "quick" | "deepDrive" | "customFolder";

export type SafetyLevel = "safeToDelete" | "checkFirst" | "locked";

export type FindingCategory = "junk" | "duplicate" | "largeAndApps" | "folderMap";

export type DeleteMode = "recycleBin" | "permanent";

export interface DriveInfo {
  mountPoint: string;       // Contoh: "C:\\"
  label: string;            // Contoh: "Windows"
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  fileSystem: string;       // Contoh: "NTFS"
  isRemovable: boolean;
}

export interface SafetyExplanation {
  headline: string;         // Ringkasan 1 kalimat alasan status
  detail: string;           // Penjelasan bahasa awam dampak penghapusan
  owningAppName?: string;   // Nama aplikasi dari Registry/MSIX bila terdeteksi
  owningPublisher?: string;
  ruleCode: string;         // Kode aturan dari SAFETY-RULES.md, misal "SR-DL-INSTALLER"
  isCloudSynced: boolean;   // True jika berada di dalam folder OneDrive/Cloud
  requiresAdminToClean: boolean; // True untuk folder sisa di Program Files
  canOpenUninstaller: boolean;   // True untuk aplikasi aktif yang dikunci
}

export interface ScanItem {
  id: string;               // ID stabil per sesi scan
  path: string;             // Path absolut Windows
  displayName: string;
  parentDir: string;
  isDirectory: boolean;
  sizeBytes: number;        // Ukuran fisik nyata di disk
  modifiedUnixSec: number;
  category: FindingCategory;
  safetyLevel: SafetyLevel;
  explanation: SafetyExplanation;
  defaultChecked: boolean;  // True hanya untuk junk non-developer
  associatedProcess?: string; // Contoh: "chrome.exe" untuk pengecekan proses aktif
}

export interface DuplicateGroup {
  groupId: string;
  contentHash: string;      // Hash BLAKE3 penuh (hex)
  fileSizeBytes: number;    // Ukuran per satu file
  reclaimableBytes: number; // fileSizeBytes * (members.length - 1)
  keptItemId: string;       // ID salinan asli yang wajib dipertahankan
  members: ScanItem[];
}

export interface FolderTreeRootSummary {
  rootNodeId: string;
  rootLabel: string;
  rootPath: string;
  totalBytes: number;
  totalItems: number;
  isVirtualQuickRoot: boolean;
}

export interface FolderNodeSummary {
  nodeId: string;
  name: string;
  path: string;
  sizeBytes: number;
  itemCount: number;
  isVirtualRoot: boolean;
}

export interface FolderBreadcrumb {
  nodeId: string;
  label: string;
  path: string;
}

export interface FolderMapEntry {
  item: ScanItem;
  nodeId: string;
  hasChildren: boolean;
  itemCount: number;
  sharePercent: number;
  containsLockedDescendant: boolean;
  isDevArtifact: boolean;
  isSyntheticSummary: boolean;
}

export interface GetFolderChildrenRequest {
  scanId: string;
  nodeId: string;
  offset?: number;
  limit?: number;
}

export interface FolderChildrenPayload {
  currentNode: FolderNodeSummary;
  breadcrumbs: FolderBreadcrumb[];
  children: FolderMapEntry[];
  totalChildrenCount: number;
}

export interface ScanResultPayload {
  scanId: string;
  mode: ScanMode;
  durationMs: number;
  junkItems: ScanItem[];
  duplicateGroups: DuplicateGroup[];
  largeAndAppItems: ScanItem[];
  totalSafeReclaimableBytes: number;
  folderMapRoot?: FolderTreeRootSummary | null;
}

export interface DeleteRequest {
  scanId: string;
  mode: DeleteMode;
  selectedItemIds: string[];
  duplicateKeepOverrides?: Record<string, string>; // groupId -> keptItemId pilihan user
  allowDeleteAllDuplicateGroupIds?: string[]; // Opt-in eksplisit jika user mengonfirmasi hapus seluruh salinan
}

export interface SkippedCleanupItem {
  path: string;
  displayName: string;
  sizeBytes: number;
  reasonCode: "browserRunning" | "fileInUse" | "uacCancelled" | "permissionDenied" | "notFound";
  userMessage: string;
}

export interface DeleteBatchResult {
  mode: DeleteMode;
  succeededCount: number;
  reclaimedBytes: number;
  skippedItems: SkippedCleanupItem[];
  timestampUnixSec: number;
}
```

## 4. Kontrak IPC Tauri v2

### 4.1 Tauri Commands (Frontend memanggil Backend)

| Nama Command | Argumen | Nilai Balik | Keterangan |
|---|---|---|---|
| `get_drives_overview` | Tidak ada | `Vec<DriveInfo>` | Membaca kapasitas drive lokal yang terpasang menggunakan `sysinfo` / `GetDiskFreeSpaceExW`. |
| `start_scan` | `{ request: { mode: ScanMode, targetPath?: string, minLargeFileBytes: u64, minDuplicateBytes: u64 } }` | `{ scanId: String }` | Memulai pemindaian asinkron di thread pool pekerja; menolak bila ada scan aktif yang belum dibatalkan. |
| `cancel_scan` | `{ scanId: String }` | `()` | Mengaktifkan `Arc<AtomicBool>` pembatalan pada sesi scan aktif. |
| `get_folder_children` | `{ request: GetFolderChildrenRequest }` (`{ scanId, nodeId, offset?, limit? }`) | `FolderChildrenPayload` | Mengambil anak langsung terpaginasi (default `limit = 200`, maks `1000`) dari `FolderTreeStore` aktif untuk navigasi drill-down Peta Folder. |
| `execute_cleanup` | `DeleteRequest` | `DeleteBatchResult` | Memvalidasi ulang seluruh aturan keamanan di sisi Rust sebelum menjalankan penghapusan. |
| `open_in_explorer` | `{ path: String }` | `()` | Membuka Windows File Explorer dan menyorot item terkait (`explorer.exe /select,<path>`). |
| `open_windows_uninstall` | `{ appName?: String }` | `()` | Membuka pengaturan aplikasi Windows (`ms-settings:appsfeatures`) agar pengguna melakukan uninstall resmi. |
| `get_cleanup_history` | Tidak ada | `Vec<CleanupHistoryEntry>` | Mengambil daftar riwayat sesi pembersihan lokal. |
| `get_settings` | Tidak ada | `UserSettings` | Membaca preferensi tema dan batas ukuran filter. |
| `update_settings` | `UserSettings` | `UserSettings` | Menyimpan perubahan pengaturan secara atomik. |

### 4.2 Tauri Events (Backend mengirim Progres ke Frontend)

| Nama Event | Payload | Frekuensi Pengiriman |
|---|---|---|
| `scan://progress` | `{ scanId, phase, currentPath, scannedFilesCount, discoveredBytes }` | Dibatasi (*throttled*) maksimal setiap 100 ms agar tidak membanjiri antarmuka WebView2. |
| `scan://completed` | `ScanResultPayload` | Sekali saat pemindaian tuntas. |
| `scan://cancelled` | `{ scanId }` | Sekali saat pembatalan selesai membersihkan pekerja. |
| `scan://error` | `{ scanId, targetPath, message }` | Saat target utama gagal diakses (misal drive dicabut). |
| `cleanup://progress` | `{ processedCount, totalCount, currentItemName }` | Selama proses penghapusan berlangsung. |

## 5. Desain Algoritma Mesin Inti

### 5.1 Penjelajah Sistem File yang Aman pada NTFS Windows (`walker.rs`)
Penjelajah sistem file di Windows memiliki dua jebakan teknis yang wajib dicegah di tingkat terendah:

1. **Mencegah Loop Tak Berujung pada NTFS Junction / Reparse Point:**
   Windows menyimpan *junction* kompatibilitas tersembunyi (seperti `C:\Users\<User>\Application Data` atau `Local Settings`). Penjelajah memeriksa bendera `FILE_ATTRIBUTE_REPARSE_POINT` (`0x0400`) pada setiap direktori dan **tidak pernah masuk ke dalam reparse point / symlink** (`follow_links = false`).
2. **Mencegah Unduhan Otomatis File Cloud OneDrive:**
   Sebelum membuka isi file apa pun (terutama untuk perhitungan hash duplikat), penjelajah memeriksa bendera atribut metadata Windows tanpa membuka handle baca konten:
   - `FILE_ATTRIBUTE_OFFLINE` (`0x1000`)
   - `FILE_ATTRIBUTE_RECALL_ON_OPEN` (`0x00040000`)
   - `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS` (`0x00400000`)
   Jika salah satu bendera tersebut aktif, file ditandai sebagai *cloud-only placeholder* dan **langsung dilewati** dari pembacaan byte. Ukuran fisik dihitung menggunakan `GetCompressedFileSizeW` agar mencerminkan ruang nyata yang terpakai di SSD/HDD lokal.

### 5.2 Pemetaan Aplikasi Aktif dan Pemeriksaan `Downloads` (`classifier/`)
Saat sebuah sesi scan dimulai, `app_registry.rs` membangun indeks di memori (waktu eksekusi < 50 ms) dari dua sumber:
- **Win32 Registry:** Membaca `HKLM\Software\Microsoft\Windows\CurrentVersion\Uninstall`, `HKLM\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\Uninstall`, dan `HKCU\Software\Microsoft\Windows\CurrentVersion\Uninstall`. Mengambil `DisplayName`, `InstallLocation` (dinormalisasi huruf kecil dan path kanonis), `Publisher`, serta `UninstallString`.
- **Paket MSIX / Microsoft Store:** Memanggil API `Windows::Management::Deployment::PackageManager::FindPackagesForUser` untuk mendata nama paket, lokasi instalasi `WindowsApps`, dan folder data paket (`%LocalAppData%\Packages\<PackageFamilyName>`).

Untuk file `.exe` dan `.msi` di dalam `Downloads`, `downloads_inspect.rs` membaca blok metadata *PE VersionInfo* (`GetFileVersionInfoW` untuk mendapatkan `ProductName`, `CompanyName`, dan `FileDescription`) tanpa mengeksekusi file sama sekali, lalu mencocokkannya dengan indeks aplikasi terpasang.

### 5.3 Pipa Pencari Duplikat 3 Tahap (`duplicates.rs`)
Agar pemindaian tidak membaca seluruh byte disk secara sia-sia:

1. **Tahap 1 (Pengelompokan Ukuran Byte):**
   Mengumpulkan semua file reguler non-cloud di luar direktori sistem terkunci yang ukurannya `>= minDuplicateBytes` (default `65_536` byte / 64 KB) ke dalam `HashMap<u64, Vec<PathBuf>>`. Semua grup yang hanya berisi 1 file langsung dibuang (mengeliminasi mayoritas file tanpa operasi baca disk sama sekali).
2. **Tahap 2 (Sidik Jari Parsial 8 KB):**
   Untuk grup dengan `len >= 2`, membaca `4096` byte pertama dan `4096` byte terakhir file (atau seluruh file bila ukurannya `<= 8192` byte), lalu menghitung hash `BLAKE3` digabung dengan panjang file. Grup dengan hash parsial unik kembali dibuang.
3. **Tahap 3 (Hash Konten Penuh `BLAKE3` Terkendali):**
   Kandidat yang lolos Tahap 2 dibaca menggunakan buffer berurutan `128 KB` dengan `blake3::Hasher`. Tingkat paralelisme dibatasi berdasarkan jenis media penyimpanan (misal maksimal 4 thread baca bersamaan pada SSD/NVMe, dan 1 thread berurutan bila terdeteksi HDD mekanis agar head disk tidak melompat-lompat). Setiap iterasi buffer memeriksa `cancel_token.load(Ordering::Relaxed)` sehingga pembatalan scan merespons seketika.
4. **Penentuan Salinan Asli (`keptItemId`):**
   Di dalam setiap grup dengan hash penuh identik, anggota diurutkan berdasarkan skor prioritas untuk menentukan 1 salinan asli:
   - Lokasi di luar `Downloads` dan di luar folder sementara mendapat prioritas tertinggi.
   - Nama file yang tidak mengandung pola salinan (` (1)`, ` (2)`, ` - Copy`, ` - Salinan`) mendapat prioritas berikutnya.
   - Waktu pembuatan/modifikasi paling awal menjadi penentu akhir (*tie-breaker*).

### 5.4 Validasi Ganda & Eksekusi Penghapusan (`cleaner/`)
Backend Rust **tidak pernah mempercayai daftar ID mentah dari frontend begitu saja**. Sebelum satu file pun dihapus, `cleaner/mod.rs` menjalankan 4 gerbang validasi paksa (`execute_guarded_cleanup`), deduplikasi target bersarang (`deduplicate_nested_targets`), dan pemangkasan state (`CachedScanSession::remove_deleted_items`):

1. Memastikan setiap `selectedItemId` berasal dari cache `items_by_id` sesi `scanId` aktif di memori Rust atau melalui resolusi `FolderTreeStore::resolve_item_by_id` (mencegah penghapusan path sembarang serta menolak node `root` / virtual root).
2. Menolak keras eksekusi apabila ada satu pun item berstatus `SafetyLevel::Locked`, ubin sintetis (`is_synthetic_summary`), folder dengan turunan terkunci (`contains_locked_descendant`), item yang berada di dalam daftar kunci sistem (`match_system_lock`), folder induk dari area sistem/MSIX (`protected_ancestor_roots`), atau folder yang memuat aplikasi aktif (`app_index.find_app_under_dir`).
3. Untuk item dari `duplicateGroups`, memastikan minimal satu anggota dari grup yang sama **tidak** tersentuh oleh daftar hapus (baik via ID langsung, path file yang dinormalisasi, maupun folder induk yang mencakup path anggota duplikat), kecuali grup tersebut secara eksplisit dibuka lewat `allow_delete_all_duplicate_group_ids`. Setelah gerbang 1-3 lolos, `deduplicate_nested_targets` menggabungkan pilihan parent + child bersarang menjadi satu eksekusi folder induk sambil melacak seluruh `covered_ids`.
4. Memeriksa daftar proses yang sedang berjalan (`sysinfo::System::refresh_processes`). Jika item memiliki `associatedProcess` aktif (misal `chrome.exe`, `msedge.exe`, `brave.exe`, `opera.exe`, `vivaldi.exe`, `firefox.exe`, `Discord.exe`, `Spotify.exe`, `Code.exe`, `steam.exe`, `ms-teams.exe`, `Teams.exe`), item folder cache tersebut dipindahkan ke daftar `skippedItems` dengan `reasonCode: "browserRunning"` sebelum menyentuh sistem file. Setelah eksekusi selesai, `CachedScanSession::remove_deleted_items` memangkas seluruh daftar hasil scan dan memperbarui `FolderTreeStore::prune_deleted_paths` secara in-place.

**Eksekusi Sistem Operasi:**
- **Mode `RecycleBin`:** Menggunakan antarmuka COM Windows `IFileOperation` (`CoCreateInstance` pada thread STA khusus) dengan `DeleteItems` dan bendera `FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOFX_SHOWELEVATIONPROMPT`.
  - Keunggulan teknis: Saat menghapus `Cache_Data` browser (ketika browser sudah ditutup), `IFileOperation` memindahkan direktori induk sebagai **satu objek folder tunggal** ke `$Recycle.Bin` dalam hitungan milidetik, dan bila daftar berisi folder sisa di `Program Files`, bendera `FOFX_SHOWELEVATIONPROMPT` memunculkan dialog UAC standar Windows secara otomatis hanya untuk operasi tersebut.
- **Mode `Permanent`:**
  - Untuk path di ruang pengguna standar (`Downloads`, `%TEMP%`, folder pengguna): menghapus menggunakan `std::fs::remove_file` / `std::fs::remove_dir_all` setelah memastikan target bukan reparse point/junction.
  - Untuk folder sisa terverifikasi di `Program Files`: menulis manifes sementara bertanda tangan sesi di `%LocalAppData%\LegaEuy\pending_elevated.json`, lalu memanggil `ShellExecuteExW` dengan `lpVerb = "runas"` pada `legaeuy.exe --elevated-permanent-delete <path_manifes>`. Sub-proses yang ter-elevasi memvalidasi ulang bahwa setiap path benar-benar subfolder sisa non-aktif dan bukan direktori inti sebelum menghapusnya, lalu langsung keluar.

### 5.5 Peta Folder Berbasis Arena (`folder_tree.rs`) & Ringkasan Artefak Dev
Agar navigasi Peta Folder tetap ringan pada ratusan ribu file dan aman saat pengguna menghapus folder induk:

1. **Arena Tree (`Vec<FolderNode>` + indeks `usize`):**
   `FolderTreeStore` menyimpan seluruh node di satu `Vec<FolderNode>` disertai indeks lookup `id_to_index` dan `path_to_index`. Penghitungan total ukuran, jumlah item, dan propagasi kunci (`contains_locked_descendant` dengan kode `SR-TREE-CONTAINS-LOCKED`) dilakukan secara iteratif (*post-order* melalui `iterative_preorder().rev()`) tanpa rekursi.
2. **Ringkasan Artefak Proyek Dev (`walker.rs`):**
   Direktori yang masuk `default_dev_artifact_dir_names()` (`node_modules`, `.venv`, `target`, `.git`, `.cargo`, `.rustup`, `.gradle`, `.nuget`, `__pycache__`) tidak dipecah menjadi ribuan file di daftar duplikat atau daftar datar. Penjelajah menghitung total ukuran fisiknya lewat `directory_physical_size` dan memancarkan satu `WalkEntry` bertanda `is_dev_artifact = true`, yang kemudian diklasifikasikan di Peta Folder sebagai `SR-DEV-GIT` (`.git`) atau `SR-DEV-ARTIFACT` (`CheckFirst`).
3. **Ubin Sintetis, Summary Cache `DeepDrive`, & Pembaruan In-Place:**
   Pada mode `DeepDrive`, ukuran root cache bersih (`Temp`, `CrashDumps`, shader cache, dev cache) yang sudah dihitung pada Fase 1 diteruskan kembali sebagai `ShallowDirSummary` melalui `build_junk_shallow_summaries` agar tetap tampil sebagai node nyata di `Peta Folder`. Selisih sisa antara `drive_used_bytes` dan `scanned_bytes` ditambahkan sebagai satu ubin sintetis terkunci `"Area Sistem Windows & Terproteksi"` (`is_synthetic_summary = true`, `SR-SYS-WIN`). Saat item dihapus lewat `execute_cleanup`, `prune_deleted_paths` melepaskan node terhapus dan mengurangi `size_bytes` serta `item_count` pada seluruh leluhurnya secara *in-place* tanpa scan ulang.
4. **Deteksi Media Adaptif (`DriveMediaMap`):**
   Pada awal setiap sesi scan, `DriveMediaMap::from_system()` memetakan drive ke `StorageMediaKind` (`Hdd`, `Ssd`, `Unknown`) menggunakan `sysinfo::DiskKind` (di Windows memanfaatkan `StorageDeviceSeekPenaltyProperty`). Drive `Hdd` diturunkan ke `1` worker thread agar head baca tidak *thrashing*, sedangkan `Ssd`/`Unknown` memakai `(available - 1).clamp(1, 8)`.
5. **Pagination & Konteks Ter-cache:**
   `CachedScanSession` menyimpan `ClassificationEnv`, `AppIndex`, dan `active_process_paths` hasil scan aktif agar `get_folder_children` mengembalikan anak langsung terpaginasi (default 200 item, urut ukuran terbesar) dengan cepat tanpa membaca ulang Windows Registry di setiap klik.

## 6. Penyimpanan Lokal Atomik (`local_store.rs`)

LegaEuy menyimpan dua file JSON kecil di `%LocalAppData%\LegaEuy\`:
1. `settings.json`: menyimpan tema pilihan (`"darkLiquidGlass"` | `"cleanAiryLight"`), bahasa tampilan (`"en"` default | `"id"`), batas ukuran minimum *File Besar* (default `104_857_600` byte / 100 MB), batas ukuran minimum *Duplikat* (default `65_536` byte / 64 KB), serta daftar `excludedPaths` yang dikelola pengguna (dinormalisasi dan menolak bare drive root seperti `C:\`).
2. `history.json`: menyimpan maksimal 100 entri riwayat pembersihan terakhir (waktu, mode hapus, jumlah item berhasil, ukuran ruang yang dilegakan, jumlah item yang dilewati, serta `categoryBreakdown` ringkas per kategori tanpa daftar path penuh). Pengguna juga dapat mengosongkan seluruh riwayat melalui command `clear_cleanup_history`.

Setiap penulisan ke disk menggunakan pola tulis ke `.tmp` di direktori yang sama diikuti `std::fs::rename` agar file konfigurasi tidak pernah rusak (*corrupt*) apabila laptop mati mendadak.

## 7. Strategi Pengujian & Pengemasan

### 7.1 Pengujian Otomatis
- **Unit Test Klasifikasi & Keamanan (Rust):** Menguji matriks aturan terhadap struktur folder tiruan (`tempfile::TempDir`), memastikan path sistem selalu `Locked`, folder ber-`.exe` tanpa Registry di `Downloads` selalu `CheckFirst`, dan folder OneDrive tiruan tidak pernah ditandai `SafeToDelete`.
- **Unit Test Pipa Duplikat (Rust):** Menguji file berukuran sama dengan isi berbeda di tengah file (memastikan Tahap 2 lolos tetapi Tahap 3 memisahkan keduanya sehingga tidak terjadi *false-positive*), serta menguji penolakan penghapusan seluruh anggota grup.
- **Unit Test Penjelajah NTFS (Rust):** Membuat directory junction Windows tiruan dan memastikan `walker.rs` tidak terjebak loop rekursif.
- **Tes Antarmuka & Aksesibilitas (TypeScript/Vitest):** Menguji navigasi papan ketik, sinkronisasi seleksi lintas tab dengan modal konfirmasi, serta pemenuhan *UI states* (*empty*, *scanning*, *error*).

### 7.2 Pengemasan Distribusi Windows
- Menggunakan pembungkus resmi Tauri v2 (`NSIS` `.exe` setup dan `.msi`) dengan opsi `webviewInstallMode: "downloadBootstrapper"` sehingga installer LegaEuy tetap berukuran sangat kecil (sekitar 5 hingga 10 MB) dan otomatis memasang *WebView2* pada PC Windows 10 lama bila belum tersedia.
