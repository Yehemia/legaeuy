# Spesifikasi Matriks Klasifikasi & Keamanan File: LegaEuy

Versi Dokumen: 1.2
Tanggal: 2026-12-20
Status: Spesifikasi Acuan Mesin Klasifikasi (`src-tauri/src/classifier/` & `src-tauri/src/scanner/folder_tree.rs`)

## 1. Prinsip Dasar Keamanan

LegaEuy bekerja dengan prinsip **ragu berarti jangan klaim aman**. Sebuah file atau folder hanya boleh menerima status `Aman Dihapus` (`safeToDelete`) apabila memenuhi syarat deterministik yang tertulis di dokumen ini. Setiap keraguan, metadata yang tidak lengkap, atau lokasi yang menyangkut sinkronisasi cloud otomatis menjatuhkan item ke status `Cek Dulu` (`checkFirst`) atau `Dikunci` (`locked`).

## 2. Urutan Prioritas Evaluasi (Strict Precedence)

Setiap kandidat dievaluasi secara berurutan dari tingkat paling ketat (Nomor 1) ke tingkat paling umum (Nomor 7). Aturan pada nomor lebih kecil selalu mengalahkan aturan di bawahnya:

1. **Prioritas 1:** Daftar Kunci Absolut Sistem Operasi (`SR-SYS-*`) -> menghasilkan `Locked`.
2. **Prioritas 2:** Aplikasi Aktif Terdaftar di Win32 Registry / MSIX (`SR-APP-*`) -> menghasilkan `Locked`.
3. **Prioritas 3:** Aturan Folder Sinkronisasi Cloud / OneDrive (`SR-CLD-*`) -> *cloud-only* dilewati; file lokal di dalam folder cloud menghasilkan `CheckFirst` (mengalahkan status duplikat maupun mentahan).
4. **Prioritas 4:** Daftar Putih (*Allowlist*) File Sampah & Cache Murni (`SR-JNK-*`) -> menghasilkan `SafeToDelete`.
5. **Prioritas 5:** Pemeriksaan Kontekstual `Downloads` & Folder Sisa `Program Files` (`SR-DL-*`, `SR-ORP-*`) -> menghasilkan `SafeToDelete` atau `CheckFirst`.
6. **Prioritas 6:** Salinan Ekstra File Duplikat Lokal (`SR-DUP-*`) -> menghasilkan `SafeToDelete` (dengan 1 salinan asli dipertahankan).
7. **Prioritas 7:** Jaring Pengaman Default (`SR-FALLBACK`) -> menghasilkan `CheckFirst`.

## 3. Daftar Kunci Absolut Sistem (`SR-SYS-*`)

Seluruh path di bawah ini dikunci mutlak (`Locked`) baik dari pencentangan antarmuka maupun eksekusi backend Rust, serta dikecualikan dari pencari duplikat:

| Kode Aturan | Pola Lokasi / File (Case-Insensitive) | Alasan Penguncian |
|---|---|---|
| `SR-SYS-WIN` | `C:\Windows\**` (kecuali sub-target temp resmi yang diizinkan di bagian 5 bila memiliki izin akses) | Komponen inti sistem operasi Windows, driver, dan pustaka sistem (`.dll`, `.sys`). |
| `SR-SYS-BOOT` | `<Drive>:\Boot\**`, `<Drive>:\Recovery\**`, `<Drive>:\EFI\**`, `bootmgr` | Data pemulihan dan pemuat awal (*bootloader*) komputer. |
| `SR-SYS-VOL` | `<Drive>:\System Volume Information\**`, `<Drive>:\$Recycle.Bin\**`, `<Drive>:\Config.Msi\**` | Struktur metadata NTFS, titik pemulihan sistem (*System Restore*), dan wadah Recycle Bin. |
| `SR-SYS-MEM` | `<Drive>:\pagefile.sys`, `<Drive>:\hiberfil.sys`, `<Drive>:\swapfile.sys`, `<Drive>:\DumpStack.log.tmp` | File memori virtual dan hibernasi aktif yang dikelola langsung oleh kernel Windows. |
| `SR-SYS-MSFT` | `C:\ProgramData\Microsoft\**`, `C:\Program Files\WindowsApps\**`, `%LocalAppData%\Microsoft\Windows\**` (di luar subfolder cache eksplisit bagian 5) | Layanan sistem Windows Defender, paket aplikasi Microsoft Store, dan konfigurasi profil pengguna Windows. |

