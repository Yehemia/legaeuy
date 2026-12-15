# Selaruang

**Selaruang** adalah aplikasi desktop pembersih penyimpanan untuk Windows 10 dan Windows 11 yang dirancang menggunakan **Tauri v2 (Rust + TypeScript/React)**.

Berbeda dari pembersih file biasa yang hanya menampilkan ukuran berkas atau menyapu cache secara agresif, Selaruang memadukan pembersihan file sampah aman, pencarian file duplikat berbasis isi (`BLAKE3`), dan pemeriksa file besar dengan **Panel Penjelasan Keamanan** berbahasa awam. Pengguna dapat melihat secara jernih mana mentahan bekas di `Downloads` yang aman dibuang, mana file yang perlu dicek lebih dulu, dan mana folder milik aplikasi aktif di `Program Files` yang dikunci otomatis agar program tidak rusak.

## Status Proyek Saat Ini

Tahap **Perancangan & Spesifikasi Fondasi** (belum masuk tahap penyusunan *implementation plan* maupun penulisan kode sumber).

## Peta Dokumentasi Rancangan

| Dokumen | Isi & Kegunaan |
|---|---|
| [DESIGN.md](DESIGN.md) | Sistem desain visual *Focused Dark Liquid Glass* & *Clean Airy Light*, palet warna teruji kontras WCAG AA, tipografi, tata letak 3 area fokus, dan alasan keputusan desain. |
| [docs/PRD.md](docs/PRD.md) | *Product Requirements Document*: latar belakang masalah, profil pengguna, alur pengguna *end-to-end*, daftar kebutuhan fungsional (`FR-01` s/d `FR-18`), dan spesifikasi *UI states*. |
| [docs/TDD.md](docs/TDD.md) | *Technical Design Document*: arsitektur Tauri v2 (Rust + React), rancangan struktur modul, skema tipe data & IPC, pipa duplikat 3 tahap, penjelajah NTFS aman cloud, serta mekanisme hapus `IFileOperation` & UAC sesuai kebutuhan. |
| [docs/SAFETY-RULES.md](docs/SAFETY-RULES.md) | Matriks prioritas klasifikasi keamanan 3 tingkat (`Locked`, `SafeToDelete`, `CheckFirst`), daftar kunci sistem, *allowlist* cache peramban yang menjaga sesi login, aturan `Downloads`, serta standar bahasa penjelasan. |
| [docs/superpowers/specs/2026-12-03-smart-storage-cleaner-design.md](docs/superpowers/specs/2026-12-03-smart-storage-cleaner-design.md) | Dokumen ringkasan hasil diskusi eksplorasi awal dan perbandingan pendekatan teknologi. |
| [AGENTS.md](AGENTS.md) | Panduan aturan kerja dan batasan keamanan wajib bagi agen pengembang maupun kontributor. |
