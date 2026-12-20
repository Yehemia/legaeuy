# Desain Fitur: Perluasan Cache Aman, Inspeksi AppData, & Peta Folder (Treemap + Drill-Down)

Tanggal: 2026-12-20
Status: Disetujui
Target Rilis: LegaEuy v1.0.0 (Rilis Publik GitHub, Tahap 1 dari 3)
Audiens Utama: Mahasiswa Windows (pengguna umum dan teknik/IT dengan SSD 256-512 GB)

## 1. Tujuan & Alasan (Intent & Why)

LegaEuy akan dipublikasikan ke GitHub sebagai aplikasi Windows `v1.0.0` yang dapat diunduh dan dipakai secara luas, dengan fokus audiens awal **mahasiswa**. Di lapangan, laptop mahasiswa cepat kehabisan ruang penyimpanan karena tiga hal yang belum tertutup penuh di implementasi saat ini:

1. **Cache aplikasi harian dan paket developer yang membengkak:** Selain 4 browser utama dan `%TEMP%`, mahasiswa banyak memakai browser tambahan (Opera, Opera GX, Vivaldi), aplikasi harian (Discord, Spotify, VS Code, Steam, Microsoft Teams), serta perkakas kuliah IT (`npm`, `pnpm`, `yarn`, `pip`, `cargo`, `Gradle`, `NuGet`) yang diam-diam menumpuk beberapa hingga puluhan GB.
2. **Folder besar di `AppData` tidak muncul saat Scan Cepat:** Aturan `SR-APP-APPDATA` sudah tersedia di mesin klasifikasi, namun `Quick Scan` belum memeriksa subfolder besar di `%LocalAppData%` maupun `%APPDATA%`.
3. **Blind spot "folder besar berisi ribuan file kecil":** Saat ini daftar *File Besar & Aplikasi* hanya menampilkan file tunggal `>= 100 MB` plus folder tingkat atas di `Downloads` dan `Program Files`. Folder berisi ribuan file kecil (misalnya proyek lama dengan `node_modules` / `.venv` / `target`, dataset, atau tumpukan materi kuliah) tidak tampak sehingga pengguna bingung mengapa kapasitas drive tetap merah.

Tahap 1 ini menutup ketiga celah tersebut sekaligus tetap mematuhi seluruh invarian keamanan data di `AGENTS.md` dan `docs/SAFETY-RULES.md`.

## 2. Goals, Non-Goals, & Anti-Goals

### Goals
- Memperluas allowlist **File Sampah** (`SR-JNK-*`) untuk browser populer tambahan, cache murni aplikasi harian mahasiswa (lengkap dengan perlindungan proses aktif), cache Windows aman (`CrashDumps`, `AC\INetCache` & `TempState` MSIX), serta cache developer (`SR-JNK-DEV-*`) tanpa menyentuh sesi login/cookie/database.
- Menampilkan folder besar (`>= minLargeFileBytes`) di `%LocalAppData%` dan `%APPDATA%` saat Scan Cepat maupun Scan Mendalam drive OS sebagai item `Cek Dulu` (`SR-APP-APPDATA`) di tab *File Besar & Aplikasi*, sambil tetap mengunci aplikasi aktif per-pengguna di `%LocalAppData%\Programs`.
- Menghadirkan tab utama baru **Peta Folder** (*Folder Drill-Down*) dengan kombinasi **Split Visual Treemap + Unified Ledger**, sehingga pengguna dapat langsung melihat proporsi folder terbesar, masuk ke subfolder level demi level, membaca penjelasan di Panel Keamanan, dan memilih file/folder untuk dibersihkan langsung.
- Menghitung ukuran folder internal developer (`node_modules`, `.venv`, `target`, `.git`, `.cargo`, `.gradle`, `.nuget`, `__pycache__`) secara akurat ke dalam total ukuran folder di Peta Folder, tanpa memasukkannya ke pipa pencari duplikat BLAKE3.

