# Product Requirements Document (PRD): LegaEuy

Versi Dokumen: 1.2
Tanggal: 2026-12-20
Nama Produk: **LegaEuy**
Platform Target: Windows 10 (WebView2) & Windows 11 (x64)
Status: Disetujui sebagai Acuan Rilis v1.0.0

## 1. Gambaran Umum Produk

**LegaEuy** adalah aplikasi desktop pembersih ruang penyimpanan untuk Windows yang memadukan pembersihan file sampah, pencarian file duplikat identik, dan pemeriksaan file berukuran besar dengan penjelasan keamanan berbahasa awam.

Nama *LegaEuy* mencerminkan rasa lega saat ruang penyimpanan laptop yang tadinya sesak kembali longgar tanpa membuat pengguna cemas salah menghapus file penting milik aplikasi atau sistem.

## 2. Latar Belakang Masalah

Pengguna laptop Windows sering mengalami kapasitas Drive `C:` atau `D:` menyempit secara bertahap. Ketika pengguna membuka File Explorer untuk menghapus file besar secara manual, mereka menghadapi tiga hambatan nyata:

1. Folder `Downloads` menumpuk berbagai file `.exe`, `.msi`, `.zip`, serta folder hasil ekstrak yang sulit dibedakan antara mentahan installer bekas (yang aplikasinya sudah terpasang) dan aplikasi *portable* yang masih aktif dipakai.
2. Folder `Program Files`, `Program Files (x86)`, dan `AppData` menyimpan folder berukuran bergiga-giga dengan nama teknis. Pengguna takut menghapusnya karena khawatir merusak program penting, namun juga ragu apakah ada folder sisa dari aplikasi lama yang sebenarnya sudah pernah di-uninstall.
3. File dokumen, video, atau arsip yang terunduh berulang kali (`dokumen (1).pdf`) tersebar di berbagai folder dan memakan ruang ganda tanpa disadari.

Alat pembersih konvensional umumnya hanya menyajikan daftar path teknis atau langsung menyapu cache agresif hingga membuat akun browser pengguna ter-logout, sementara alat pemetaan disk tradisional hanya menampilkan ukuran blok tanpa memberi tahu apakah suatu file aman dihapus atau sedang dibutuhkan aplikasi.

## 3. Profil Pengguna Sasaran

| Profil Pengguna | Kondisi Sehari-hari | Kebutuhan Utama di LegaEuy |
|---|---|---|
| Pengguna Laptop Umum (Pelajar, Pekerja Kantor) | Kapasitas SSD 256 GB atau 512 GB cepat merah, kurang familier dengan struktur folder Windows | Penjelasan bahasa manusia untuk tiap temuan, penguncian otomatis pada aplikasi aktif, dan jaring pengaman *Recycle Bin* |
| Pengguna Aktif / Kreator / Mahasiswa Teknik | Sering mengunduh installer besar, arsip proyek, media video, dan menguji banyak software | *Scan Cepat* yang selesai dalam hitungan detik, deteksi duplikat akurat berbasis isi file, serta pelacakan folder sisa bekas uninstall |

## 4. Cakupan Rilis v1.0 dan Batasan Luar Cakupan

### Masuk Cakupan v1.1 (In-Scope)
- Pemindaian bertingkat: **Scan Cepat** pada titik langganan penuh (termasuk area `AppData` dan folder pengguna) serta **Scan Mendalam / Pilih Drive & Folder**.
- Pembersihan **File Sampah** berdasarkan daftar putih (*allowlist*) folder sementara, *CrashDumps*, cache shader GPU, cache browser (Chrome, Edge, Brave, Firefox, Opera, Vivaldi), cache aplikasi harian (Discord, Spotify, VS Code, Steam, Microsoft Teams), cache MSIX sempit, serta **Cache Developer** (`npm`, `pnpm`, `Yarn`, `pip`, `Cargo`, `Gradle`, `NuGet` yang tidak tercentang otomatis) dengan 6 tab filter di UI tanpa menyentuh sesi login atau *cookie*.
- Pencarian **File Duplikat** berdasarkan ukuran fisik dan kecocokan isi penuh (`BLAKE3`) dengan pengaman minimal satu salinan asli per grup.
- Pemeriksaan **File Besar & Aplikasi** dengan tiga status keamanan: `Aman Dihapus`, `Cek Dulu`, dan `Dikunci`, termasuk inspeksi direktori besar di `AppData` (`%LocalAppData%` dan `%APPDATA%`) serta penguncian aplikasi per-pengguna di `%LocalAppData%\Programs`.
- **Peta Folder** (*Folder Map*) interaktif berjenjang lengkap dengan **Peta Visual Folder** (*squarified treemap* yang dapat dilipat atau otomatis terlipat di viewport sempit `< 720px`), navigasi breadcrumb dan papan ketik (`Enter`/`Backspace`/panah), ringkasan artefak proyek dev (`node_modules`, `target`, `.venv`, `.git`), serta pembaruan ukuran seketika tanpa perlu scan ulang setelah item dihapus.
- **Panel Penjelasan Keamanan** di sisi kanan layar yang menerangkan asal-usul file, aplikasi pemiliknya, alasan status keamanan, serta pintasan ke *Uninstaller* resmi Windows untuk aplikasi aktif.
- Pilihan eksekusi penghapusan antara **Pindah ke Recycle Bin** (default) dan **Hapus Permanen**, dilengkapi ringkasan konfirmasi lintas kategori (termasuk kategori *Peta Folder* dan pagar pengaman penghapusan penuh grup duplikat) serta izin UAC Windows sesuai kebutuhan (*on-demand*) khusus untuk folder sisa di `Program Files`.
- Halaman **Riwayat Pembersihan** lokal dan **Pengaturan** (termasuk saklar Mode Gelap *Liquid Glass* dan Mode Terang, serta ambang batas ukuran file besar).

