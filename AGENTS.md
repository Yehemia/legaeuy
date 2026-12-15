# AGENTS.md: Panduan Pengembangan Selaruang

Dokumen ini menjadi peta acuan bagi setiap agen pengembang maupun kontributor yang bekerja di repositori **Selaruang**.

## 1. Sumber Kebenaran Utama (Urutan Baca Wajib)

Sebelum merencanakan atau menulis kode, baca dokumen acuan sesuai bidang pekerjaannya:

1. **Kebutuhan Produk & Cakupan Fitur:** `docs/PRD.md`
2. **Arsitektur Teknis, Kontrak IPC, & Struktur Rust/Tauri:** `docs/TDD.md`
3. **Aturan Klasifikasi Keamanan File & Daftar Putih Cache:** `docs/SAFETY-RULES.md`
4. **Arah Desain Visual, Palet Teruji Kontras, & Tipografi:** `DESIGN.md`
5. **Catatan Keputusan Brainstorming Awal:** `docs/superpowers/specs/2026-12-03-smart-storage-cleaner-design.md`

## 2. Invarian Keamanan Data (Pantang Dilanggar)

1. **Jangan pernah menebak file sebagai `Aman Dihapus` (`safeToDelete`):** Hanya item yang memenuhi aturan deterministik di `docs/SAFETY-RULES.md` yang boleh mendapat status `safeToDelete`. Semua item yang meragukan wajib jatuh ke `checkFirst` atau `locked`.
2. **Kunci penuh direktori sistem & aplikasi aktif:** Path di dalam `C:\Windows`, paket MSIX aktif, dan aplikasi Win32 aktif di `Program Files` wajib terkunci di UI dan ditolak keras oleh validator backend Rust pada `cleaner/mod.rs`.
3. **Jaga sesi login pengguna:** Pembersihan cache browser hanya boleh menyentuh folder cache murni pada allowlist `SR-JNK-*`. Dilarang keras menyentuh `Cookies`, `Login Data`, `Local Storage`, `Sessions`, atau folder profil `%APPDATA%\Mozilla\Firefox`.
4. **Aman terhadap NTFS Junction & OneDrive Cloud:** Penjelajah direktori (`walker.rs`) dilarang mengikuti *reparse point / junction* dan dilarang membuka isi file berbendera *cloud-only* (`FILE_ATTRIBUTE_OFFLINE`, `FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS`, `FILE_ATTRIBUTE_RECALL_ON_OPEN`).
5. **Pertahankan minimal satu salinan asli duplikat:** Backend wajib menolak permintaan hapus apabila seluruh anggota dalam satu grup duplikat masuk daftar hapus.

## 3. Aturan Antarmuka & Teks

- Untuk seluruh pekerjaan tampilan (UI), baca `DESIGN.md` terlebih dahulu sebagai sumber arah desain, lalu terapkan filter kualitas `antislop` (termasuk pemeriksaan kontras WCAG AA `R-25`, navigasi papan ketik `R-32`, kelengkapan *empty/loading/error states* `R-27`, serta batas efek *backdrop-filter blur* maksimal pada rail kiri, panel keamanan kanan, dan modal aktif sesuai `R-10`).
- Dilarang menggunakan karakter *em dash* pada teks antarmuka, pesan error, komentar dokumentasi, maupun salinan produk (`R-02`).
- Dilarang membuat klaim statistik fiktif atau menyisipkan kontrol/tombol mati yang tidak memiliki fungsi nyata (`R-17`, `R-26`, `R-36`).

## 4. Aturan Git & Penulisan Pesan Commit

Setiap perubahan pada repositori (penambahan fitur, perbaikan bug, pembaruan dokumentasi, maupun perapihan kode) wajib dicatat melalui Git commit yang terfokus dan mudah dilacak.

1. **Commit per perubahan logis:** Biasakan membuat commit terpisah untuk setiap tugas atau perbaikan yang sudah selesai dan terverifikasi. Hindari menumpuk banyak perubahan yang tidak saling berhubungan dalam satu commit besar.
2. **Format judul commit:** Cukup gunakan awalan tipe perubahan diikuti ringkasan singkat dalam bahasa Inggris (tanpa perlu menambahkan *scope* di dalam tanda kurung):
   - `<type>: <short plain-English summary>`