### Non-Goals (Bukan Cakupan Tahap 1 Ini)
- Daftar pengecualian permanen (*ignore list / whitelist*) dan rincian item pada halaman Riwayat (masuk ke Tahap 2).
- Deteksi kecepatan HDD vs SSD untuk penyesuaian worker hash, konfigurasi versi `1.0.0`, serta pipeline CI/CD GitHub Releases (masuk ke Tahap 3).
- Pembersihan Recycle Bin Windows, Windows Update (`SoftwareDistribution`), atau pembersih Registry.
- Penghapusan otomatis folder proyek (`node_modules` / `.venv` / `target`) ke kategori *File Sampah*; folder proyek tetap ditinjau oleh pengguna lewat Peta Folder.

### Anti-Goals (Kegagalan Meski Kode Berjalan)
- **Ter-logout dari aplikasi atau browser:** Tidak boleh satu pun aturan cache baru menyentuh `Cookies`, `Login Data`, `Local Storage`, `IndexedDB`, `Sessions`, database chat lokal, konfigurasi akun, atau `%APPDATA%\Mozilla\Firefox`.
- **Cache developer terhapus tanpa sadar:** Mahasiswa IT yang langsung menekan tombol bersihkan setelah Scan Cepat tidak boleh kehilangan cache `npm`/`pip`/`cargo`/`Gradle`/`NuGet` secara diam-diam.
- **Menghapus folder induk yang di dalamnya ada file sistem atau aplikasi aktif:** Di Peta Folder, pengguna tidak pernah boleh bisa mencentang atau menghapus folder induk yang memuat turunan berstatus `Dikunci` (`SR-SYS-*`, `SR-APP-WIN32`, `SR-APP-MSIX`, `SR-APP-EXE-PF`).
- **UI macet atau meledak memorinya saat scan drive penuh:** Tidak mengirim seluruh ratusan ribu node pohon sekaligus lewat satu payload IPC ke WebView2, dan tidak membuat kotak treemap mikro yang tak terbaca.

## 3. Batasan Teknis & Desain (Constraints)

1. **Invarian Keamanan `AGENTS.md`:** Semua target baru pada `SR-JNK-*` wajib berupa *strict allowlist* deterministik; item meragukan jatuh ke `CheckFirst` atau `Locked`; `walker.rs` tetap melarang mengikuti NTFS junction/reparse point dan tetap melewati file *cloud-only* OneDrive.
2. **Sistem Desain `DESIGN.md`:** Mematuhi material matte solid *Tactile Mineral & Warm Paper Workbench* (0% `backdrop-filter: blur`), kontras WCAG AA minimal 4.5:1 untuk teks dan 3:1 untuk komponen non-teks di kedua tema (`darkLiquidGlass` dan `cleanAiryLight`), font lokal `Figtree` + `tabular-nums`, tanpa karakter *em dash* (`R-02`), serta responsif 4 tahap hingga ukuran jendela minimum `560 x 480 px`.
3. **Aksesibilitas (`R-26`, `R-32`):** Semua kotak treemap dan baris ledger wajib menggunakan kontrol HTML semantik (`<button type="button">`, `<input type="checkbox">`), dapat dinavigasi dengan papan ketik, dan tidak bergantung pada warna saja.

## 4. Pendekatan yang Dipertimbangkan (Approaches)

Untuk menghadirkan fitur **Peta Folder (*Folder Drill-Down*)**, dipertimbangkan tiga pendekatan:

1. **Pendekatan A: Tab Khusus "Peta Folder" dengan Ledger Proporsional + Breadcrumb**
   - Menambah tab baru di rail kiri dengan breadcrumb di atas dan *Unified Ledger* berbilah proporsi horizontal di bawah.
   - *Trade-off:* Paling ringan dan seragam dengan tampilan lain, sangat kuat di layar kecil/Windows Snap, namun tidak memberikan gambaran visual luas kotak proporsional secara instan.