### Di Luar Cakupan v1.0 (Out-of-Scope)
- Proses pemantau yang berjalan terus di latar belakang (*system tray daemon*).
- Pembersih Windows Registry, pengelola aplikasi *startup*, pengoptimal RAM, atau pembaru driver.
- Penghapusan *cookies*, riwayat peramban, sandi tersimpan, atau sesi akun aplikasi.
- Pencarian kemiripan foto berbasis visual (*perceptual image similarity*); v1.0 fokus murni pada duplikat identik 100% agar tidak berisiko salah menghapus variasi foto pengguna.
- Versi macOS dan Linux.

## 5. Alur Perjalanan Pengguna (User Flows)

### 5.1 Alur Pembukaan Pertama dan Scan Cepat
1. Pengguna membuka LegaEuy tanpa gangguan jendela izin UAC Administrator.
2. Layar utama (*Ringkasan*) menampilkan kapasitas terpakai/tersisa pada Drive sistem saat ini serta status awal belum dipindai (*Empty State*) dengan tombol aksi utama **Jalankan Scan Cepat** dan tombol sekunder **Pilih Drive / Folder**.
3. Pengguna menekan **Jalankan Scan Cepat**.
4. Antarmuka menampilkan progres pemindaian *real-time* (area yang sedang diperiksa, jumlah item yang ditemukan, dan tombol **Batalkan Scan**).
5. Setelah selesai, ringkasan potensi ruang lega ditampilkan. Hanya item pada kategori **File Sampah** non-developer (cache browser, aplikasi harian, `%TEMP%`, `CrashDumps`, MSIX, dan GPU shader) yang tercentang otomatis; item **Cache Developer** (`SR-JNK-DEV-*`), **File Duplikat**, **File Besar & Aplikasi**, serta **Peta Folder** menunggu tinjauan pengguna.

### 5.2 Alur Memeriksa File Besar di `Downloads` dan `Program Files`
1. Pengguna membuka tampilan **File Besar & Aplikasi** melalui rail navigasi kiri atau daftar periksa di halaman utama.
2. Pengguna mengklik salah satu baris temuan, misalnya folder besar di `Program Files` berlabel `Dikunci`.
3. **Panel Keamanan** di kanan memperbarui isinya: menyebut nama resmi aplikasi dari Registry Windows, menjelaskan bahwa penghapusan manual dikunci agar program tidak rusak, dan menyediakan tombol **Buka Pengaturan Uninstall Windows**.
4. Pengguna mengklik baris lain berupa file `.exe` besar di `Downloads` berlabel `Aman Dihapus`.
5. Panel Keamanan menjelaskan bahwa aplikasi terkait sudah terpasang aktif di laptop sehingga file mentahan installer di `Downloads` aman dibersihkan. Pengguna mencentang item tersebut.

### 5.3 Alur Meninjau File Duplikat
1. Pengguna berpindah ke tampilan **File Duplikat**.
2. Setiap kelompok file identik menampilkan satu item berstatus **Disimpan (Asli)** yang tidak tercentang dan salinan lainnya yang siap dipilih.
3. Pengguna dapat menekan tombol **Pilih Semua Duplikat Ekstra** di tab tersebut, atau mengganti file mana yang ingin dijadikan salinan utama. Sistem menolak percobaan mencentang file terakhir yang tersisa di dalam satu grup.

