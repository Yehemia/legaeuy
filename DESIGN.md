# DESIGN.md: Sistem Desain Visual Selaruang

Versi: 1.0
Nama Produk: **Selaruang**
Arah Visual Utama: **Focused Dark Liquid Glass** (dengan dukungan penuh tema **Clean Airy Light**)
Dial: `ENERGY 2 / RHYTHM 2 / MOTION 1`

## 1. Jiwa, Identitas, dan Suasana Produk

**Selaruang** hadir untuk menghilangkan rasa takut salah menghapus file saat penyimpanan laptop penuh. Tampilannya harus memancarkan ketenangan, kejernihan, dan kendali penuh, jauh dari kesan utilitas Windows kuno yang penuh tombol peringatan merah mencolok maupun dashboard generik yang ramai hiasan tanpa fungsi.

### Design Read
Aplikasi desktop utilitas penyimpanan Windows untuk pengguna umum, bergaya *Focused Dark Liquid Glass* yang tenang dan jernih, dengan setelan dial `ENERGY 2 / RHYTHM 2 / MOTION 1`.

### Setelan Tiga Dial
| Dial | Nilai | Penerapan Nyata di Selaruang |
|---|---|---|
| `ENERGY` | `2` (Seimbang) | Angka kapasitas ruang lega tampil tegas sebagai titik fokus utama layar, didampingi permukaan gelap tenang yang tidak melelahkan mata. |
| `RHYTHM` | `2` (Terstruktur dengan variasi fungsi) | Komposisi kartu di area tengah bervariasi mengikuti fungsi datanya (kartu lebar untuk distribusi kategori, kartu ringkas untuk cincin kapasitas drive, dan panel daftar vertikal untuk baris file), bukan kotak seragam. |
| `MOTION` | `1` (Fungsional & Tenang) | Gerakan hanya hadir pada umpan balik `hover`, `active`, perpindahan pilihan baris ke Panel Keamanan (`150ms ease-out`), dan progres pemindaian aktif. Seluruh transisi non-esensial berhenti otomatis saat `prefers-reduced-motion: reduce` aktif. Tidak ada animasi denyut atau *loop* tanpa henti. |

### Motif Identitas (Identity Motif)
1. **Tepi Bias Kaca (*Specular Glass Rim*):** Garis cahaya dalam tipis `inset 0 1px 0 rgba(255, 255, 255, 0.24)` pada bagian atas panel kaca yang memberi kesan kepingan lensa penyaring jernih.
2. **Panel Penerawang di Sisi Kanan:** Setiap file yang disorot di tengah langsung diterjemahkan ke dalam bahasa manusia di panel kaca sisi kanan.

### Konsep Ikon Aplikasi
Dua keping persegi miring berlapis menyerupai lensa kaca penyaring di atas dasar grafit gelap (`#0B0F17`), dengan keping depan membiaskan kilau Teal jernih (`#2DD4BF`). Tidak menggunakan simbol sapu, tempat sampah klise, roket, maupun kilauan bintang generik.

## 2. Aturan Takaran Liquid Glass (Batas Dosis `R-10`)

Efek kaca transparan ber-blur (`backdrop-filter: blur(20px) saturate(145%)`) adalah aksen struktural, bukan pelapis seluruh komponen:

1. **Diizinkan memakai Liquid Glass Blur (Maksimal 2 permukaan utama + modal aktif):**
   - **Rail Navigasi Ikon Kiri**
   - **Panel Penjelasan Keamanan di Kanan** (serta dialog konfirmasi saat terbuka di atas layar)
2. **Wajib memakai Permukaan Gelap Pekat Tajam (Tanpa `backdrop-filter`):**
   - Kartu distribusi kapasitas, kartu cincin kondisi Drive, bar pencarian atas, dan **kartu daftar periksa ribuan file di tengah**.
   - Pemisahan ini menjaga teks nama file tetap tajam dibaca dan menjamin pengguliran ribuan baris file tetap ringan pada GPU terintegrasi laptop.

## 3. Palet Warna & Verifikasi Kontras WCAG AA (`R-25`, `R-29`)

Palet dibatasi pada dasar netral grafit/putih, satu aksen tindakan utama (*Clear Teal*), serta tiga warna semantik status keamanan yang selalu dipasangkan dengan ikon bentuk berbeda dan label teks.

### 3.1 Tema Utama: Focused Dark Liquid Glass

