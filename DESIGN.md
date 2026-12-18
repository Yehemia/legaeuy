# DESIGN.md: Sistem Desain Visual LegaEuy

Versi: 2.0
Nama Produk: **LegaEuy**
Arah Visual Utama: **Tactile Mineral & Warm Paper Workbench** (Tema Gelap **Mineral Studio Dark** dan Tema Terang **Warm Paper Light**)
Dial: `ENERGY 2 / RHYTHM 2 / MOTION 1`

## 1. Jiwa, Identitas, dan Suasana Produk

**LegaEuy** hadir untuk menghilangkan rasa takut salah menghapus file saat penyimpanan laptop penuh. Tampilannya dirancang seperti meja kerja instrumen presisi berbahan matte solid yang tenang dan jernih, jauh dari kesan utilitas Windows kuno yang penuh tombol peringatan merah mencolok maupun efek kaca buram yang mengambang.

### Design Read
Aplikasi desktop utilitas penyimpanan Windows untuk pengguna umum, bergaya *Tactile Mineral & Warm Paper Workbench*, dengan setelan dial `ENERGY 2 / RHYTHM 2 / MOTION 1`.

### Setelan Tiga Dial
| Dial | Nilai | Penerapan Nyata di LegaEuy |
|---|---|---|
| `ENERGY` | `2` (Seimbang) | Angka potensi ruang lega dan sisa kapasitas drive tampil tegas sebagai fokus utama layar, di atas permukaan mineral gelap atau kertas hangat yang tidak menyilaukan mata. |
| `RHYTHM` | `2` (Terstruktur dengan variasi fungsi) | Paruh atas *Ringkasan* memakai komposisi asimetris (fokus metrik di kiri + rak drive di kanan), diikuti *Data Picture* proporsional 4-spektrum dan lembar *ledger* daftar berkas yang rapat, bukan kotak seragam. |
| `MOTION` | `1` (Fungsional & Tenang) | Gerakan hanya hadir pada umpan balik `hover`, tekan tombol taktil (`translateY(1px)` selama `140ms`), laci panel responsif, dan sapuan pemindaian aktif (`ScanActivityPanel` saat kartu terlihat atau rel tipis `header-scan-rail` saat pengguna berada di tab lain). Seluruh animasi scan memakai warna solid `--accent-primary` tanpa gradasi, berjalan otomatis selama pemindaian aktif sebagai indikator progres esensial, dan berhenti otomatis saat `prefers-reduced-motion: reduce` aktif. |

### Motif Identitas (Identity Motif)
1. **Lapisan Material Matte Solid (3 Bidang + Cekungan Mekanis):** Kedalaman layar dibangun melalui perbedaan nilai permukaan solid: bingkai luar & rail navigasi (`--bg-shell`), lembar kerja utama (`--bg-canvas`), modul kartu (`--bg-card`), serta cekungan mekanis (`--bg-well`) untuk trek kapasitas, tab filter tersegmentasi, dan kotak lokasi path.
2. **Dossier Penjelasan Keamanan di Sisi Kanan:** Setiap file atau folder yang disorot di tengah langsung diterjemahkan ke bahasa sehari-hari di panel dossier kanan (`--bg-inspector`), lengkap dengan kotak alamat path lebar penuh dan tombol pengamanan.

### Konsep Ikon Aplikasi
Dua keping persegi miring berlapis di atas bidang bersih yang memadukan biru laut dalam dan aksen teal/jade (`LegaEuyLogoMark`). Tidak menggunakan simbol sapu, tempat sampah klise, roket, maupun kilauan bintang generik.

## 2. Keputusan Jendela Solid & Tanpa Blur (`R-10`)

Antarmuka LegaEuy menggunakan **0% glassmorphism** (tanpa `backdrop-filter: blur` CSS maupun transparansi Windows Acrylic):

1. Jendela Tauri memakai latar opaque solid (`"transparent": false`) dengan sinkronisasi tema titlebar asli Windows (`Theme::Dark` / `Theme::Light`) di backend Rust.
2. Pemisahan lapisan memakai kontras nilai permukaan solid dan garis batas `1px` tajam, sehingga teks daftar ribuan berkas tetap tajam di semua monitor Windows dan pengubahan ukuran jendela (*Maximize*, *Restore*, *Windows Snap*) berlangsung ringan tanpa beban kompositor blur.

## 3. Palet Warna & Verifikasi Kontras WCAG AA (`R-25`, `R-29`)