### 5.4 Alur Eksekusi Bersih-Bersih dan Ringkasan Konfirmasi
1. Di bagian bawah Panel Keamanan kanan, pengguna melihat total ukuran dan jumlah item yang sedang tercentang, lalu memilih tombol utama **Pindah ke Recycle Bin** atau tombol sekunder **Hapus Permanen...**.
2. LegaEuy menampilkan modal **Konfirmasi Pembersihan** yang merinci jumlah item dan total ukuran per kategori (*File Sampah*, *File Duplikat*, *File Besar & Sisa Aplikasi*, dan *Peta Folder*) agar pengguna sadar penuh apabila ada item tercentang di tab lain.
3. Jika pengguna memilih **Hapus Permanen**, modal menampilkan peringatan tegas bahwa file tidak dapat dipulihkan kembali.
4. Pengguna mengonfirmasi aksi:
   - Apabila daftar hapus menyentuh folder sisa di `Program Files`, Windows menampilkan jendela UAC resmi untuk meminta persetujuan Administrator.
   - Apabila ada browser yang masih terbuka saat cache-nya hendak dibersihkan, LegaEuy melewati folder cache browser tersebut secara utuh dan menampilkannya pada laporan akhir.
5. Setelah selesai, LegaEuy menampilkan laporan ruang yang berhasil dilegakan, jumlah item yang dilewati (bila ada), serta mencatatnya ke tab **Riwayat**.

## 6. Spesifikasi Kebutuhan Fungsional