3. **Pilihan tipe commit dan contohnya:**
   - `feat`: penambahan fitur atau kemampuan baru (contoh: `feat: scan browser cache without touching cookies`)
   - `fix`: perbaikan bug atau perilaku yang keliru (contoh: `fix: skip Windows folder junctions to avoid infinite loops`)
   - `docs`: penambahan atau pembaruan dokumentasi dan aturan kerja (contoh: `docs: add commit message guidelines to AGENTS.md`)
   - `refactor`: perapihan struktur kode tanpa mengubah fungsi utamanya (contoh: `refactor: split registry lookup into its own module`)
   - `style`: penyesuaian tampilan UI, CSS, atau kerapian format kode (contoh: `style: give overview cards more breathing room in light theme`)
   - `test`: penambahan atau perbaikan unit test maupun test UI (contoh: `test: catch files with same size but different middle bytes`)
   - `chore`: pengaturan konfigurasi proyek, dependensi, atau `.gitignore` (contoh: `chore: add gitignore for Tauri, Rust, and Node`)
   - `build`: perubahan konfigurasi build, bundler, atau installer (contoh: `build: configure NSIS installer options in tauri.conf.json`)
4. **Gaya bahasa yang natural dan mudah dimengerti:**
   - Tulis pesan commit dalam bahasa Inggris sehari-hari yang jelas dan langsung pada intinya, hindari istilah yang terlalu berbelit atau kaku.
   - Mulai ringkasan dengan kata kerja aktif (*imperative*), misalnya: `add`, `fix`, `skip`, `prevent`, `clean up`, `move`, `update`.
   - Jika butuh konteks alasan ("kenapa diubah"), tambahkan penjelasan singkat di badan commit (*commit body*) dengan gaya bahasa yang tetap santai dan jelas, misalnya:
     `Trying to wipe browser cache while it is open leaves locked files behind, so skip it cleanly instead.`
   - Patuhi aturan `R-02`: jangan gunakan karakter *em dash* di judul maupun badan commit.
5. **Periksa sebelum commit:** Pastikan hasil build atau file sementara yang masuk `.gitignore` (`target/`, `node_modules/`, `.superpowers/`, `learn/`) tidak ikut terbawa, dan pastikan perubahan kode sudah lolos build/test terkait sebelum di-commit.

## 5. Catatan Belajar Rust (Lokal, Tidak Di-commit)

Repositori ini juga dipakai pemilik proyek untuk belajar Rust langsung dari kode nyata **Selaruang**. Setiap kali agen menambahkan modul Rust baru atau membuat perubahan logika penting di `src-tauri/`, agen wajib sekalian membuat atau memperbarui file Markdown penjelasan di folder `learn/`:

1. **Penamaan file berurutan:** Gunakan pola nomor urut dan nama topik yang jelas, misalnya `learn/01-kerangka-tauri-dan-cargo.md`, `learn/02-walker-ntfs.md`, `learn/03-pipeline-duplikat-blake3.md`, dan seterusnya.
2. **Isi wajib per catatan (ramah pemula):**
   - **Peran file di arsitektur:** file `.rs` mana yang dibahas dan apa tugasnya di Selaruang.
   - **Bedah syntax Rust yang muncul di kode:** jelaskan syntax nyata yang dipakai pada file tersebut dengan bahasa Indonesia yang santai dan mudah dipahami (misal perbedaan `&str` dan `String`, `struct`, `enum`, `impl`, `Option`, `Result`, operator `?`, `match`, *ownership*/*borrowing*, `serde`, `#[tauri::command]`, atau `unsafe` bila berinteraksi dengan Win32 API), sertakan cuplikan kode ringkasnya.
   - **Alur logika & alasan desain:** uraikan langkah demi langkah bagaimana input diproses sampai menghasilkan output, serta alasan teknis atau alasan keamanan di balik pilihan tersebut.
3. **Tetap lokal (jangan di-commit):** Folder `learn/` sudah masuk ke `.gitignore` dan bersifat pribadi untuk belajar, sehingga tidak pernah ikut di-commit ke Git. Tetap patuhi aturan `R-02` (jangan gunakan karakter *em dash*).