Palet diperluas secara terarah: dasar netral mineral/kertas hangat, aksen utama **Botanical Jade** untuk tindakan aman, aksen pendamping **Harbour Cobalt** untuk fokus keyboard, **Copper Ochre** untuk sorotan perbandingan, 4 warna spektrum data penyimpanan (terpisah dari warna lencana bahaya), serta 3 warna semantik keamanan yang selalu berpasangan dengan ikon bentuk berbeda dan label teks.

### 3.1 Tema Utama: Mineral Studio Dark (`darkLiquidGlass`)

| Peran Token | Kode Warna | Pasangan Latar / Teks | Rasio Kontras Terukur (WCAG 2.x) |
|---|---|---|---|
| Bingkai & Rail (`--bg-shell`) | `#0F1211` | Dasar bingkai & navigasi kiri | Dasar struktural |
| Lembar Kerja (`--bg-canvas`) | `#161B1A` | Teks Utama `#F3F2EC` | `15.53:1` (Lolos AA 4.5:1) |
| Kartu & Tabel (`--bg-card`) | `#1D2422` | Teks Utama `#F3F2EC` | `14.10:1` (Lolos AA 4.5:1) |
| Teks Sekunder (`--text-secondary`) | `#C8CEC9` | Di atas `#1D2422` | `9.89:1` (Lolos AA 4.5:1) |
| Teks Redup (`--text-muted`) | `#95A09B` | Di atas `#1D2422` | `5.86:1` (Lolos AA 4.5:1) |
| Panel Dossier (`--bg-inspector`) | `#19201E` | Teks Utama `#F3F2EC` | `14.79:1` (Lolos AA 4.5:1) |
| Cekungan Mekanis (`--bg-well`) | `#111514` | Wadah meter, filter, & path | `>= 6.96:1` untuk warna kategori |
| Aksi Utama Botanical Jade (`--accent-primary`) | `#2AC3A2` | Teks Tombol `#08221D` | `7.50:1` (Lolos AA 4.5:1) |
| Lencana `Aman Dihapus` | Teks `#6EE7B7` | Latar `#122B24` | `9.86:1` (Lolos AA 4.5:1) |
| Lencana `Cek Dulu` | Teks `#FCD34D` | Latar `#2D2110` | `10.90:1` (Lolos AA 4.5:1) |
| Lencana `Dikunci` | Teks `#FDA4AF` | Latar `#31151B` | `8.86:1` (Lolos AA 4.5:1) |
| Cincin Fokus Keyboard (`--focus-ring`) | `#5BA3F8` | Di atas `#1D2422` | `6.05:1` (Lolos batas non-teks 3.0:1) |
| Spektrum Data (`--cat-junk` / `duplicate` / `large` / `apps`) | `#2AC3A2` / `#F4A259` / `#5BA3F8` / `#C084FC` | Di atas cekungan `#111514` | `8.26:1` / `8.90:1` / `7.04:1` / `6.96:1` (Lolos 3.0:1) |

### 3.2 Tema Pendamping: Warm Paper Light (`cleanAiryLight`)

| Peran Token | Kode Warna | Pasangan Latar / Teks | Rasio Kontras Terukur (WCAG 2.x) |
|---|---|---|---|
| Bingkai & Rail (`--bg-shell`) | `#EFECE6` | Dasar bingkai & navigasi kiri | Dasar struktural |
| Lembar Kerja (`--bg-canvas`) | `#F8F6F1` | Teks Utama `#1A1F1D` | `15.46:1` (Lolos AA 4.5:1) |
| Kartu & Tabel (`--bg-card`) | `#FFFFFF` | Teks Utama `#1A1F1D` | `16.70:1` (Lolos AA 4.5:1) |
| Teks Sekunder (`--text-secondary`) | `#434C48` | Di atas `#F8F6F1` | `8.22:1` (Lolos AA 4.5:1) |
| Teks Redup (`--text-muted`) | `#525C58` | Di atas `#F8F6F1` | `6.57:1` (Lolos AA 4.5:1) |
| Cekungan Mekanis (`--bg-well`) | `#E6E1D8` | Teks Redup `#525C58` | `5.32:1` (Lolos AA 4.5:1) |
| Aksi Utama Botanical Jade (`--accent-primary`) | `#0D7A68` | Teks Tombol `#FFFFFF` | `5.25:1` (Lolos AA 4.5:1) |
| Teks Aksen di Latar Lembut (`--accent-subtle-text`) | `#09584B` | Di atas `--accent-subtle` (`#D4DED7` / `#DCE7E1` / `#E2EFED`) | `6.11:1` / `6.59:1` / `7.09:1` (Lolos AA 4.5:1) |
| Lencana `Aman Dihapus` | Teks `#0B5D4E` | Latar `#E3F5F0` | `6.91:1` (Lolos AA 4.5:1) |
| Lencana `Cek Dulu` | Teks `#854D0E` | Latar `#FEF3C7` | `6.15:1` (Lolos AA 4.5:1) |
| Lencana `Dikunci` | Teks `#9F1239` | Latar `#FFE4E6` | `6.68:1` (Lolos AA 4.5:1) |
| Cincin Fokus Keyboard (`--focus-ring`) | `#1D5BD6` | Di atas `#FFFFFF` | `5.97:1` (Lolos batas non-teks 3.0:1) |
| Spektrum Data (`--cat-junk` / `duplicate` / `large` / `apps`) | `#0B6B5B` / `#9A3F04` / `#1D5BD6` / `#7E22CE` | Di atas `#E6E1D8` / `#F8F6F1` | `>= 3.86:1` non-teks, `>= 5.52:1` teks di `#F8F6F1` |