| Kode | Fitur | Deskripsi Kebutuhan | Kriteria Penerimaan (Acceptance Criteria) |
|---|---|---|---|
| FR-01 | Scan Cepat | Memindai `Downloads`, folder pengguna lokal non-cloud-placeholder, `%TEMP%`, allowlist cache browser/aplikasi, serta memeriksa `Program Files` dan `Program Files (x86)`. | Selesai tanpa membekukan UI; tidak membaca isi file *cloud-only* OneDrive. |
| FR-02 | Scan Mendalam & Kustom | Memungkinkan pengguna memilih satu Drive penuh atau satu folder spesifik lewat dialog pemilih folder. | Menampilkan jalur target aktif, progres pemindaian langsung, dan dapat dibatalkan kapan saja. |
| FR-03 | Pembatalan Scan | Menghentikan thread pemindai di belakang layar dengan bersih saat pengguna menekan *Batalkan Scan*. | Pemindaian berhenti dalam waktu kurang dari 1 detik tanpa meninggalkan proses yatim atau kebocoran memori. |
| FR-04 | Deteksi File Sampah Aman | Mengidentifikasi isi `%TEMP%`, `CrashDumps`, shader cache GPU, cache MSIX sempit (`AC\INetCache` dan `TempState`), allowlist cache murni browser (Chrome, Edge, Brave, Firefox, Opera, Vivaldi), aplikasi harian (Discord, Spotify, VS Code, Steam, Teams), dan **Cache Developer** (`npm`, `pnpm`, `Yarn`, `pip`, `Cargo`, `Gradle`, `NuGet`). | Sama sekali tidak memasukkan file `Cookies`, `Login Data`, `Local Storage`, atau database aplikasi di `AppData`; menyediakan 6 tab filter kategori sampah. |
| FR-05 | Pengecekan Browser & Aplikasi Aktif | Memeriksa apakah proses browser atau aplikasi terkait (`associatedProcess`, misal `chrome.exe`, `Discord.exe`, `Code.exe`) sedang berjalan sebelum mengeksekusi penghapusan cache-nya. | Jika proses terkait menyala, seluruh folder cache tersebut dilewati utuh dan diberi keterangan penyebabnya (`browserRunning`). |
| FR-06 | Deteksi Duplikat 3 Tahap | Mencocokkan ukuran fisik, *partial hash* (awal dan akhir), lalu *full hash* `BLAKE3`. | Dua file hanya dikelompokkan sebagai duplikat jika ukuran dan *full hash* `BLAKE3`-nya sama persis. |
| FR-07 | Proteksi Satu Salinan Asli | Mengunci minimal satu file di tiap grup duplikat agar tetap dipertahankan. | Tombol hapus tidak pernah mengizinkan penghapusan seluruh anggota dalam satu grup duplikat. |
| FR-08 | Klasifikasi Keamanan 3 Tingkat | Memberi label setiap temuan File Besar & Aplikasi sebagai `Aman Dihapus`, `Cek Dulu`, atau `Dikunci`. | Tidak ada file di `C:\Windows` atau aplikasi aktif Registry/MSIX yang bisa dicentang; item meragukan selalu jatuh ke `Cek Dulu`. |
| FR-09 | Deteksi Mentahan & Arsip `Downloads` | Mengenali installer `.exe`/`.msi` yang programnya sudah terpasang aktif, arsip yang sudah diekstrak ke folder bernama sama, serta folder aplikasi *portable*. | Installer terpasang ditandai `Aman Dihapus`; aplikasi *portable* dan installer belum terpasang ditandai `Cek Dulu`. |
| FR-10 | Perlindungan Folder Cloud Sync | Mendeteksi atribut file cloud OneDrive dan lokasi sinkronisasi cloud. | File *cloud-only* dilewati dari bacaan hash; file lokal di dalam OneDrive ditandai `Cek Dulu` dengan peringatan sinkronisasi. |
| FR-11 | Panel Penjelasan Keamanan | Menampilkan alasan klasifikasi, nama aplikasi terkait (jika ada), lokasi lengkap, ukuran fisik, dan dampak penghapusan pada panel kanan. | Setiap perubahan pilihan baris langsung memperbarui isi Panel Keamanan baik melalui klik tetikus maupun navigasi keyboard. |
| FR-12 | Pintasan Uninstaller Resmi | Menyediakan tombol pembuka halaman *Installed Apps* Windows atau pencari aplikasi terkait pada item berstatus `Dikunci`. | Mengklik tombol membuka pengaturan aplikasi Windows tanpa mencoba menghapus isi `Program Files` secara paksa. |
| FR-13 | Aturan Centang Awal | Mengatur status centang awal seusai pemindaian hanya pada **File Sampah** harian/sistem yang aman dibuat ulang. | Seusai scan, *Cache Developer* (`SR-JNK-DEV-*`), *File Duplikat*, *File Besar & Aplikasi*, dan *Peta Folder* memiliki 0 item tercentang hingga pengguna memilihnya. |
| FR-14 | Pencarian & Penyaringan | Menyediakan kolom pencarian nama file/aplikasi (`Ctrl+F`) serta filter ukuran minimum dan filter status keamanan. | Daftar terfilter secara instan tanpa memicu ulang pemindaian disk. |
| FR-15 | Eksekusi ke Recycle Bin | Memindahkan seluruh item terpilih ke *Recycle Bin* Windows sebagai metode penghapusan utama. | File yang dihapus lewat opsi ini muncul di *Recycle Bin* Windows dan dapat di-*Restore* ke lokasi asal. |
| FR-16 | Eksekusi Hapus Permanen | Menghapus item terpilih langsung dari sistem file setelah konfirmasi eksplisit. | Menampilkan peringatan tidak dapat dikembalikan beserta rincian ukuran per kategori sebelum dijalankan. |
| FR-17 | Elevasi UAC Sesuai Kebutuhan | Meminta izin UAC Windows hanya ketika antrean hapus mengandung folder sisa di area terproteksi seperti `Program Files`. | Jika pengguna menolak UAC, item pengguna standar tetap diproses dan item terproteksi dilaporkan batal tanpa membuat aplikasi crash. |
| FR-18 | Riwayat & Pengaturan Lokal | Mencatat riwayat sesi pembersihan dan menyimpan preferensi tema serta batas ukuran file besar secara lokal. | Data tersimpan di `%LocalAppData%\LegaEuy` dan tetap ada saat aplikasi dibuka kembali. |
| FR-19 | Peta Folder & Treemap | Menyediakan tab **Peta Folder** berjenjang dengan **Peta Visual Folder** (*squarified treemap* top-12 + ubin `Lainnya`), daftar anak folder terurut ukuran (paginasi tampilan 15 baris + muat lebih banyak), drill-down (`Enter` / klik ganda), naik induk (`Backspace` / breadcrumb), serta penghapusan folder aman dengan pembaruan ukuran induk instan. | Folder yang memuat file sistem/aplikasi aktif otomatis terkunci (`SR-TREE-CONTAINS-LOCKED`); folder proyek dev (`node_modules`, `target`, `.venv`, `.git`) terhitung akurat tanpa membanjiri tab *File Duplikat*; pada `DeepDrive` cache bersih (`Temp`, `CrashDumps`, shader, dev) tetap tampil sebagai node nyata dan tidak terlipat ke ubin sintetis `Area Sistem Windows & Terproteksi`. |
| FR-20 | Daftar Pengecualian & Riwayat Ringkas | Memungkinkan pengguna mengecualikan folder/file pribadi dari pemindaian maupun pembersihan (`excludedPaths`), menampilkan rincian ringkas per kategori pada riwayat pembersihan (`HistoryCategoryBreakdown`), serta menyediakan aksi *Hapus Semua Riwayat* dengan konfirmasi dua langkah. | Path yang dikecualikan langsung dilewati saat scan dan ditolak Gate 2 (`ExcludedByUser`); riwayat tetap ringkas tanpa menyimpan daftar path penuh. |
| FR-21 | Switch Bahasa (EN / ID) | Menyediakan pengaturan bahasa **English (`en`, default)** dan **Bahasa Indonesia (`id`)** di halaman *Settings* yang tersimpan di `settings.json`. | Mengganti bahasa langsung memperbarui seluruh antarmuka, penjelasan `SR-*` di *Safety Panel*, laporan skip, format angka/tanggal, dan `<html lang>` tanpa perlu rescan. |