2. **Pendekatan B: Tab Khusus "Peta Folder" dengan Split Visual Treemap + Ledger (Dipilih)**
   - Menambah tab baru di rail kiri yang menggabungkan **Visual Treemap** (kotak-kotak proporsional ala WizTree) di bagian atas dengan **Unified Ledger** di bagian bawah, terhubung ke Panel Keamanan di kanan.
   - *Trade-off:* Memberikan dampak visual instan untuk menemukan folder raksasa dan kuat untuk tampilan produk publik di GitHub, dengan risiko area daftar menyempit pada layar kecil/Windows Snap serta kompleksitas label kotak kecil.
3. **Pendekatan C: Saklar Mode di Dalam Tab "File Besar & Aplikasi"**
   - Tidak menambah tab baru; memakai saklar `[ Daftar Temuan ] | [ Jelajah Folder ]` di toolbar atas *File Besar & Aplikasi*.
   - *Trade-off:* Menjaga rail kiri tetap 4 tab, namun menyembunyikan fitur utama Peta Folder dari pengguna baru dan mencampur dua model mental yang berbeda.

**Keputusan Pengguna:** Memilih **Pendekatan B** karena proporsi visual treemap memudahkan mahasiswa menangkap penyebab disk penuh dalam sekejap dan memperkuat daya tarik aplikasi saat dirilis ke GitHub. Untuk mengatasi *trade-off* layar sempit dan teks kotak terpotong pada Pendekatan B, desain ini menerapkan tiga mitigasi wajib:
- Pembatasan kotak treemap maksimal **12 ubin terbesar** + 1 ubin gabungan **"Lainnya"** untuk sisa item kecil.
- Tombol cepat **Sembunyikan / Tampilkan Peta** di bilah breadcrumb.
- Pelipatan otomatis panel treemap pada lebar layar Tahap 4 (`< 720 px`) dengan tombol buka manual agar daftar ledger tetap memiliki ruang gulir lega.

## 5. Rincian Desain

### 5.1 Perluasan Daftar Putih File Sampah & Cache (`SR-JNK-*`)

Seluruh target baru masuk ke `classifier/rules.rs` dan `scanner/junk.rs` dengan verifikasi ulang di `cleaner/mod.rs` (Gate 2 & Gate 4).

#### Kelompok 1: Browser Tambahan (`defaultChecked = true`, `SafeToDelete`)
Semua tetap menggunakan `associatedProcess` sehingga dilewati utuh bila browser sedang berjalan, dan tetap hanya menyentuh folder cache murni (`Cache\Cache_Data`, `Code Cache`, `GPUCache`, dan `Service Worker\CacheStorage` bila sesuai):
- `SR-JNK-OPERA`: `%LocalAppData%\Opera Software\Opera Stable` (`opera.exe`) dan `%LocalAppData%\Opera Software\Opera GX Stable` (`opera.exe`).
- `SR-JNK-VIVALDI`: `%LocalAppData%\Vivaldi\User Data\<Profile>` (`vivaldi.exe`).
- Browser lama tetap dipertahankan: Chrome (`SR-JNK-CHROME`), Edge (`SR-JNK-EDGE`), Brave (`SR-JNK-BRAVE`), Firefox `%LocalAppData%` (`SR-JNK-FIREFOX`).

#### Kelompok 2: Cache Murni Aplikasi Harian (`defaultChecked = true`, `SafeToDelete`)
- `SR-JNK-APP-DISCORD`: `%APPDATA%\discord\Cache\Cache_Data`, `Code Cache`, `GPUCache` (`Discord.exe`). Dilarang menyentuh `Local Storage`, `Session Storage`, `Network`, `settings.json`.
- `SR-JNK-APP-SPOTIFY`: `%LocalAppData%\Spotify\Data` dan `%LocalAppData%\Spotify\Storage` (`Spotify.exe`). Dilarang menyentuh `%APPDATA%\Spotify` (`prefs`, `Users`).
- `SR-JNK-APP-VSCODE`: `%APPDATA%\Code\Cache\Cache_Data`, `CachedData`, `GPUCache`, `CachedExtensionVSIXs` (`Code.exe`). Dilarang menyentuh `User\settings.json`, `User\globalStorage`, `User\workspaceStorage`.
- `SR-JNK-APP-STEAM`: `%LocalAppData%\Steam\htmlcache\Cache\Cache_Data`, `Code Cache`, `GPUCache` (`steam.exe`). Dilarang menyentuh folder instalasi game, `userdata`, atau `config`.
- `SR-JNK-APP-TEAMS`: `%LocalAppData%\Packages\MSTeams_8wekyb3d8bbwe\LocalCache\Microsoft\MSTeams\EBWebView\Default\Cache\Cache_Data` (`ms-teams.exe`) dan `%APPDATA%\Microsoft\Teams\Cache\Cache_Data`, `Code Cache`, `GPUCache` (`Teams.exe`). *(Keputusan teknis: jalur sempit `EBWebView\Default\Cache\Cache_Data` milik Teams baru ini mendapat pengecualian eksplisit dari kunci Prioritas 2 `SR-APP-MSIX` agar tidak terkunci sebagai folder aplikasi Store.)*