*(Catatan kompatibilitas: kunci JSON internal `"darkLiquidGlass"` dan `"cleanAiryLight"` dipertahankan agar file `settings.json` pengguna lama tetap terbaca otomatis tanpa migrasi manual.)*

## 4. Tipografi & Hierarki Baca (`R-06`)

- **Huruf Antarmuka Utama:** `Figtree` (dibundel luring via `src/assets/fonts/figtree/` dengan lisensi SIL OFL 1.1, fallback ke `Segoe UI Variable Text`, `Segoe UI Variable`, `Segoe UI`, `sans-serif`). Geometris hangat, bersih, dan ramah untuk pengguna umum Indonesia di berbagai ukuran layar.
- **Huruf Angka Kapasitas & Ekstensi Teknis:** `Figtree` dengan properti wajib `font-variant-numeric: tabular-nums` pada seluruh kolom ukuran (`MB`, `GB`), persentase, dan hitungan item. `Cascadia Mono` / `Consolas` khusus untuk blok alamat path Windows dan kode sidik `BLAKE3`.
- **Larangan Tipografi:** Dilarang menggunakan judul *monospace* berukuran besar atau label huruf kapital dengan jarak antarhuruf melebar ekstrem. Semua teks tetap terbaca hingga perbesaran 200% tanpa terpotong.

## 5. Tata Letak Responsif 4-Tahap Jendela Windows (`R-03`, `R-05`, `R-11`, `R-12`)

Jendela desktop Windows memiliki ukuran minimum `560 x 480 px` agar mendukung *Maximize*, *Restore Down*, dan *Windows Snap* setengah layar secara mulus:

1. **Tahap 1, Layar Penuh / Lebar (`>= 1440px`):** Rail navigasi kiri ringkas (`68px`) yang dapat dilebarkan/diciutkan langsung oleh pengguna (`232px` via tombol pengubah sidebar) menampilkan ikon + label lengkap + angka temuan, area kerja tengah fleksibel, dan Panel Dossier Keamanan kanan (`368px`).
2. **Tahap 2, Desktop Standar (`1100px` s.d. `1439px`):** Rail ikon kompak (`68px`, juga mendukung mode lebar `232px`) + ruang kerja tengah fleksibel + Panel Dossier Keamanan kanan (`344px`). Header atas tampil satu baris saat lebar kolom kerja > `1060px` dan otomatis melompat rapi ke grid 2-baris via `@container workspacecol (max-width: 1060px)` ketika jendela tidak dimaksimalkan menampilkan tag target scan atau sidebar diperluas.
3. **Tahap 3, Windows Snap Setengah Layar (`720px` s.d. `1099px`):** Rail ikon kiri (`64px`) + ruang kerja tengah penuh; Panel Keamanan berubah menjadi laci geser kanan (*slide-over drawer*), didampingi *Compact Cleanup Bar* di tepi bawah layar ketika ada item terpilih agar eksekusi ke Recycle Bin tetap satu klik.
4. **Tahap 4, Jendela Mini & Zoom 200% (`< 720px`):** Navigasi berpindah ke bilah bawah, kontrol header tersusun rapi tanpa *horizontal overflow*, dan daftar file memakai CSS `@container` untuk melipat kolom tabel secara otomatis.
5. **Tinggi Fleksibel Tanpa Double Scrollbar:** Halaman daftar (`File Sampah`, `File Besar & Aplikasi`) mengisi tinggi viewport secara fleksibel (`flex: 1; min-height: 0`) sehingga hanya ada satu area gulir vertikal.

