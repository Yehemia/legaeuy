# Dokumen Rancangan: Selaruang (Windows Smart Storage Cleaner)

Tanggal: 2026-12-03
Status: Disetujui Pemilik Produk (Siap Menjadi Acuan PRD, TDD, dan DESIGN.md)

## 1. Tujuan dan Latar Belakang (Intent & The Why)

Proyek ini berangkat dari masalah nyata sehari-hari pengguna laptop Windows: ruang penyimpanan cepat penuh (terutama akibat penumpukan file di `Downloads`, file kembar, cache sementara, serta folder aplikasi berukuran besar di `Program Files` atau `AppData`), tetapi saat hendak menghapus file berukuran besar muncul rasa ragu dan takut salah menghapus file penting yang dibutuhkan oleh aplikasi tertentu.

Aplikasi ini dirancang sebagai **aplikasi desktop Windows yang siap dipakai orang lain (termasuk pengguna awam)**. Nilai pembeda utamanya dibanding pembersih penyimpanan biasa adalah **konteks keamanan berbahasa manusia**: aplikasi memetakan asal-usul file besar, mengunci otomatis file milik program yang masih aktif terinstal agar tidak rusak, dan menjelaskan dampak penghapusan sebelum pengguna menekan tombol bersih-bersih.

## 2. Sasaran, Batasan Cakupan, dan Anti-Sasaran

### Sasaran Utama (Goals v1)
1. **Mode Pemindaian Bertingkat (Opsi A):**
   - **Scan Cepat (Default):** Memindai titik langganan penuh (`Downloads`, folder pengguna utama lokal, `%TEMP%`, cache aplikasi/browser yang aman, serta pemeriksaan `Program Files` dan folder sisa aplikasi) dalam hitungan detik.
   - **Scan Mendalam / Pilih Drive & Folder:** Memungkinkan pengguna memilih Drive tertentu (misal `C:`, `D:`) atau folder kustom untuk disapu secara menyeluruh, lengkap dengan indikator progres *real-time* dan tombol *Batalkan Scan*.
2. **Tiga Pilar Pembersihan:**
   - **File Sampah Aman:** Menghapus file sementara (`%TEMP%` dan folder cache murni aplikasi/browser) tanpa mengganggu data login pengguna.
   - **Pencari File Duplikat Akurat:** Menemukan file yang isinya 100% identik berdasarkan ukuran byte dan kecocokan isi (*cryptographic hash*), serta otomatis mempertahankan minimal satu file asli agar pengguna tidak menghapus seluruh salinan.
   - **Pemeriksa File Besar & Konteks Keamanan Aplikasi:** Mengelompokkan temuan ke tiga tingkat keamanan yang tegas: **Aman Dihapus**, **Cek Dulu**, dan **Dikunci (Aplikasi Aktif / Sistem)** beserta penjelasan bahasa awam di Panel Keamanan.
3. **Kendali Eksekusi Hapus yang Transparan:**
   - Memberikan pilihan jelas kepada pengguna saat mengeksekusi pembersihan: **Pindah ke Recycle Bin** (pilihan default yang aman) atau **Hapus Permanen** (didahului dialog konfirmasi peringatan karena tidak dapat dikembalikan).
4. **Ringan dan Tanpa Beban Latar Belakang:**
   - Murni berjalan saat dibuka (*on-demand*, 0% proses *standby* di background pada versi pertama) dan berhenti total saat jendela ditutup.

### Di Luar Cakupan Versi Pertama (Non-Goals v1)
- Layanan pemantau latar belakang (*system tray resident process*) atau pengingat terjadwal otomatis (dapat ditambahkan di versi berikutnya lewat *Windows Task Scheduler*).
- Fitur di luar penyimpanan file seperti *Registry cleaner*, *RAM booster*, *startup manager*, *antivirus*, atau *driver updater*.
- Penghapusan *cookies*, kata sandi tersimpan, riwayat *autofill*, atau sesi login browser.
- Dukungan macOS atau Linux pada v1; fokus penuh pada akurasi sistem file, Registry, dan paket aplikasi Windows 10/11.