## 4. Aturan Aplikasi Aktif & Data Aplikasi (`SR-APP-*`)

| Kode Aturan | Kondisi Deteksi | Hasil Status | Perilaku Antarmuka |
|---|---|---|---|
| `SR-APP-WIN32` | Folder di `Program Files`, `Program Files (x86)`, atau lokasi kustom yang cocok dengan `InstallLocation` aplikasi aktif di Registry `Uninstall` (atau induk dari path `DisplayIcon` / `UninstallString`). | `Locked` | Checkbox nonaktif; menampilkan nama resmi aplikasi dan tombol **Buka Pengaturan Uninstall Windows**. |
| `SR-APP-MSIX` | Folder instalasi atau kontainer data `%LocalAppData%\Packages\<PackageFamilyName>` milik paket MSIX/Store aktif (kecuali subfolder `AC\INetCache`, `TempState`, atau cache WebView sempit `MSTeams_8wekyb3d8bbwe\LocalCache\Microsoft\MSTeams\EBWebView\Default\Cache\Cache_Data` yang masuk daftar putih). | `Locked` | Checkbox nonaktif; menjelaskan bahwa folder dimiliki aplikasi Microsoft Store yang masih aktif. |
| `SR-APP-EXE-PF` | Folder di dalam `Program Files`, `Program Files (x86)`, atau folder aplikasi per-pengguna `%LocalAppData%\Programs` yang tidak tercatat jelas di `InstallLocation` Registry, **tetapi masih mengandung file `.exe`, `.sys`, atau `.com`** (atau proses aktif di dalamnya). | `Locked` | Checkbox nonaktif demi mencegah penghapusan program yang pemasangannya tidak menulis `InstallLocation` standar atau terpasang per-pengguna. |
| `SR-APP-APPDATA` | Folder berukuran besar di dalam `%APPDATA%` atau `%LocalAppData%` di luar daftar putih bagian 5 dan di luar root murni sampah (`is_pure_junk_root_dir`, misal `Temp`, `CrashDumps`, shader cache, dan cache dev). | `CheckFirst` | Tidak pernah ditandai `Aman Dihapus` otomatis agar database lokal (`.db`, `.sqlite`) dan sesi login tidak hilang. |
| `SR-TREE-CONTAINS-LOCKED` | Folder pada **Peta Folder** (`FolderTreeStore`) yang tidak terkunci langsung, tetapi memuat minimal satu turunan bertanda `is_self_locked` atau `contains_locked_descendant` (propagasi *bottom-up*). | `Locked` | Penghapusan utuh folder induk dikunci di UI dan backend (`cleaner/mod.rs`); pengguna tetap dapat membuka folder tersebut untuk meninjau sub-item yang aman dibersihkan secara terpisah. |

## 5. Daftar Putih File Sampah & Perlindungan Login (`SR-JNK-*`)

Di dalam area `AppData`, profil pengguna, dan sistem, status `SafeToDelete` pada kategori **File Sampah** hanya boleh menyentuh path daftar putih di bawah ini. Seluruh rule `SR-JNK-*` kecuali `SR-JNK-DEV-*` memiliki `default_checked = true`; khusus `SR-JNK-DEV-*` memiliki `default_checked = false` agar tidak mengganggu proyek aktif pengguna tanpa persetujuan eksplisit:

| Kode Aturan | Target Folder yang Diizinkan (`Allowlist`) | Proses Terkait (`associatedProcess`) | File / Folder yang DILARANG KERAS Disentuh |
|---|---|---|---|
| `SR-JNK-TEMP` | `%TEMP%\*` (file/subfolder yang tidak sedang dikunci handle aktif dan berumur > 1 jam sejak modifikasi terakhir agar tidak mengganggu instalasi yang sedang berjalan) | Tidak ada (lewati per item yang sedang dipakai) | File yang baru dibuat < 1 jam terakhir oleh aplikasi aktif |
| `SR-JNK-CHROME` | `%LocalAppData%\Google\Chrome\User Data\<Profile>\Cache\Cache_Data`, `Code Cache`, `GPUCache`, `Service Worker\CacheStorage` | `chrome.exe` | `Cookies`, `Network\Cookies`, `Login Data`, `Web Data`, `Bookmarks`, `History`, `Local Storage`, `IndexedDB`, `Sessions`, `Extensions` |
| `SR-JNK-EDGE` | `%LocalAppData%\Microsoft\Edge\User Data\<Profile>\Cache\Cache_Data`, `Code Cache`, `GPUCache`, `Service Worker\CacheStorage` | `msedge.exe` | Seluruh file sesi, `Cookies`, `Login Data`, `Bookmarks`, `Local Storage`, `IndexedDB` |
| `SR-JNK-BRAVE` | `%LocalAppData%\BraveSoftware\Brave-Browser\User Data\<Profile>\Cache\Cache_Data`, `Code Cache`, `GPUCache` | `brave.exe` | Seluruh file sesi, `Cookies`, `Login Data`, dompet Brave, `Local Storage` |
| `SR-JNK-VIVALDI` | `%LocalAppData%\Vivaldi\User Data\<Profile>\Cache\Cache_Data`, `Code Cache`, `GPUCache`, `Service Worker\CacheStorage` | `vivaldi.exe` | Seluruh file sesi, `Cookies`, `Login Data`, `Bookmarks`, `Local Storage`, `IndexedDB` |
| `SR-JNK-OPERA` | `%LocalAppData%\Opera Software\Opera Stable` dan `Opera GX Stable` (baik langsung maupun `<Profile>`): `Cache\Cache_Data`, `Code Cache`, `GPUCache`, `Service Worker\CacheStorage` | `opera.exe` | Seluruh file sesi, `Cookies`, `Login Data`, `Bookmarks`, `Local Storage`, `IndexedDB` |
| `SR-JNK-FIREFOX` | `%LocalAppData%\Mozilla\Firefox\Profiles\<Profile>\cache2`, `startupCache`, `shader-cache` *(Perhatikan: berada di `AppData\Local`, bukan `AppData\Roaming`!)* | `firefox.exe` | Seluruh isi `%APPDATA%\Mozilla\Firefox\Profiles\*` (`cookies.sqlite`, `logins.json`, `key4.db`, `places.sqlite`, `storage`) |
| `SR-JNK-APP-DISCORD` | `%APPDATA%\discord\Cache\Cache_Data`, `Code Cache`, `GPUCache` | `Discord.exe` | `Local Storage`, `Session Storage`, token login, pengaturan akun Discord |
| `SR-JNK-APP-SPOTIFY` | `%LocalAppData%\Spotify\Data`, `%LocalAppData%\Spotify\Storage` | `Spotify.exe` | `prefs`, `Users`, dan folder profil akun di `%APPDATA%\Spotify` |
| `SR-JNK-APP-VSCODE` | `%APPDATA%\Code\Cache\Cache_Data`, `CachedData`, `GPUCache`, `CachedExtensionVSIXs` | `Code.exe` | `User\settings.json`, `User\globalStorage`, `User\workspaceStorage`, ekstensi terpasang |
| `SR-JNK-APP-STEAM` | `%LocalAppData%\Steam\htmlcache\Cache\Cache_Data`, `Code Cache`, `GPUCache` | `steam.exe` | Data game, file `config`, `userdata`, dan sesi login Steam |
| `SR-JNK-APP-TEAMS` | Teams Baru (MSIX): `%LocalAppData%\Packages\MSTeams_8wekyb3d8bbwe\LocalCache\Microsoft\MSTeams\EBWebView\Default\Cache\Cache_Data`; Teams Klasik: `%APPDATA%\Microsoft\Teams\Cache\Cache_Data`, `Code Cache`, `GPUCache` | `ms-teams.exe` (MSIX) / `Teams.exe` (Klasik) | Database chat lokal, token sesi akun, pengaturan rapat, dan isi lain kontainer `LocalCache` |
| `SR-JNK-MSIX-CACHE` | `%LocalAppData%\Packages\<PackageFamilyName>\AC\INetCache`, `TempState` | Tidak ada | `LocalState`, `RoamingState`, `Settings`, dan isi lain di dalam `LocalCache` di luar subpath eksplisit di atas |
| `SR-JNK-CRASHDUMP` | `%LocalAppData%\CrashDumps\*` (dipaketkan per anak langsung) | Tidak ada | Folder induk di luar `%LocalAppData%\CrashDumps` |
| `SR-JNK-DXCACHE` | `%LocalAppData%\D3DSCache\*`, `%LocalAppData%\NVIDIA\DXCache\*`, `%LocalAppData%\AMD\DxCache\*` (dipaketkan per anak langsung yang tidak terkunci) | Tidak ada | Konfigurasi profil kartu grafis di luar cache shader |
| `SR-JNK-DEV-NPM` | `%LocalAppData%\npm-cache\*`, `%APPDATA%\npm-cache\*` *(default tidak tercentang)* | Tidak ada | Folder proyek `node_modules`, `package.json`, `package-lock.json` |
| `SR-JNK-DEV-PNPM` | `%LocalAppData%\pnpm-store\*`, `%LocalAppData%\pnpm\store\*` *(default tidak tercentang)* | Tidak ada | Folder proyek `node_modules`, `pnpm-lock.yaml` |
| `SR-JNK-DEV-YARN` | `%LocalAppData%\Yarn\Cache\*` *(default tidak tercentang)* | Tidak ada | Konfigurasi Yarn dan folder proyek pengguna |
| `SR-JNK-DEV-PIP` | `%LocalAppData%\pip\Cache\*` *(default tidak tercentang)* | Tidak ada | Lingkungan virtual proyek (`.venv`) dan kode sumber Python |
| `SR-JNK-DEV-CARGO` | `%USERPROFILE%\.cargo\registry\cache\*`, `%USERPROFILE%\.cargo\registry\src\*` *(default tidak tercentang)* | Tidak ada | Binary terpasang di `.cargo\bin`, indeks, maupun `Cargo.lock` proyek |
| `SR-JNK-DEV-GRADLE` | `%USERPROFILE%\.gradle\caches\*` *(default tidak tercentang)* | Tidak ada | `gradle.properties`, keystore penandatanganan aplikasi, dan kode proyek |
| `SR-JNK-DEV-NUGET` | `%USERPROFILE%\.nuget\packages\*`, `%LocalAppData%\NuGet\v3-cache\*` *(default tidak tercentang)* | Tidak ada | Konfigurasi `NuGet.Config` dan file solusi `.sln` / `.csproj` |

