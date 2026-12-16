# LegaEuy

**LegaEuy** adalah aplikasi desktop pembersih penyimpanan untuk Windows 10 dan Windows 11 (x64) yang dibangun dengan **Tauri v2 (Rust + React/TypeScript)**.

Berbeda dari pembersih penyimpanan biasa yang hanya menampilkan ukuran file atau menghapus cache secara agresif, LegaEuy memadukan pembersihan file sampah aman, pencarian file duplikat berbasis isi (`BLAKE3`), dan pemeriksa file besar dengan **Panel Penjelasan Keamanan** berbahasa awam. Setiap temuan diklasifikasikan secara deterministik menjadi tiga status (`Aman Dihapus`, `Cek Dulu`, atau `Dikunci`) sehingga pengguna selalu tahu kenapa sebuah file aman dibuang atau justru harus dijaga.

## Fitur Utama

- **Ringkasan & Kondisi Drive:** Menampilkan kapasitas setiap drive lokal, distribusi ruang penyimpanan, dan estimasi ruang yang siap dilegakan.
- **Pembersih File Sampah Berbasis Allowlist (`SR-JNK-*`):** Memindai folder sementara sistem dan cache murni browser (Chrome, Edge, Brave, Opera, Vivaldi, Firefox) tanpa pernah menyentuh `Cookies`, `Login Data`, `Local Storage`, `Sessions`, atau folder profil `%APPDATA%\Mozilla\Firefox`.
- **Pencari File Duplikat 3 Tahap (`BLAKE3`):** Mengelompokkan file identik lewat ukuran fisik, partial hash 8 KB (awal + tengah + akhir), lalu full hash 128 KB. Sistem selalu menjaga minimal satu salinan asli (`keptItemId`) dan menolak penghapusan 100% anggota grup di backend maupun UI.
- **Pemeriksa File Besar, Downloads, & Aplikasi Aktif:** Mendeteksi mentahan installer di `Downloads` serta mengindeks aplikasi Win32 (Registry) dan MSIX aktif sehingga folder program aktif di `Program Files` terkunci otomatis.
- **Aman terhadap NTFS Junction & OneDrive Cloud:** Penjelajah file tidak mengikuti *reparse point / junction* dan tidak pernah membuka atau mengunduh paksa file *cloud-only* OneDrive.
- **Penghapusan Aman ke Recycle Bin & UAC Sesuai Kebutuhan:** Pembersihan standar memakai COM `IFileOperation` agar file masuk ke Recycle Bin Windows. Hapus permanen dan elevasi UAC hanya berjalan saat diminta secara eksplisit.
- **100% Offline & Dua Tema Teruji WCAG AA:** Tidak ada telemetri, tidak ada pemanggilan jaringan eksternal, serta mendukung tema **Focused Dark Liquid Glass** dan **Clean Airy Light**.

## Prasyarat Pengembangan

Pastikan perangkat Windows 10/11 (x64) sudah memasang:

- **Node.js** 18+ dan `npm`
- **Rust toolchain** (`rustup`, `cargo`, `rustc`, target `x86_64-pc-windows-msvc`)
- **Visual Studio Build Tools** (komponen *Desktop development with C++* / Windows SDK)
- **Microsoft Edge WebView2 Runtime** (umumnya sudah tersedia bawaan di Windows 10/11)

## Menjalankan & Menguji Proyek

Instal dependensi frontend terlebih dahulu:

```powershell
npm install
```

### Mode Pengembangan

- **Menjalankan aplikasi desktop penuh (Rust + React/Vite):**
  ```powershell
  npm run tauri dev
  ```
- **Pratinjau tampilan frontend saja di browser (tanpa backend Rust):**
  ```powershell
  npm run dev
  ```

### Pengujian & Pemeriksaan Kualitas

- **Unit test backend Rust (safety rules, NTFS walker, BLAKE3, 4 gerbang cleaner):**
  ```powershell
  cargo test --manifest-path src-tauri/Cargo.toml
  ```
- **Lint ketat Rust (Clippy):**
  ```powershell
  cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
  ```
- **Typecheck & unit test frontend (TypeScript + Vitest):**
  ```powershell
  npm run typecheck
  npm run test
  ```

### Build Rilis & Installer Windows

```powershell
npm run tauri build
```

Hasil kompilasi dan installer tersimpan di:

- Aplikasi executable: `src-tauri/target/release/legaeuy.exe`
- Installer NSIS (`.exe`): `src-tauri/target/release/bundle/nsis/`
- Installer MSI (`.msi`): `src-tauri/target/release/bundle/msi/`

## Peta Dokumentasi Proyek

| Dokumen | Isi & Kegunaan |
|---|---|
| [DESIGN.md](DESIGN.md) | Sistem desain visual *Focused Dark Liquid Glass* & *Clean Airy Light*, palet warna teruji kontras WCAG AA, tipografi, dan tata letak 3 kolom. |
| [docs/PRD.md](docs/PRD.md) | *Product Requirements Document*: kebutuhan fungsional (`FR-01` s/d `FR-18`), alur pengguna, dan 4 *UI states*. |
| [docs/TDD.md](docs/TDD.md) | *Technical Design Document*: arsitektur Tauri v2, kontrak IPC (`camelCase`), pipa duplikat 3 tahap, dan eksekutor pembersihan. |
| [docs/SAFETY-RULES.md](docs/SAFETY-RULES.md) | Matriks prioritas klasifikasi keamanan 7 tingkat (`SR-*`), *allowlist* cache browser, dan standar bahasa penjelasan. |
| [docs/IMPLEMENTATION-PLAN.md](docs/IMPLEMENTATION-PLAN.md) | Peta implementasi bertahap dari Fase 0 hingga Fase 7. |
| [AGENTS.md](AGENTS.md) | Invarian keamanan data, aturan antarmuka, dan panduan commit repositori. |