### Anti-Sasaran (Anti-Goals: Kondisi Gagal Walau Aplikasi Berjalan)
- **Salah memberi label "Aman Dihapus" pada file krusial atau data aplikasi:** Jika aplikasi ragu terhadap fungsi suatu file/folder (misal aplikasi *portable*, database lokal di `AppData`, atau folder tersinkron cloud), file tersebut **wajib** masuk kategori **Cek Dulu**, tidak pernah diklaim **Aman Dihapus**.
- **Merusak aplikasi terinstal:** Mengizinkan penghapusan file satu per satu di dalam folder milik aplikasi yang masih aktif di `Program Files`, paket Microsoft Store, atau folder inti Windows.
- **Menghapus seluruh salinan pada grup duplikat:** Sistem tidak boleh membiarkan seluruh file dalam satu kelompok duplikat tercentang sekaligus tanpa menyisakan minimal satu file.
- **Membuat pengguna ter-logout dari akunnya:** Menyentuh database sesi/*cookie* browser atau aplikasi pesan/kerja.
- **Memicu unduhan cloud otomatis atau mengotori Recycle Bin dengan puluhan ribu serpihan cache:** Pemindaian tidak boleh memicu OneDrive mengunduh file *cloud-only* ke disk penuh, dan pembersihan cache tidak boleh membanjiri Recycle Bin dengan puluhan ribu file cache mikro satu per satu.
- **Membebani laptop yang sudah penuh:** Antarmuka membeku (*not responding*) saat memindai puluhan ribu file, atau efek visual membuat GPU berat saat *scrolling* daftar file panjang.

## 3. Batasan Teknis & Kualitas Desain (Constraints)

- **Target Sistem Operasi:** Windows 10 (dengan *WebView2 Runtime*) dan Windows 11 (x64), didistribusikan sebagai installer `.msi` / `.exe` ringan yang siap dipasang pengguna umum.
- **Lingkungan Pengembang:** Rust (`rustc`/`cargo`) dan Node.js (`npm`) sudah tersedia di mesin kerja.
- **Standar Kualitas Antarmuka (`antislop` Mode 2: Audit *AFTER*, dengan gerbang wajib tetap berlaku):**
  - Tanpa karakter *em dash* pada seluruh teks antarmuka maupun dokumentasi (`R-02`).
  - Kontras warna teks memenuhi minimal standar WCAG AA: minimal 4.5:1 untuk teks normal dan 3:1 untuk teks besar di atas permukaan gelap maupun panel kaca (`R-25`).
  - Seluruh kontrol interaktif dapat dioperasikan penuh dengan *keyboard* (`Tab`, `Shift+Tab`, `Enter`, `Space`, `Escape` pada dialog) dengan indikator fokus yang terlihat jelas (`R-32`, `R-39`).
  - Setiap tampilan data wajib memiliki *Empty state*, *Loading/Scanning state*, dan *Error/Permission state* yang menjelaskan penyebab serta langkah berikutnya (`R-27`).
  - Tidak ada angka statistik karangan, klaim palsu, atau tombol mati tanpa fungsi nyata (`R-17`, `R-26`, `R-36`, `R-38`).
  - Nama aplikasi dan konsep ikon geometris dikonfirmasi bersama pemilik produk sebelum membuat aset final (`R-23`).

## 4. Pendekatan Pembangunan yang Dipertimbangkan (Approaches)

*(Electron dan Python disingkirkan sejak awal: Electron membawa bundel Chromium besar yang boros RAM dan ruang disk, sedangkan Python lambat untuk pemindaian ratusan ribu file serta rawan terkena false-positive Windows Defender saat dikemas menjadi `.exe` untuk pengguna lain.)*

### Pendekatan 1: Tauri v2 dengan Rust (Backend) + TypeScript/React (Frontend) [DIPILIH]
- **Gambaran:** Seluruh pemindaian file paralel, perhitungan *hash* duplikat, pembacaan Windows Registry & paket aplikasi, klasifikasi keamanan, dan penghapusan via Windows Shell API dijalankan oleh **Rust**. Antarmuka dibangun menggunakan **TypeScript/React** di atas *WebView2* bawaan Windows.
- **Pertukaran (Trade-off):** Kecepatan I/O dan perhitungan *hash* paling tinggi, pemakaian RAM hemat, serta ukuran installer sangat kecil. Konsekuensinya menggunakan dua bahasa (Rust + TypeScript) dan waktu kompilasi awal Rust sedikit lebih lama.
- **Alasan dipilih:** Paling selaras dengan misi aplikasi pembersih yang harus terasa sangat ringan saat dibuka dan cepat saat memindai puluhan ribu file tanpa membekukan layar.

### Pendekatan 2: Wails dengan Go (Backend) + TypeScript/React (Frontend)
- **Gambaran:** Memakai *WebView2* yang sama untuk antarmuka, dengan mesin pemindai paralel (*goroutine*) berbahasa Go.
- **Pertukaran (Trade-off):** Penulisan kode dan kompilasi Go lebih cepat dibanding Rust, namun memiliki *Garbage Collector* yang memakai memori sedikit lebih besar pada ratusan ribu objek file serta pustaka Windows COM/Shell API tingkat rendah yang tidak selengkap Rust.

### Pendekatan 3: Flutter Desktop Windows (Dart)
- **Gambaran:** Aplikasi desktop Windows utuh dalam satu bahasa (Dart) dengan mesin *rendering* milik Flutter.
- **Pertukaran (Trade-off):** Satu bahasa pemrograman dan tampilan konsisten tanpa *WebView2*, tetapi performa I/O sistem file dan *hashing* murni di Dart berada di bawah Rust/Go serta ukuran rilis aplikasi lebih besar.

## 5. Keputusan Rancangan yang Telah Dikunci Pemilik Produk

1. **Teknologi Utama:** Tauri v2 (Rust + TypeScript/React).
2. **Sasaran Pengguna:** Pengguna umum di Windows (siap dipasang dan dipakai orang awam).
3. **Alur Pemindaian:** Mode utama **Scan Cepat** ke area langganan penuh (`Downloads`, `Temp`/cache, folder pengguna, dan cek aplikasi) disertai opsi **Scan Mendalam / Pilih Drive & Folder**.
4. **Pilihan Penghapusan:** Pengguna diberikan dua opsi eksplisit saat membersihkan: **Pindah ke Recycle Bin** (default) atau **Hapus Permanen**.
5. **Keamanan Sesi Akun:** Data *cookie* dan sesi login browser/aplikasi tidak disentuh.
6. **Perilaku Latar Belakang:** 0% berjalan di background pada versi pertama (aktif hanya ketika aplikasi dibuka).
7. **Izin Administrator (UAC) Sesuai Kebutuhan (Opsi A):** Saat dibuka dan dipakai scan sehari-hari, aplikasi berjalan sebagai pengguna standar tanpa popup Admin. Jendela izin UAC resmi Windows **hanya muncul saat pengguna mengeksekusi penghapusan yang menyentuh folder sisa di area terproteksi seperti `Program Files`**.
8. **Perilaku Centang Otomatis (Opsi A):** Setelah pemindaian selesai, **hanya kategori `File Sampah` (`Temp`/cache) yang tercentang otomatis**. Kategori *File Duplikat* dan *File Besar / Downloads* dibiarkan tidak tercentang dulu agar pengguna sempat memeriksa isinya (dilengkapi tombol pintas *"Pilih Semua yang Aman"* di masing-masing tab).
9. **Tata Letak & Gaya Visual Antarmuka:**
   - **Struktur Tata Letak Opsi A (3 Area Fokus):**
     1. **Rail Navigasi Ikon Ramping di Kiri:** Berpindah antar tampilan (*Ringkasan*, *File Sampah*, *File Duplikat*, *File Besar & Aplikasi*, *Riwayat/Pengaturan*).
     2. **Area Utama di Tengah:** Bar atas (judul, kolom pencarian instan `Ctrl+F`, tombol *Scan Cepat* & *Pilih Drive*), kartu visual ringkasan potensi ruang lega + distribusi kategori, kartu cincin kondisi Drive, serta kartu daftar periksa file yang dapat difilter.
     3. **Panel Penjelasan Keamanan Tetap di Kanan:** Menampilkan penjelasan bahasa awam untuk item yang sedang dipilih (asal aplikasi, alasan status keamanan, dampak jika dihapus) serta tombol aksi penghapusan di bagian bawah.
   - **Arah Visual Varian 1 (Focused Dark Liquid Glass):**
     - Kanvas latar belakang gelap (*deep graphite / midnight slate* `#0B0F17` ke `#111826` dengan pendaran warna lembut fungsional di balik panel kaca).
     - Efek kaca transparan ber-blur (*backdrop-filter blur* + pantulan tepi *specular highlight*) dibatasi pada **Rail Navigasi Kiri** dan **Panel Penjelasan Keamanan di Kanan** (serta dialog konfirmasi) agar patuh batas dosis `R-10` dan menjaga *scrolling* ribuan file tetap ringan di GPU.
     - Kartu data dan daftar file di tengah menggunakan permukaan gelap pekat tajam (`rgba(19, 26, 38, 0.92)`) dengan tepi kilau tipis tanpa blur berlapis agar keterbacaan teks memenuhi standar WCAG AA (`R-25`).
     - Indikator semantik konsisten: *Teal/Mint* (`#2DD4BF`) untuk **Aman Dihapus**, *Amber* (`#FBBF24`) untuk **Cek Dulu**, dan *Rose/Coral* (`#FB7185`) untuk **Dikunci (Aplikasi Aktif)**.
10. **Identitas Nama & Ikon Aplikasi:** Nama resmi aplikasi dikunci sebagai **Selaruang** (*sela* + *ruang*, memberi ruang bernapas baru pada penyimpanan laptop), dipasangkan dengan ikon geometris dua keping kaca miring berlapis di atas latar gelap dengan aksen kilau Teal jernih (`#2DD4BF`).

## 6. Detail Mekanisme Teknis (Usulan Perancang / Builder Calls)

Bagian di bawah ini adalah keputusan teknis yang ditetapkan perancang untuk menjamin keamanan data di Windows 10/11 (dapat dikoreksi pemilik produk saat meninjau dokumen):

### 6.1 Klasifikasi Keamanan Tiga Tingkat & Perlindungan `AppData` (`[Usulan Perancang]`)
Mesin Rust memetakan aplikasi aktif melalui dua sumber: kunci Win32 Registry (`HKLM` & `HKCU` `...\Uninstall`, termasuk cabang `WOW6432Node`) **dan** enumerasi paket Microsoft Store/MSIX pengguna agar aplikasi modern seperti WhatsApp, Spotify, atau Xbox tetap dikenali.

1. **Kategori `Dikunci (Aplikasi Aktif / Sistem)` (Checkbox nonaktif total):**
   - Seluruh direktori sistem Windows (`C:\Windows`, `C:\ProgramData\Microsoft`, `Boot`, `Recovery`, `System Volume Information`, `$Recycle.Bin`, serta `pagefile.sys`, `hiberfil.sys`, `swapfile.sys`).
   - Direktori di `Program Files`, `Program Files (x86)`, `WindowsApps`, atau lokasi instalasi yang cocok dengan aplikasi aktif di Registry/MSIX.
   - Panel Keamanan menampilkan nama aplikasi, ukuran folder, alasan dikunci, dan tombol pintas untuk membuka halaman *Installed Apps* Windows untuk *Uninstall* resmi.
2. **Kategori `Aman Dihapus`:**
   - **File Sampah Murni (`Allowlist` Ketat di `AppData`):** Di dalam `%LocalAppData%` dan `%APPDATA%`, status `Aman Dihapus` **hanya** diberikan pada daftar putih (*explicit allowlist*) direktori cache/temp yang pasti aman dibuat ulang aplikasi (seperti `%TEMP%`, cache thumbnail/shader, serta subfolder cache murni browser `Cache`/`Cache_Data`, `Code Cache`, `GPUCache`). Folder data aplikasi lain di `AppData` tidak pernah ditebak sebagai *orphan* otomatis demi melindungi database lokal (`.db`, `.sqlite`, pengaturan, sesi login), melainkan masuk ke `Cek Dulu` bila berukuran besar.
   - **Installer Mentahan Terpasang di `Downloads`:** File `.exe` atau `.msi` di `Downloads` yang teridentifikasi sebagai paket installer (lewat metadata *PE VersionInfo* atau MSI) **dan** cocok dengan aplikasi yang sudah terpasang aktif di Windows, serta tidak sedang berjalan.
   - **Arsip yang Sudah Diekstrak di `Downloads`:** File `.zip`/`.7z`/`.rar` di `Downloads` apabila di direktori yang sama terdapat folder hasil ekstrak bernama identik yang tidak kosong (Panel Keamanan menampilkan lokasi folder hasil ekstraknya).
   - **Salinan Duplikat Ekstra (Lokal Non-Cloud):** Salinan kembar identik di luar folder sinkronisasi cloud, dengan 1 file utama otomatis dikunci agar tetap tersimpan.
   - **Folder Sisa Uninstall Terverifikasi di `Program Files`:** Subfolder di `Program Files` / `Program Files (x86)` yang tidak lagi memiliki entri aplikasi aktif di Registry, tidak sedang dipakai proses mana pun, dan tidak lagi memiliki executable utama `.exe`/`.sys`/`.com` (hanya menyisakan log/konfigurasi sisa).
3. **Kategori `Cek Dulu (Perlu Keputusan Pengguna)`:**
   - Semua file berukuran besar pribadi (video, ISO, dokumen kerja, arsip belum diekstrak), folder besar tak dikenal di `AppData`, aplikasi *portable* di `Downloads` (mengandung `.exe` tanpa entri Registry), installer aplikasi yang belum terpasang, serta file/duplikat yang berada di dalam folder tersinkron cloud (OneDrive).

### 6.2 Penanganan Folder OneDrive & Cloud Files On-Demand (`[Usulan Perancang]`)
Pada laptop Windows 10/11 yang mengaktifkan sinkronisasi OneDrive pada `Desktop`, `Documents`, atau `Pictures`:
- **Lewati Placeholder Cloud-Only:** Pemindai memeriksa atribut file Windows (`FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`, `FILE_ATTRIBUTE_RECALL_ON_OPEN`, `FILE_ATTRIBUTE_OFFLINE`) serta ukuran fisik di disk (`GetCompressedFileSizeW`). File yang hanya berada di cloud dilewati sepenuhnya tanpa dibaca byte-nya agar tidak pernah memicu pengunduhan otomatis ke disk yang sedang penuh.
- **Peringatan Sinkronisasi Cloud:** File yang sudah tersimpan lokal di dalam folder OneDrive tetap dapat dipindai ukurannya, namun dipaksa masuk kategori **Cek Dulu** (termasuk bila terdeteksi duplikat) disertai peringatan jelas di Panel Keamanan bahwa menghapus file tersebut dapat menyinkronkan penghapusan ke akun OneDrive pengguna.

### 6.3 Pipa Deteksi Duplikat 3 Tahap (`[Usulan Perancang]`)
1. **Pengelompokan Ukuran Fisik:** Mengelompokkan file berdasarkan ukuran byte persis (mengabaikan `0 byte` dan default mengabaikan file `< 64 KB`; batas minimum dapat diubah di filter). Direktori sistem terkunci (`C:\Windows`, `Program Files`, `.git`, `node_modules`) dikecualikan dari pemindaian duplikat.
2. **Sidik Jari Parsial (*Partial BLAKE3*):** Membaca 4 KB awal + 4 KB akhir pada file berukuran sama.
3. **Kecocokan Penuh (*Full BLAKE3*):** Hanya kandidat yang lolos tahap kedua yang dibaca penuh secara paralel terukur, mendukung pembatalan (*Cancel*) kapan saja.
4. **Pengaman Satu Salinan Asli:** Satu file per grup otomatis ditandai **Disimpan (Asli)** (memprioritaskan lokasi di luar `Downloads`, tanggal paling awal, atau nama tanpa `(1)`/`Copy`). Pengguna dapat menukar mana yang disimpan, tetapi sistem menolak penghapusan bila seluruh salinan dalam satu grup dicentang.

### 6.4 Eksekusi Hapus per Unit Folder Sampah, Konfirmasi Lintas Tab, dan Elevasi UAC (`[Usulan Perancang]`)
- **Pembersihan Cache Browser secara Utuh:** Sebelum membersihkan cache browser (Chrome, Edge, Brave, Firefox), aplikasi mengecek apakah proses browser tersebut sedang aktif (`sysinfo`). Jika browser sedang terbuka, target cache browser itu dilewati utuh dengan pesan jelas (*"Tutup Chrome terlebih dahulu agar cache dapat dibersihkan"*). Saat browser tertutup dan pengguna memilih *Pindah ke Recycle Bin*, folder cache dipindahkan sebagai **satu kesatuan folder induk** lewat `IFileOperation` (bukan puluhan ribu file kecil satu-satu) sehingga Recycle Bin tetap rapi dan proses selesai seketika.
- **Konfirmasi Ringkasan Lintas Kategori Sebelum Eksekusi:** Tombol hapus di Panel Kanan menampilkan total ukuran dan jumlah item yang tercentang di seluruh kategori. Saat diklik, muncul dialog ringkasan singkat per kategori (*File Sampah*, *Duplikat*, *File Besar*) sebelum eksekusi ke *Recycle Bin* atau *Hapus Permanen*, sehingga tidak ada item tercentang di tab lain yang ikut terhapus tanpa sepengetahuan pengguna.
- **Elevasi UAC Sesuai Kebutuhan untuk `Program Files`:** Untuk operasi ke *Recycle Bin* yang mencakup folder sisa di `Program Files`, backend menggunakan COM `IFileOperation` dengan bendera `FOFX_SHOWELEVATIONPROMPT` agar Windows memunculkan dialog UAC resmi hanya saat dibutuhkan. Untuk *Hapus Permanen* pada path terproteksi tersebut, aplikasi menjalankan sub-proses penghapus terbatas milik sendiri melalui `ShellExecuteExW` (`runas`) hanya untuk daftar path yang telah disetujui pengguna di dialog konfirmasi. Jika pengguna membatalkan UAC, item biasa tetap diproses dan item `Program Files` dilaporkan batal secara transparan.
- **Catatan Riwayat Lokal:** Menyimpan riwayat ringkas pembersihan secara lokal di `%LocalAppData%\Selaruang\history.json` untuk ditampilkan pada tab *Riwayat*.

### 6.5 Arah Desain, Tema, dan Dials (`[Usulan Perancang]`)
- **Design Read (`antislop` Part 3):** Aplikasi desktop utilitas penyimpanan Windows untuk pengguna umum, gaya *Focused Dark Liquid Glass*, setelan dial **ENERGY 2 / RHYTHM 2 / MOTION 1** (transisi fungsional halus, mematuhi `prefers-reduced-motion`, tanpa animasi berulang tanpa henti).
- **Dukungan Tema (`R-21`, `R-34`):** Menyediakan tema utama *Focused Dark Liquid Glass* serta saklar **Mode Terang** (*Clean Airy Light*) di Pengaturan yang keduanya memenuhi kontras WCAG AA (`R-25`).

## 7. Ruang Keputusan yang Diserahkan kepada Builder (Left to the Builder)

- Struktur modul internal proyek Tauri v2 (`src-tauri` di Rust dan `src` di React/TypeScript + Vite).
- Pemilihan crate Rust (`jwalk`/`walkdir`, `blake3`, `winreg`, `windows` crate untuk `IFileOperation` & atribut file cloud, `sysinfo`, `serde`) serta skema event IPC Tauri untuk progres *streaming*.
- Ambang batas awal filter ukuran "File Besar" (default `>= 100 MB`, dapat diubah ke `50 MB`, `100 MB`, `500 MB`, `1 GB`).
- Pasangan tipografi *geometric sans* + *tabular numerals* agar kolom ukuran GB/MB sejajar presisi.