## 6. Aturan Kontekstual `Downloads` dan Sisa Aplikasi (`SR-DL-*`, `SR-ORP-*`)

| Kode Aturan | Lokasi & Syarat Deteksi Ketat | Hasil Status |
|---|---|---|
| `SR-DL-INST-INSTALLED` | File `.exe` atau `.msi` di dalam `Downloads` yang: (1) memiliki metadata installer atau struktur paket MSI, (2) `ProductName` + `CompanyName` cocok dengan aplikasi yang sudah terdaftar aktif di Registry Windows, dan (3) tidak sedang berjalan sebagai proses aktif. | `SafeToDelete` |
| `SR-DL-INST-UNINSTALLED` | File `.exe` atau `.msi` di dalam `Downloads` yang aplikasinya **belum/tidak** ditemukan pada daftar aplikasi terpasang di Windows. | `CheckFirst` |
| `SR-DL-ARCHIVE-EXTRACTED` | File arsip `.zip`, `.7z`, atau `.rar` di dalam `Downloads` yang memiliki direktori bernama sama persis (tanpa ekstensi arsip) di folder `Downloads` yang sama, dan direktori tersebut tidak kosong. | `SafeToDelete` |
| `SR-DL-ARCHIVE-ONLY` | File arsip `.zip`, `.7z`, `.rar`, atau `.iso` yang belum memiliki folder hasil ekstrak bersebelahan. | `CheckFirst` |
| `SR-DL-PORTABLE` | Subfolder di dalam `Downloads` (atau folder pengguna) yang mengandung minimal satu file `.exe` dan tidak terdaftar di Registry Windows (kemungkinan aplikasi atau game *portable*). | `CheckFirst` |
| `SR-ORP-PROGFILES` | Subfolder langsung di `Program Files` atau `Program Files (x86)` yang: (1) tidak cocok dengan aplikasi aktif mana pun di Registry, (2) bukan folder bawaan Windows (`Common Files`, `Windows Defender`, `Windows NT`, `Internet Explorer`, `ModifiableWindowsApps`), (3) tidak sedang dibuka proses mana pun, dan (4) **sama sekali tidak mengandung file `.exe`, `.sys`, atau `.com`** (hanya menyisakan log, cache, atau folder kosong bekas uninstall). | `SafeToDelete` *(dengan penanda `requiresAdminToClean = true`)* |

## 7. Aturan Cloud Sync (`SR-CLD-*`), Duplikat (`SR-DUP-*`), dan Peta Folder (`SR-DEV-*`)