| Peran Token | Kode Warna | Pasangan Latar / Teks | Rasio Kontras Terukur (WCAG 2.x) |
|---|---|---|---|
| Kanvas Dasar (`--bg-canvas`) | `#0B0F17` | Teks Utama `#F1F5F9` | `17.51:1` (Lolos AA 4.5:1) |
| Kartu Data Pekat (`--bg-card`) | `#131A26` | Teks Utama `#F1F5F9` | `15.93:1` (Lolos AA 4.5:1) |
| Lapisan Dasar Panel Kaca (`--bg-glass-scrim`) | `#141E2E` (dengan lapisan kaca di atas kanvas) | Teks Utama `#F1F5F9` | `15.28:1` pada titik terterang (Lolos AA 4.5:1) |
| Teks Sekunder (`--text-secondary`) | `#CBD5E1` | Di atas `#131A26` / `#141E2E` | `11.75:1` / `11.27:1` (Lolos AA 4.5:1) |
| Teks Redup / Keterangan (`--text-muted`) | `#94A3B8` | Di atas `#131A26` | `6.81:1` (Lolos AA 4.5:1) |
| Aksen Utama CTA (`--accent-primary`) | `#2DD4BF` | Teks Tombol `#042F2E` | `7.77:1` (Lolos AA 4.5:1) |
| Lencana `Aman Dihapus` | Teks `#5EEAD4` | Latar Lencana `#0F292A` | `10.35:1` (Lolos AA 4.5:1) |
| Lencana `Cek Dulu` | Teks `#FDE68A` | Latar Lencana `#2B2110` | `12.70:1` (Lolos AA 4.5:1) |
| Lencana `Dikunci` | Teks `#FDA4AF` | Latar Lencana `#2D1520` | `8.96:1` (Lolos AA 4.5:1) |
| Cincin Fokus Keyboard (`--focus-ring`) | `#38BDF8` | Di atas `#131A26` | `8.15:1` (Lolos batas non-teks 3.0:1) |

### 3.2 Tema Pendamping: Clean Airy Light (`R-21`, `R-34`)

| Peran Token | Kode Warna | Pasangan Latar / Teks | Rasio Kontras Terukur (WCAG 2.x) |
|---|---|---|---|
| Kanvas Dasar (`--bg-canvas`) | `#F3F5F8` | Teks Redup `#526075` | `5.85:1` (Lolos AA 4.5:1) |
| Kartu Data Putih (`--bg-card`) | `#FFFFFF` | Teks Utama `#14171F` | `17.92:1` (Lolos AA 4.5:1) |
| Teks Sekunder (`--text-secondary`) | `#475569` | Di atas `#FFFFFF` | `7.58:1` (Lolos AA 4.5:1) |
| Aksen Utama CTA (`--accent-primary`) | `#0F766E` | Teks Tombol `#FFFFFF` | `5.47:1` (Lolos AA 4.5:1) |
| Lencana `Aman Dihapus` | Teks `#115E59` | Latar Lencana `#E6F7F4` | `6.85:1` (Lolos AA 4.5:1) |
| Lencana `Cek Dulu` | Teks `#92400E` | Latar Lencana `#FEF3C7` | `6.37:1` (Lolos AA 4.5:1) |
| Lencana `Dikunci` | Teks `#9F1239` | Latar Lencana `#FFE4E6` | `6.68:1` (Lolos AA 4.5:1) |
| Cincin Fokus Keyboard (`--focus-ring`) | `#0284C7` | Di atas `#FFFFFF` | `4.10:1` (Lolos batas non-teks 3.0:1) |

## 4. Tipografi & Hierarki Baca (`R-06`)