#### Kelompok 3: Cache Aman Windows & MSIX (`defaultChecked = true`, `SafeToDelete`)
- `SR-JNK-CRASHDUMP`: isi `%LocalAppData%\CrashDumps\*` (file `.dmp` bekas aplikasi crash).
- `SR-JNK-MSIX-CACHE`: subfolder `AC\INetCache` dan `TempState` di dalam `%LocalAppData%\Packages\<PackageFamilyName>`. *(Keputusan teknis: `is_msix_allowlisted_cache` di `classifier/rules.rs` diperketat agar hanya mengizinkan `AC\INetCache` dan `TempState`, bukan `LocalCache` menyeluruh yang bisa menyimpan data pengguna aplikasi Store.)*

#### Kelompok 4: Cache Developer / Package Manager (`defaultChecked = false`, `SafeToDelete`)
Semua item di kelompok ini berstatus `SafeToDelete` dengan **`defaultChecked = false`** dan penjelasan jujur bahwa paket akan diunduh ulang otomatis saat proyek kembali di-build. *(Keputusan teknis: tidak memakai Gate 4 `associatedProcess` seperti `node.exe` atau `java.exe` agar proses latar VS Code / daemon Gradle tidak membuat seluruh cache selalu dilewati; sebagai gantinya, pemindai mengemas tiap anak langsung di dalam folder cache developer sebagaimana `%TEMP%` dan `DXCache`, sehingga berkas `.lock` yang sedang terpakai dilewati bersih sebagai `FileInUse` tanpa menggagalkan sisa cache bergiga-giga.)*
- `SR-JNK-DEV-NPM`: `%LocalAppData%\npm-cache` (dan `%APPDATA%\npm-cache` jika ada).
- `SR-JNK-DEV-PNPM`: `%LocalAppData%\pnpm-store` dan `%LocalAppData%\pnpm\store`.
- `SR-JNK-DEV-YARN`: `%LocalAppData%\Yarn\Cache`.
- `SR-JNK-DEV-PIP`: `%LocalAppData%\pip\Cache`.
- `SR-JNK-DEV-CARGO`: `%USERPROFILE%\.cargo\registry\cache` dan `%USERPROFILE%\.cargo\registry\src` (tidak menyentuh `bin` atau `credentials.toml`).
- `SR-JNK-DEV-GRADLE`: `%USERPROFILE%\.gradle\caches` (tidak menyentuh `gradle.properties` atau `init.d`).
- `SR-JNK-DEV-NUGET`: `%USERPROFILE%\.nuget\packages` dan `%LocalAppData%\NuGet\v3-cache`.

#### Pembaruan Filter di `JunkView`
Filter jenis di tab *File Sampah* diperluas dan dipisahkan berdasarkan awalan `ruleCode` (bukan lagi mengandalkan `Boolean(item.associatedProcess)`):
- `Semua`
- `Cache Browser` (`SR-JNK-CHROME`, `SR-JNK-EDGE`, `SR-JNK-BRAVE`, `SR-JNK-FIREFOX`, `SR-JNK-OPERA`, `SR-JNK-VIVALDI`)
- `Cache Aplikasi` (`SR-JNK-APP-*`)
- `Cache Developer` (`SR-JNK-DEV-*`)
- `File Sementara & Sistem` (`SR-JNK-TEMP`, `SR-JNK-CRASHDUMP`, `SR-JNK-MSIX-CACHE`)
- `Cache GPU` (`SR-JNK-DXCACHE`)

