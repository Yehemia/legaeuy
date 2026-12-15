# Technical Design Document (TDD): Selaruang

Versi Dokumen: 1.0
Tanggal: 2026-12-03
Teknologi Utama: Tauri v2, Rust (Edition 2021+), TypeScript 5+, React 18+, Vite
Target OS: Windows 10 (1809+ dengan WebView2) & Windows 11 (x64)

## 1. Arsitektur Tingkat Tinggi

Selaruang memisahkan seluruh pemrosesan sistem file dan integrasi sistem operasi Windows ke dalam proses native **Rust** (`src-tauri`), sedangkan proses antarmuka **React/TypeScript** (`src`) hanya bertugas merender status tampilan, mengelola interaksi pengguna, dan menampilkan hasil tervirtualisasi melalui jembatan IPC bertipe milik Tauri v2.

```mermaid
flowchart TD
    subgraph UI["Frontend (WebView2: React + TypeScript)"]
        Views["Layar Utama, Sampah, Duplikat, File Besar, Riwayat"]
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
    Orchestrator --> AppIndex
    Orchestrator --> DupEngine
    Orchestrator --> Classifier
    Orchestrator --> Evts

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
├── README.md                        # Peta dokumentasi dan ringkasan proyek Selaruang
├── docs/
│   ├── PRD.md                       # Kebutuhan produk dan alur pengguna
│   ├── TDD.md                       # Arsitektur teknis dan kontrak sistem (dokumen ini)
│   ├── SAFETY-RULES.md              # Matriks deterministik klasifikasi keamanan file
│   └── superpowers/specs/           # Catatan hasil sesi perancangan awal
├── src/                             # Frontend React + TypeScript (saat tahap implementasi)
│   ├── components/
│   │   ├── layout/                  # AppShell, IconRail, TopSearchHeader, SafetyPanel
│   │   ├── overview/                # StorageDistributionCard, DriveRingCard
│   │   ├── findings/                # VirtualFileList, DuplicateGroupCard, SafetyBadge
│   │   └── modals/                  # CleanupConfirmModal, ScanTargetDialog
│   ├── state/                       # Store seleksi lintas kategori & status scan
│   ├── ipc/                         # Pembungkus bertipe untuk Tauri invoke & listen
│   └── styles/                      # Token CSS Dark Liquid Glass & Clean Airy Light
└── src-tauri/                       # Backend Rust Tauri v2 (saat tahap implementasi)
    ├── Cargo.toml
    ├── tauri.conf.json
    └── src/
        ├── main.rs                  # Titik masuk utama + mode sub-proses elevasi terbatas
        ├── commands.rs              # Handler Tauri Commands
        ├── models.rs                # Struktur data serialisasi Serde
        ├── scanner/
        │   ├── mod.rs               # Orkestrasi Scan Cepat & Scan Mendalam
        │   ├── walker.rs            # Penjelajah direktori aman (filter symlink/cloud)
        │   ├── junk.rs              # Pemindai allowlist Temp & cache aplikasi/browser
        │   └── duplicates.rs        # Pipa 3-tahap ukuran + partial BLAKE3 + full BLAKE3
        ├── classifier/
        │   ├── mod.rs               # Mesin pengambil keputusan 3 tingkat keamanan
        │   ├── app_registry.rs      # Pembaca Win32 Registry & paket MSIX/Store
        │   └── downloads_inspect.rs # Pemeriksa metadata PE .exe/.msi, arsip, & portable
        ├── cleaner/
        │   ├── mod.rs               # Validasi akhir server-side & orkestrasi hapus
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

export type FindingCategory = "junk" | "duplicate" | "largeAndApps";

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
  defaultChecked: boolean;  // Hanya true untuk kategori "junk"
  associatedProcess?: string; // Contoh: "chrome.exe" untuk pengecekan browser aktif
}

export interface DuplicateGroup {
  groupId: string;
  contentHash: string;      // Hash BLAKE3 penuh (hex)
  fileSizeBytes: number;    // Ukuran per satu file
  reclaimableBytes: number; // fileSizeBytes * (members.length - 1)
  keptItemId: string;       // ID salinan asli yang wajib dipertahankan
  members: ScanItem[];
}

export interface ScanResultPayload {
  scanId: string;
  mode: ScanMode;
  durationMs: number;
  junkItems: ScanItem[];
  duplicateGroups: DuplicateGroup[];
  largeAndAppItems: ScanItem[];
  totalSafeReclaimableBytes: number;
}

export interface DeleteRequest {
  scanId: string;
  mode: DeleteMode;
  selectedItemIds: string[];
  duplicateKeepOverrides?: Record<string, string>; // groupId -> keptItemId pilihan user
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
| `start_scan` | `{ mode: ScanMode, targetPath?: string, minLargeFileBytes: u64, minDuplicateBytes: u64 }` | `{ scanId: String }` | Memulai pemindaian asinkron di thread pool pekerja; menolak bila ada scan aktif yang belum dibatalkan. |
| `cancel_scan` | `{ scanId: String }` | `()` | Mengaktifkan `Arc<AtomicBool>` pembatalan pada sesi scan aktif. |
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
Backend Rust **tidak pernah mempercayai daftar ID mentah dari frontend begitu saja**. Sebelum satu file pun dihapus, `cleaner/mod.rs` menjalankan 4 gerbang validasi paksa:

1. Memastikan setiap `selectedItemId` berasal dari cache hasil `scanId` aktif di memori Rust (mencegah penghapusan path sembarang).
2. Menolak keras eksekusi apabila ada satu pun item berstatus `SafetyLevel::Locked` atau berada di dalam daftar hitam absolut sistem (`C:\Windows`, dll.).
3. Untuk item dari `duplicateGroups`, memastikan minimal satu anggota dari grup yang sama **tidak** ada di dalam daftar hapus.
4. Memeriksa daftar proses yang sedang berjalan (`sysinfo::System::refresh_processes`). Jika item memiliki `associatedProcess` aktif (misal `chrome.exe`, `msedge.exe`, `brave.exe`, `firefox.exe`), item folder cache tersebut dipindahkan ke daftar `skippedItems` dengan `reasonCode: "browserRunning"` sebelum menyentuh sistem file.

**Eksekusi Sistem Operasi:**
- **Mode `RecycleBin`:** Menggunakan antarmuka COM Windows `IFileOperation` (`CoCreateInstance` pada thread STA khusus) dengan `DeleteItems` dan bendera `FOF_ALLOWUNDO | FOF_NOCONFIRMATION | FOF_SILENT | FOFX_SHOWELEVATIONPROMPT`.
  - Keunggulan teknis: Saat menghapus `Cache_Data` browser (ketika browser sudah ditutup), `IFileOperation` memindahkan direktori induk sebagai **satu objek folder tunggal** ke `$Recycle.Bin` dalam hitungan milidetik, dan bila daftar berisi folder sisa di `Program Files`, bendera `FOFX_SHOWELEVATIONPROMPT` memunculkan dialog UAC standar Windows secara otomatis hanya untuk operasi tersebut.
- **Mode `Permanent`:**
  - Untuk path di ruang pengguna standar (`Downloads`, `%TEMP%`, folder pengguna): menghapus menggunakan `std::fs::remove_file` / `std::fs::remove_dir_all` setelah memastikan target bukan reparse point/junction.
  - Untuk folder sisa terverifikasi di `Program Files`: menulis manifes sementara bertanda tangan sesi di `%LocalAppData%\Selaruang\pending_elevated.json`, lalu memanggil `ShellExecuteExW` dengan `lpVerb = "runas"` pada `selaruang.exe --elevated-permanent-delete <path_manifes>`. Sub-proses yang ter-elevasi memvalidasi ulang bahwa setiap path benar-benar subfolder sisa non-aktif dan bukan direktori inti sebelum menghapusnya, lalu langsung keluar.

## 6. Penyimpanan Lokal Atomik (`local_store.rs`)

Selaruang menyimpan dua file JSON kecil di `%LocalAppData%\Selaruang\`:
1. `settings.json`: menyimpan tema pilihan (`"darkLiquidGlass"` | `"cleanAiryLight"`), batas ukuran minimum *File Besar* (default `104_857_600` byte / 100 MB), dan batas ukuran minimum *Duplikat* (default `65_536` byte / 64 KB).
2. `history.json`: menyimpan maksimal 100 entri riwayat pembersihan terakhir (waktu, mode hapus, jumlah item berhasil, ukuran ruang yang dilegakan, dan jumlah item yang dilewati).

Setiap penulisan ke disk menggunakan pola tulis ke `.tmp` di direktori yang sama diikuti `std::fs::rename` agar file konfigurasi tidak pernah rusak (*corrupt*) apabila laptop mati mendadak.

## 7. Strategi Pengujian & Pengemasan

### 7.1 Pengujian Otomatis
- **Unit Test Klasifikasi & Keamanan (Rust):** Menguji matriks aturan terhadap struktur folder tiruan (`tempfile::TempDir`), memastikan path sistem selalu `Locked`, folder ber-`.exe` tanpa Registry di `Downloads` selalu `CheckFirst`, dan folder OneDrive tiruan tidak pernah ditandai `SafeToDelete`.
- **Unit Test Pipa Duplikat (Rust):** Menguji file berukuran sama dengan isi berbeda di tengah file (memastikan Tahap 2 lolos tetapi Tahap 3 memisahkan keduanya sehingga tidak terjadi *false-positive*), serta menguji penolakan penghapusan seluruh anggota grup.
- **Unit Test Penjelajah NTFS (Rust):** Membuat directory junction Windows tiruan dan memastikan `walker.rs` tidak terjebak loop rekursif.
- **Tes Antarmuka & Aksesibilitas (TypeScript/Vitest):** Menguji navigasi papan ketik, sinkronisasi seleksi lintas tab dengan modal konfirmasi, serta pemenuhan *UI states* (*empty*, *scanning*, *error*).

### 7.2 Pengemasan Distribusi Windows
- Menggunakan pembungkus resmi Tauri v2 (`NSIS` `.exe` setup dan `.msi`) dengan opsi `webviewInstallMode: "downloadBootstrapper"` sehingga installer Selaruang tetap berukuran sangat kecil (sekitar 5 hingga 10 MB) dan otomatis memasang *WebView2* pada PC Windows 10 lama bila belum tersedia.