### Variasi Radius Sudut (`R-11`) & Bayangan Selektif (`R-12`)
- Bingkai panel besar & modal aktif: `16px`
- Kartu data & lembar tabel (*ledger sheet*): `12px`
- Tombol aksi, input pencarian, tab filter, & baris terfokus: `8px`
- Lencana status keamanan & kotak centang: `6px`
- Bayangan elevasi (`--shadow-overlay`) hanya dipakai pada laci Panel Keamanan mode overlay dan Modal Konfirmasi/Laporan.

## 6. Aksesibilitas, Semantik Status, dan Interaksi (`R-26`, `R-32`, `R-39`)

1. **Tiga Sinyal untuk Setiap Status Keamanan (Bukan Warna Saja):**
   - `Aman Dihapus`: Ikon centang di dalam perisai + Botanical Jade + teks `"Aman Dihapus"`.
   - `Cek Dulu`: Ikon tanda tanya di dalam belah ketupat + Amber + teks `"Cek Dulu"`.
   - `Dikunci`: Ikon gembok tertutup + Rose + teks `"Aplikasi Aktif"` atau `"Sistem Dikunci"`.
2. **Afordansi & Papan Ketik:**
   - Seluruh kontrol memakai elemen HTML asli (`<button type="button">`, `<input type="checkbox">`, `<label>`) dengan `cursor: pointer` pada lapisan dasar CSS; kontrol terkunci memakai `disabled` dan `cursor: not-allowed`.
   - Navigasi `Tab` mengalir urut dari Navigasi Kiri -> Bar Atas -> Ruang Kerja Tengah -> Panel Keamanan Kanan. Modal dialog dapat ditutup dengan `Escape`.

## 7. Alasan Satu Kalimat untuk Setiap Keputusan Utama (`R-31`)

1. **Mengapa beralih dari *glassmorphism* ke material matte *Tactile Mineral & Warm Paper*?** Supaya seluruh lapisan antarmuka memiliki batas kontras tinggi yang tajam saat jendela Windows diubah ukurannya, tanpa beban GPU dan tanpa gangguan warna wallpaper di belakang teks.
2. **Mengapa memperluas palet dengan Jade, Harbour Cobalt, Copper Ochre, dan Plum?** Supaya tindakan utama, fokus keyboard, sorotan perbandingan, dan 4 kategori data penyimpanan masing-masing punya peran visual yang jelas tanpa mengganggu 3 warna semantik keamanan.
3. **Mengapa menurunkan ukuran minimum jendela ke `560 x 480 px` dan memakai 4 tahap responsif + `@container`?** Supaya LegaEuy tetap nyaman digunakan saat di-Maximize pada monitor lebar maupun saat di-Snap setengah layar berdampingan dengan File Explorer Windows.
4. **Mengapa mengganti kartu baris terpisah menjadi *Unified Ledger* dengan kepala kolom tetap?** Supaya ribuan temuan terbaca cepat seperti buku kas ruang penyimpanan tanpa kelelahan visual kotak di dalam kotak dan tanpa scrollbar ganda.
5. **Mengapa mengangkat Rak Kondisi Drive ke paruh atas `Ringkasan` bersama fokus metrik?** Supaya sejak detik pertama aplikasi dibuka, pengguna langsung melihat sisa ruang nyata di setiap drive sebelum menjalankan pemindaian.
6. **Mengapa memindahkan lokasi path Windows ke blok lebar penuh di Panel Keamanan?** Supaya alamat folder Windows yang panjang terbaca utuh tanpa terpotong di kolom metadata sempit sebelum pengguna mengambil keputusan hapus.
7. **Mengapa animasi pemindaian folder memakai sapuan solid `--accent-primary` dan rel header bersyarat?** Supaya pengguna mendapat umpan balik nyata bahwa pemindai masih membaca direktori tanpa menumpuk dua bilah gerak sekaligus, tetap selaras dengan permukaan matte solid, dan otomatis berhenti pada preferensi OS `prefers-reduced-motion: reduce`.
8. **Mengapa membundel font variabel `Figtree` secara luring?** Supaya tipografi antarmuka tampil hangat, geometris, dan konsisten di semua mesin Windows tanpa panggilan jaringan eksternal dan mematuhi kebijakan CSP `font-src 'self' data:`.