## 7. Spesifikasi Status Antarmuka (UI States)

Seluruh layar data wajib menyediakan empat kondisi tampilan berikut dengan pesan yang spesifik:

1. **Kondisi Awal / Kosong (Empty State):**
   - Belum pernah memindai: *"Belum ada pemindaian aktif. Jalankan Scan Cepat untuk memeriksa Downloads, file sementara, dan sisa aplikasi."*
   - Sudah memindai dan bersih: *"Tidak ditemukan file sampah baru pada area yang dipindai."* (atau sesuai kategori aktif).
2. **Kondisi Memindai (Loading / Scanning State):**
   - Menampilkan nama direktori yang sedang dibaca, penghitung ukuran temuan sementara, indikator aktivitas yang menghormati `prefers-reduced-motion`, dan tombol **Batalkan Scan** yang aktif.
3. **Kondisi Terkunci / Dilewati Sebagian (Partial Skip State):**
   - Menampilkan jumlah ruang yang berhasil dibersihkan terpisah dari daftar item yang dilewati beserta penyebab nyatanya (contoh: *"Cache Microsoft Edge (320 MB) dilewati karena peramban masih terbuka"*).
4. **Kondisi Galat / Akses Ditolak (Error State):**
   - Jika drive eksternal tercabut di tengah scan atau folder ditolak sistem: menyebutkan lokasi yang gagal diakses dan menyediakan tombol **Ulangi Scan** atau **Pilih Lokasi Lain**.

## 8. Kebutuhan Non-Fungsional

- **Kinerja Antarmuka:** Seluruh operasi baca disk, penghitungan hash, dan penghapusan wajib berjalan pada thread pekerja Rust di luar thread antarmuka agar jendela aplikasi tetap responsif setiap saat.
- **Efisiensi Sumber Daya:** Tidak ada proses latar belakang yang tertinggal setelah jendela utama ditutup. Efek *backdrop-filter blur* dibatasi pada rail navigasi kiri, panel keamanan kanan, dan modal dialog agar daftar ribuan file dapat digulir dengan mulus menggunakan daftar tervirtualisasi (*virtualized list*) bila item melebihi ratusan baris.
- **Aksesibilitas & Kontras:** Seluruh teks memenuhi rasio kontras minimal WCAG AA (4.5:1 untuk teks biasa, 3:1 untuk teks besar dan batas kontrol interaktif) baik pada tema gelap utama maupun tema terang. Semua tombol, tab, daftar file, dan modal dapat dioperasikan sepenuhnya menggunakan papan ketik.
- **Privasi Data:** LegaEuy bekerja 100% luring (*offline*) di perangkat pengguna. Tidak ada pengiriman nama file, telemetri tersembunyi, atau riwayat penyimpanan ke server luar.

## 9. Kriteria Kesiapan Rilis v1.0.0

Rilis v1.0.0 dinyatakan siap apabila seluruh poin berikut terbukti melalui pengujian langsung:
1. Seluruh kebutuhan `FR-01` hingga `FR-20` berjalan sesuai kriteria penerimaannya pada Windows 10/11.
2. Pengujian terhadap profil browser nyata membuktikan sesi login dan *cookie* tetap utuh setelah pembersihan *File Sampah*.
3. Pengujian pada grup duplikat membuktikan salinan asli tidak pernah ikut terhapus.
4. Pengujian pada folder aplikasi aktif di `Program Files` membuktikan item terkunci rapat dan tidak dapat dicentang.
5. Installer Windows (`NSIS` dan `MSI`) berhasil dibangun dengan versi `1.0.0` dan dokumentasi pengguna memuat catatan SmartScreen serta verifikasi SHA-256.