Tombol **Pilih Semua Sampah Aman** di `JunkView` hanya mencentang item dengan `defaultChecked === true` (tidak otomatis mencentang Cache Developer), sementara tombol **Pilih Aman di Filter** memungkinkan pengguna yang sedang membuka tab *Cache Developer* untuk memilih semua cache developer dalam satu klik.

---

### 5.2 Inspeksi Folder Besar di `AppData` (`SR-APP-APPDATA`)

Pada `ScanMode::Quick` **dan** `ScanMode::DeepDrive` saat memindai drive sistem OS (`C:\`), `scanner/mod.rs` menjalankan langkah `inspect_appdata_dirs` yang memeriksa subfolder `%LocalAppData%` dan `%APPDATA%` *(keputusan teknis: dijalankan di kedua mode agar hasil *File Besar & Aplikasi* pada `DeepDrive C:\` tidak lebih sedikit daripada `Quick Scan`)*:
- **Penanganan folder wadah (*container*) secara aman *(keputusan teknis)*:**
  - Untuk `%LocalAppData%\Programs` (lokasi instalasi per-pengguna seperti VS Code, Python, Cursor): turun 1 level untuk mengklasifikasikan tiap folder aplikasi di dalamnya memakai `AppIndex` dan cek biner `.exe` sehingga aplikasi aktif tetap berstatus `Locked`, bukan terbuka sebagai `CheckFirst`.
  - Untuk `%LocalAppData%\Microsoft`: turun 1 level sambil melewati `%LocalAppData%\Microsoft\Windows` (terkunci `SR-SYS-MSFT`) agar saudara non-sistem yang besar tetap terklasifikasi tepat.
  - Melewati folder sistem terkunci (`%LocalAppData%\Packages`, `%LocalAppData%\Temp`), folder milik `LegaEuy` sendiri, serta folder akar cache murni `SR-JNK-*` (seperti `npm-cache`, `CrashDumps`, `D3DSCache`) agar tidak menduplikasi temuan tab *File Sampah*.
- Menghitung ukuran fisik folder secara aman (menghormati `cancel_token`, melewati reparse point dan cloud placeholder).
- Jika ukuran fisik `>= min_large_file_bytes`, folder dimasukkan ke `large_and_app_items` sesuai hasil klasifikasi (`Locked` untuk aplikasi aktif terdaftar, atau `CheckFirst` dengan `ruleCode = "SR-APP-APPDATA"`, `defaultChecked = false` untuk folder data aplikasi umum).

---

### 5.3 Arsitektur Backend Peta Folder (`FolderTreeStore`)

#### Pengumpulan Data, Kedalaman Pohon, & Area Sistem (Keputusan 1A)
- Saat `ScanMode::Quick`, `DeepDrive`, atau `CustomFolder` berjalan, backend membangun pohon folder ringan di memori (`FolderTreeStore`) yang disimpan di dalam `CachedScanSession`.
- **Akar Pohon (*Root Node*) & Cakupan Drill-Down:**
  - Pada `Quick`: akar pohon adalah simpul virtual `"Area Scan Cepat"` (`nodeId = "root"`). Folder pengguna (`Downloads`, `Documents`, `Desktop`, `Pictures`, `Videos`, `Music`) **dan** `AppData\Local` / `AppData\Roaming` (selain `Microsoft\Windows` & `Packages`) dipindai ke dalam pohon sehingga pengguna dapat *drill down* sampai dalam (misalnya `AppData > Local > Android > Sdk`). `Program Files` dan `Program Files (x86)` masuk sebagai simpul tingkat atas/subfolder aplikasi (`Locked` atau `SR-ORP-PROGFILES`) agar proporsi ukurannya terlihat tanpa memperlambat Scan Cepat. *(Keputusan teknis: menambahkan `Music` ke `quick_scan_user_roots` agar keenam folder standar pengguna Windows tercakup merata.)*
  - Pada `CustomFolder`: seluruh pohon di bawah folder target dipindai penuh (tetap melewati reparse point dan cloud placeholder).
  - Pada `DeepDrive` (khususnya drive sistem `C:\`): pohon dipindai penuh untuk seluruh area pengguna, `AppData`, `Program Files`, dan folder non-sistem. Area sistem terkunci berat (`C:\Windows`, `System Volume Information`, `Recovery`, `$Recycle.Bin`, `%LocalAppData%\Packages`) **tidak** ditelusuri isinya demi menghindari ratusan ribu *hardlink* `WinSxS` dan menjaga kecepatan scan; sebagai gantinya, level akar `C:\` menampilkan satu ubin ringkasan terkunci **"Area Sistem Windows & Terproteksi"** (`isSyntheticSummary = true`, `safetyLevel = "locked"`) yang ukurannya dihitung instan dari `drive.usedBytes.saturating_sub(totalScannedBytes)` sehingga total kapasitas Treemap selalu cocok dengan pemakaian nyata drive.
- **Penanganan Akurat Folder Developer (Pilihan A):**
  - `walker.rs` membedakan antara **mode penelusuran penuh** dan **folder dev berat** (`node_modules`, `.venv`, `target`, `.git`, `.cargo`, `.rustup`, `.gradle`, `.nuget`, `__pycache__`).
  - Saat bertemu salah satu folder dev tersebut, walker tetap menghitung ukuran fisik total dan jumlah berkas di dalamnya untuk dimasukkan ke agregasi ukuran `FolderTreeStore` (dan menandai node dengan `isDevArtifact = true` agar Panel Keamanan bisa memberi konteks ramah mahasiswa), tetapi **tidak** mengeluarkan ribuan file di dalamnya ke daftar kandidat duplikat `BLAKE3` maupun daftar file flat `LargeAndApps` (kecuali file tunggal besar bila tidak berada di dalam folder dev internal).
  - Dengan cara ini, ukuran folder proyek di Peta Folder akurat mendekati Properties Windows Explorer tanpa memperlambat pemindaian duplikat.

#### Propagasi Kunci Keamanan ke Induk & Proteksi Duplikat Ketat (Keputusan 2B)
- Setiap node direktori menyimpan bendera `contains_locked_descendant: bool`.
- Jika sebuah direktori sendiri berstatus `Locked` (misal `SR-SYS-*`, `SR-APP-WIN32`, `SR-APP-MSIX`, `SR-APP-EXE-PF`) ATAU memiliki minimal satu anak/turunan yang berstatus `Locked` (termasuk direktori yang di-skip karena termasuk daftar kunci absolut sistem seperti `C:\Windows`, `Program Files`, `ProgramData\Microsoft`, `WindowsApps`, `$Recycle.Bin`, `System Volume Information`), maka seluruh leluhurnya hingga akar ikut ditandai `contains_locked_descendant = true`.
- Node dengan `contains_locked_descendant = true` selalu dikembalikan dengan `safetyLevel = "locked"` (`ruleCode = "SR-TREE-CONTAINS-LOCKED"` jika bukan dirinya sendiri yang terkunci), checkbox nonaktif di UI, dan penjelasan:
  - Headline: *"Folder ini memuat file sistem atau aplikasi aktif di dalamnya."*
  - Detail: *"Penghapusan utuh dikunci agar aplikasi atau komponen Windows di dalamnya tidak rusak. Buka folder ini untuk meninjau sub-item yang aman dibersihkan secara terpisah."*
- **Validasi Ulang di `cleaner/mod.rs`:**
  - Gate 1 mendukung resolusi ID dari `items_by_id` maupun dari `folder_tree` pada sesi aktif.
  - Gate 2 menolak keras item dengan `safety_level == Locked`, path `SR-SYS-*`, `contains_locked_descendant == true`, `isSyntheticSummary == true`, ATAU folder mana pun yang menjadi leluhur dari jalur sistem/aplikasi aktif pada `ClassificationEnv` dan `AppIndex`.
  - **Gate 3 Ketat Berbasis Cakupan Path (Keputusan 2B):** Untuk setiap grup duplikat di sesi aktif, backend menghitung seluruh anggota grup yang terkena hapus baik secara langsung (terpilih lewat ID) maupun secara tidak langsung (berada di dalam direktori yang dipilih dari Peta Folder). Jika menghapus hanya satu subfolder (misal `dist/` hasil build) sementara salinan lain (`src/`) masih utuh, Gate 3 **tidak** memblokir. Namun jika kombinasi pilihan (baik dari satu folder induk penuh maupun gabungan lintas tab/folder) akan menghapus **100% anggota** sebuah grup duplikat, backend menolak kecuali `groupId` terkait sudah disetujui eksplisit lewat `allowDeleteAllDuplicateGroupIds`. Di sisi UI, `CleanupConfirmModal` menampilkan daftar grup duplikat yang terancam habis 100% beserta tombol konfirmasi eksplisit agar pengguna sadar penuh sebelum melanjutkan.
  - **Deduplikasi Nested Selection:** Jika pengguna memilih sebuah folder induk sekaligus satu atau lebih file/subfolder di dalamnya (termasuk lintas tab, misal file di *File Besar* dan folder induknya di *Peta Folder*), `cleaner/mod.rs` men-deduplikasi target anak sebelum mengeksekusi penghapusan sehingga tidak menimbulkan error palsu `NotFound`, serta menghitung ukuran yang dilegakan tanpa *double counting*.
  - **Sinkronisasi Pohon Pasca-Pembersihan:** Setelah `execute_cleanup` selesai, `ScanSessionCache::remove_deleted_items` juga memangkas node yang berhasil terhapus dari `FolderTreeStore` dan mengurangkan `size_bytes` serta `item_count` secara berantai ke semua leluhurnya.

#### Kontrak IPC Peta Folder (Lazy Loading)
- **`ScanResultPayload`** menambah ringkasan ringan:
  - `folderMapRoot: Option<FolderTreeRootSummary>` (`rootNodeId`, `rootLabel`, `rootPath`, `totalBytes`, `totalItems`, `isVirtualQuickRoot`).
- **Command baru `get_folder_children`:**
  - Argumen: `{ scanId: String, nodeId: String, offset?: usize, limit?: usize }` (default `limit = 200`, sudah terurut `sizeBytes` terbesar ke terkecil).
  - Nilai balik: `FolderChildrenPayload`:
    - `currentNode`: metadata node aktif (`nodeId`, `name`, `path`, `sizeBytes`, `itemCount`, `isVirtualRoot`)
    - `breadcrumbs`: daftar leluhur berurutan dari akar hingga node aktif (`nodeId`, `label`, `path`)
    - `children`: daftar `FolderMapEntry` (berisi `item: ScanItem` dengan `category: "folderMap"`, `nodeId`, `hasChildren`, `itemCount`, `sharePercent`, `containsLockedDescendant`, `isDevArtifact`)
    - `totalChildrenCount`: jumlah total anak (mendukung paginasi bila satu folder memiliki ribuan anak).
- **Kategori Seleksi (`FindingCategory`):**
  - *(Usulan desain)* Menambahkan varian `"folderMap"` pada `FindingCategory` (sehingga menjadi `"junk" | "duplicate" | "largeAndApps" | "folderMap"`). Alasan: di Panel Keamanan kanan dan Modal Konfirmasi Pembersihan, pengguna melihat rincian terpisah (misal *"Peta Folder: 2 item (4,2 GB)"*) sehingga selalu sadar penuh item mana yang dicentang dari Peta Folder.

---

### 5.4 Desain Antarmuka Peta Folder (`FolderMapView`)

1. **Navigasi Rail Kiri (`IconRail.tsx`):**
   - Menambahkan tab utama ke-5: **Peta Folder** (`shortLabel: "Peta"`) tepat di bawah *File Besar & Aplikasi*, memakai ikon vektor khusus pada `LegaEuyIcons.tsx`.
2. **Bilah Kontrol & Breadcrumb Atas:**
   - Breadcrumb interaktif (`D:\ > Kuliah > Skripsi-AI`) di dalam cekungan `--bg-well`, setiap segmen bisa diklik untuk langsung melompat naik ke level tersebut.
   - Tombol **Naik 1 Level** (juga dipicu lewat shortcut `Backspace` saat fokus bukan di input pencarian), total ukuran folder aktif (`tabular-nums`), tombol **Sembunyikan/Tampilkan Peta**, dan tombol sekunder **Pindai Drive Penuh** (membuka `ScanTargetDialog`) bila pengguna masih di hasil Scan Cepat dan ingin melacak drive utuh.
3. **Panel Visual Treemap (`TreemapPanel.tsx`):**
   - Menggunakan algoritma *squarified treemap* murni di frontend (tanpa library chart berat) yang merender maksimal **12 ubin terbesar** dari anak folder aktif + 1 ubin gabungan **"Lainnya (N item)"** jika masih ada sisa anak lebih kecil.
   - Warna ubin memakai palet spektrum matte teruji kontras (berbasis token `DESIGN.md`, baik pada tema gelap maupun tema terang, dengan indikator bentuk/lencana keamanan kecil pada ubin yang cukup luas agar tidak mengandalkan warna saja).
   - Interaksi ubin (semua berupa `<button type="button">`):
     - Klik tunggal = menyorot item, menyinkronkan sorotan di ledger bawah, dan memperbarui **Panel Keamanan** di kanan.
     - Klik ganda (atau `Enter` saat fokus di ubin folder) = *drill down* masuk ke dalam folder tersebut.
     - Klik ubin "Lainnya" = menggulir/memfokuskan ledger ke item di luar 12 besar.
   - Responsif: tinggi area treemap kompak (`180px` sampai `220px` pada desktop) sehingga daftar ledger di bawah tetap lega; otomatis terlipat pada lebar `< 720 px` dengan tombol "Tampilkan Peta" jika pengguna ingin membukanya.
4. **Unified Ledger di Bagian Bawah:**
   - Menggunakan pola `VirtualFileList` / lembar ledger yang sama dengan tab lain: kolom Checkbox (nonaktif bila `Dikunci`), Ikon Folder/File + Nama + jumlah item anak (atau label `Folder Proyek/Dev`), Bilah Proporsi `%` terhadap folder aktif, `SafetyBadge`, Ukuran (`tabular-nums`), dan tombol masuk folder (`>`) untuk direktori yang memiliki anak.
   - Mendukung pencarian nama (`Ctrl+F` pada level aktif) dan pengurutan (`Terbesar` / `Nama A-Z`).
   - Pemilihan induk + anak secara bersamaan dicegah menghitung ganda pada ringkasan `SelectionSummary` di `appStore.ts` (jika folder induk sudah tercentang, baris anak di dalam folder tersebut tampil dengan penanda "Termasuk dalam folder terpilih" agar tidak membingungkan pengguna).

## 6. Yang Diserahkan ke Implementer / Rencana Kerja (Left to Builder)

- Struktur arena internal spesifik di Rust (misal `Vec<FolderTreeNode>` berindeks `usize` + `HashMap<String, usize>` berdasarkan `node_id`) dan batas kedalaman / strategi pengelompokan memori bila suatu drive memiliki jutaan file kecil.
- Detail fungsi pembantu squarified treemap TypeScript (layout horizontal/vertical slice), transisi halus yang menghormati `prefers-reduced-motion`, dan desain SVG ikon `FolderMapIcon`.
- Struktur persis berkas unit test Rust (`classifier_tests.rs`, `scanner_tests.rs`, `cleaner_tests.rs`, `walker_tests.rs`) dan test UI Vitest (`ViewsAndModals.test.tsx`, `appStore.test.ts`), serta pembaruan dokumentasi acuan (`docs/SAFETY-RULES.md`, `docs/PRD.md`, `docs/TDD.md`) dan catatan belajar Rust di `learn/`.