| Kode Aturan | Kondisi | Perlakuan Sistem |
|---|---|---|
| `SR-CLD-PLACEHOLDER` | File memiliki bendera atribut `FILE_ATTRIBUTE_OFFLINE`, `FILE_ATTRIBUTE_RECALL_ON_OPEN`, atau `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`. | Dilewati sepenuhnya dari pembacaan isi file agar OneDrive tidak mengunduh file ke laptop yang penuh. |
| `SR-CLD-LOCAL` | File fisik berada di bawah jalur root `%OneDrive%`, `%OneDriveConsumer%`, atau `%OneDriveCommercial%`. | Selalu berstatus `CheckFirst` (`isCloudSynced = true`), termasuk jika terdeteksi memiliki salinan duplikat. |
| `SR-DUP-ORIGINAL` | Satu anggota terpilih utama (`keptItemId`) pada setiap grup duplikat `BLAKE3` identik. | Dipertahankan otomatis; tidak tercentang dan dijaga agar grup tidak bisa dihapus 100%. |
| `SR-DUP-EXTRA` | Salinan ekstra pada grup duplikat identik yang berada di penyimpanan lokal non-cloud. | `SafeToDelete` (tidak tercentang otomatis seusai scan sesuai keputusan Opsi A, siap dipilih pengguna). |
| `SR-DEV-GIT` | Folder `.git` yang diringkas sebagai satu entri artefak pengembangan di **Peta Folder** (`FolderTreeStore`). | `CheckFirst` (menyimpan seluruh riwayat commit dan cabang repositori Git; tidak dipecah ke daftar duplikat). |
| `SR-DEV-ARTIFACT` | Folder artefak pengembangan (`node_modules`, `.venv`, `target`, `.cargo`, `.rustup`, `.gradle`, `.nuget`, `__pycache__`) di **Peta Folder**. | `CheckFirst` (ukuran fisik dan jumlah berkas diringkas akurat dalam ukuran folder induk tanpa membanjiri tab *File Duplikat*). |

Daftar pengecualian pengguna (`excludedPaths`) diterapkan sebelum evaluasi aturan di atas pada tahap pemindaian (path langsung dilewati) dan ditegakkan ulang pada Gate 2 di `cleaner/mod.rs` (`SkipReasonCode::ExcludedByUser`), termasuk menolak penghapusan folder induk yang memuat path pengecualian pengguna.

## 8. Standar Bahasa Penjelasan di Panel Keamanan

Seluruh teks yang ditampilkan di Panel Keamanan wajib mengikuti kaidah bahasa yang lugas, jujur, tanpa kata klise pemasaran, dan tanpa tanda baca *em dash*:

1. **Contoh untuk `SR-APP-WIN32` (`Locked`):**
   - Ringkasan: *"Bagian dari aplikasi aktif [Nama Aplikasi]."*
   - Detail: *"Folder ini digunakan oleh [Nama Aplikasi] yang masih terpasang di Windows. Penghapusan manual dikunci supaya program tidak gagal dibuka. Jika aplikasi ini sudah jarang kamu pakai, gunakan tombol Buka Pengaturan Uninstall Windows di bawah."*
2. **Contoh untuk `SR-DL-INST-INSTALLED` (`SafeToDelete`):**
   - Ringkasan: *"File mentahan installer untuk aplikasi yang sudah terpasang."*
   - Detail: *"Program [Nama Aplikasi] sudah terinstal di laptopmu. Menghapus file installer di folder Downloads ini hanya membuang berkas pemasangnya dan tidak mengganggu aplikasi yang sudah terpasang."*
3. **Contoh untuk `SR-DL-PORTABLE` (`CheckFirst`):**
   - Ringkasan: *"Folder ini berisi program yang mungkin dijalankan langsung tanpa instalasi."*
   - Detail: *"Ditemukan berkas aplikasi (.exe) di dalam folder ini yang tidak tercatat di daftar instalasi Windows. Pastikan program atau game portable di dalamnya sudah tidak kamu perlukan sebelum menghapus."*
4. **Contoh untuk `SR-CLD-LOCAL` (`CheckFirst`):**
   - Ringkasan: *"Berada di dalam folder yang tersinkron ke OneDrive."*
   - Detail: *"Menghapus berkas ini dari laptop juga dapat menghapusnya dari penyimpanan OneDrive milikmu saat tersambung ke internet. Periksa kembali sebelum melanjutkan."*