- **Huruf Antarmuka Utama:** `Plus Jakarta Sans` (fallback ke `Segoe UI Variable`, `Segoe UI`, `sans-serif`). Dipilih karena bentuk hurufnya terbuka, hangat untuk pengguna umum Indonesia, dan tetap tegas pada ukuran kecil `13px` hingga `14px`.
- **Huruf Angka Kapasitas & Ekstensi Teknis:** `Plus Jakarta Sans` dengan properti wajib `font-variant-numeric: tabular-nums` pada seluruh kolom ukuran (`MB`, `GB`) dan persentase agar deretan angka sejajar vertikal. `JetBrains Mono` hanya digunakan pada baris lokasi path file di dalam Panel Keamanan supaya pemisah direktori `\` mudah dipindai mata.
- **Larangan Tipografi:** Dilarang menggunakan judul *monospace* berukuran besar atau label huruf kapital dengan jarak antarhuruf melebar ekstrem. Semua teks harus dapat diperbesar hingga 200% tanpa terpotong kontainer (`overflow: hidden` dilarang membungkus paragraf penjelasan).

## 5. Tata Letak, Skala Spasi, dan Radius Sudut (`R-05`, `R-11`, `R-12`)

### Struktur Jendela 3 Kolom Fokus
1. **Kolom 1 (Rail Navigasi Kiri, lebar `60px`):** Berisi ikon fitur yang memiliki `aria-label` dan *tooltip* jelas (*Ringkasan*, *File Sampah*, *File Duplikat*, *File Besar & Aplikasi*, serta *Riwayat* & *Pengaturan* di bawah). Ukuran target klik minimal `44px x 44px` (`R-03`).
2. **Kolom 2 (Ruang Kerja Tengah, fleksibel `1fr`):**
   - Bar atas berisi judul tampilan aktif, input pencarian berlabel aksesibel (`Ctrl+F`), serta tombol **Jalankan Scan Cepat** dan **Pilih Drive**.
   - Satu titik fokus utama per layar: pada tampilan *Ringkasan*, angka ruang yang siap dilegakan menjadi elemen paling menonjol, diikuti daftar periksa file di bawahnya.
3. **Kolom 3 (Panel Penjelasan Keamanan Kanan, lebar `320px` hingga `360px`):** Tetap terlihat pada layar desktop (`>= 1024px`) dan berubah menjadi panel bawah/laci yang nyaman dibuka pada jendela sempit (`< 1024px`) tanpa menimbulkan geser horizontal (`R-03`).

### Variasi Radius Sudut (`R-11`)
Tidak ada komponen utama yang dibuat berbentuk kapsul penuh (*pill-shaped*) secara seragam:
- Bingkai kartu utama dan Panel Keamanan: `18px`
- Kartu dalam dan kotak penjelasan: `12px`
- Tombol aksi, input pencarian, dan baris file terpilih: `10px`
- Lencana status keamanan dan kotak centang: `6px`

### Bayangan Selektif (`R-12`)
Kartu data tengah duduk rata di atas kanvas dan hanya dipisahkan oleh garis tepi `1px`. Bayangan elevasi hanya diberikan pada **Panel Keamanan Liquid Glass** dan **Modal Konfirmasi** untuk menandai hierarki lapisan atas.

## 6. Aksesibilitas, Semantik Status, dan Interaksi (`R-26`, `R-32`, `R-39`)

1. **Tiga Sinyal untuk Setiap Status Keamanan (Bukan Warna Saja):**
   - `Aman Dihapus`: Ikon centang di dalam perisai + warna Teal + teks `"Aman Dihapus"`.
   - `Cek Dulu`: Ikon tanda tanya/periksa di dalam belah ketupat + warna Amber + teks `"Cek Dulu"`.
   - `Dikunci`: Ikon gembok tertutup + warna Rose + teks `"Aplikasi Aktif"` atau `"Sistem Dikunci"`.
2. **Afordansi & Papan Ketik:**
   - Seluruh kontrol aktif memakai elemen HTML asli (`<button type="button">`, `<input type="checkbox">`, `<label>`) dengan `cursor: pointer` pada lapisan dasar CSS; kontrol terkunci memakai `disabled` dan `cursor: not-allowed`.
   - Navigasi `Tab` mengalir urut dari Rail Kiri -> Bar Atas -> Kartu Tengah -> Daftar File -> Panel Keamanan Kanan. Modal dialog mengunci fokus di dalamnya dan selalu dapat ditutup dengan tombol `Escape`.

## 7. Alasan Satu Kalimat untuk Setiap Keputusan Utama (`R-31`)

1. **Mengapa kanvas gelap grafit (`#0B0F17`) dengan aksen Teal (`#2DD4BF`)?** Supaya bias tepi *liquid glass* dan tiga warna status keamanan terbaca kontras tinggi tanpa silau dan tanpa jatuh ke gradasi biru-ungu generik.
2. **Mengapa tata letak 3 area dengan Panel Keamanan tetap di kanan?** Supaya pengguna dapat langsung membaca alasan keamanan suatu file besar di sebelah daftar tanpa harus bolak-balik membuka halaman baru atau *popup* yang menutupi daftar.
3. **Mengapa efek *liquid glass* dibatasi hanya pada Rail Kiri dan Panel Kanan?** Supaya identitas kaca bening Selaruang terasa kuat sekaligus menjaga ketajaman teks ribuan baris file dan keringanan beban GPU laptop.
4. **Mengapa memakai `Plus Jakarta Sans` dengan angka `tabular-nums`?** Supaya penjelasan bahasa Indonesia terasa ramah bagi pengguna awam sementara kolom ukuran MB dan GB berjajar lurus saat dibandingkan.
5. **Mengapa variasi kartu distribusi, cincin drive, dan baris daftar (bukan kartu seragam)?** Supaya ukuran dan bentuk komponen mengikuti jenis pertanyaan yang dijawab masing-masing data, mulai dari porsi kapasitas hingga rincian per berkas.
6. **Mengapa memakai ikon geometris fungsional berpasangan dengan label teks?** Supaya pengguna buta warna maupun pembaca cepat dapat membedakan item terkunci, perlu dicek, dan aman dihapus tanpa bergantung pada warna semata.
