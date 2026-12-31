import type { TranslationDict } from "./en";

export const id: TranslationDict = {
  common: {
    brandName: "LegaEuy",
    cancel: "Batal",
    close: "Tutup",
    retry: "Ulangi Scan",
    chooseOtherLocation: "Pilih Lokasi Lain",
    delete: "Hapus",
    remove: "Hapus",
    selectAll: "Pilih Semua",
    clearSelection: "Bersihkan Pilihan",
    moveToRecycleBin: "Pindah ke Recycle Bin",
    permanentDelete: "Hapus Permanen...",
    openInExplorer: "Buka di Explorer",
    openUninstallSettings: "Buka Pengaturan Uninstall Windows",
    items: (count: number) => `${count} item`,
    copies: (count: number) => `${count} salinan`,
    groups: (count: number) => `${count} grup`,
    folders: (count: number) => `${count} folder`,
    all: "Semua",
    name: "Nama",
    size: "Ukuran",
    status: "Status",
    safety: "Keamanan",
    select: "Pilih",
    share: "Porsi",
    open: "Buka",
    modified: "Diubah",
    location: "Lokasi",
    rule: "Aturan",
    app: "Aplikasi",
    publisher: "Penerbit",
    process: "Proses",
    desktopOnlyDialog:
      "Dialog pemilih folder atau file hanya tersedia saat LegaEuy berjalan di aplikasi desktop Windows.",
  },
  nav: {
    ariaLabel: "Navigasi utama LegaEuy",
    expandSidebar: "Lebarkan sidebar navigasi",
    collapseSidebar: "Ringkas sidebar navigasi",
    overview: { label: "Ringkasan", shortLabel: "Ringkas" },
    junk: { label: "File Sampah", shortLabel: "Sampah" },
    duplicates: { label: "File Duplikat", shortLabel: "Duplikat" },
    largeAndApps: { label: "File Besar & Aplikasi", shortLabel: "Besar" },
    folderMap: { label: "Peta Folder", shortLabel: "Peta" },
    history: { label: "Riwayat", shortLabel: "Riwayat" },
    settings: { label: "Pengaturan", shortLabel: "Setelan" },
  },
  header: {
    searchPlaceholder: "Cari file atau aplikasi",
    searchAriaLabel: "Cari file atau aplikasi",
    clearSearchAriaLabel: "Hapus kata kunci pencarian",
    cancelScan: "Batalkan Scan",
    openSafetyPanel: "Panel Keamanan",
    closeSafetyPanel: "Tutup panel keamanan",
    scanningBadge: "Memindai",
    modeQuick: "Scan Cepat",
    modeCustom: "Scan Folder",
    modeDeep: "Scan Mendalam",
    compactCleanupAriaLabel: "Ringkasan pilihan pembersihan",
    selectedCountLabel: (count: number, size: string) =>
      `${count} dipilih (${size})`,
    noActiveScanScope: "Siap dipindai",
    quickScope: "Area Scan Cepat",
  },
  safety: {
    panelAriaLabel: "Panel penjelasan keamanan",
    emptyTitle: "Pilih item untuk diperiksa",
    emptyBody:
      "Klik baris atau ubin peta untuk melihat asal-usul file, aplikasi pemiliknya, dan apakah aman untuk dihapus.",
    labels: {
      safeToDelete: "Aman Dihapus",
      checkFirst: "Cek Dulu",
      containsLocked: "Berisi Terkunci",
      systemLocked: "Sistem Dikunci",
      activeApp: "Aplikasi Aktif",
    },
    metaPath: "Jalur lengkap",
    metaSize: "Ukuran di disk",
    metaModified: "Terakhir diubah",
    metaOwner: "Aplikasi pemilik",
    metaPublisher: "Penerbit",
    metaProcess: "Proses terkait",
    metaRule: "Aturan keamanan",
    cloudNotice:
      "Item ini berada di dalam folder sinkron OneDrive. Menghapus secara lokal juga dapat menghapusnya dari penyimpanan cloud kamu.",
    adminNotice:
      "Menghapus folder sisa di dalam Program Files akan meminta izin Administrator Windows (UAC).",
    lockedNotice:
      "Dikunci untuk menjaga Windows atau aplikasi aktif. Gunakan Pengaturan Uninstall Windows jika ingin menghapus aplikasinya.",
    devArtifactNotice:
      "Folder ini adalah artefak proyek dev (seperti node_modules, target, atau .venv). Ukurannya diringkas agar tidak membanjiri hasil Duplikat.",
    containsLockedNotice:
      "Folder ini memuat item sistem atau aplikasi aktif yang terlindungi. Buka di Peta Folder untuk meninjau sub-item yang aman secara terpisah.",
    browserCloseHint: (proc: string) =>
      `Tutup ${proc} terlebih dahulu sebelum membersihkan cache ini. Jika masih terbuka, LegaEuy akan melewatinya dengan aman.`,
    excludeFromScan: "Kecualikan dari Scan",
    excludeSuccess:
      "Berhasil ditambahkan ke Daftar Pengecualian dan dihapus dari tampilan aktif.",
    excludeErrorFallback: "Gagal menambahkan jalur ke Daftar Pengecualian.",
    selectedSummaryTitle: "Dipilih untuk Dibersihkan",
    selectedSummaryEmpty:
      "Centang item di Sampah, Duplikat, File Besar, atau Peta Folder untuk dibersihkan sekaligus.",
    selectedSummaryCount: (count: number) =>
      `${count} item dipilih lintas tab`,
    selectedRequiresAdmin:
      "Mencakup folder sisa terproteksi (Windows akan meminta izin UAC).",
    fullDuplicateWarning: (count: number) =>
      `${count} grup duplikat dipilih seluruhnya. Kamu akan diminta konfirmasi sebelum menghapus.`,
    permanentBtn: "Hapus Permanen...",
    recycleBtn: "Pindah ke Recycle Bin",
  },
  overview: {
    heroEyebrow: "Ringkasan penyimpanan",
    heroTitleEmpty: "Legakan ruang tanpa menebak file mana yang aman.",
    heroTitleScanned: (size: string) => `${size} siap ditinjau dan dibersihkan.`,
    heroSubtitleEmpty:
      "Jalankan Scan Cepat untuk memeriksa Downloads, file sementara, cache aplikasi, duplikat, dan program aktif dengan aman.",
    heroSubtitleScanned: (durationSec: string, count: number) =>
      `Scan terakhir selesai dalam ${durationSec} dtk dengan ${count} temuan siap ditinjau.`,
    runQuickScan: "Jalankan Scan Cepat",
    chooseDriveOrFolder: "Pilih Drive / Folder",
    rescanQuick: "Ulangi Scan Cepat",
    drivesHeading: "Drive Lokal",
    drivesEmpty: "Belum ada drive lokal yang terdeteksi.",
    driveUsedOfTotal: (used: string, total: string) =>
      `${used} terpakai dari ${total}`,
    driveAvailable: (avail: string) => `${avail} tersedia`,
    driveRemovable: "Eksternal",
    driveScanButton: (mount: string) => `Pindai ${mount}`,
    distributionHeading: "Distribusi Penyimpanan",
    distributionSubEmpty:
      "Jalankan pemindaian untuk melihat perbandingan File Sampah, Duplikat, dan File Besar di drive kamu.",
    distributionSubScanned:
      "Ringkasan temuan dari sesi pemindaian terbaru.",
    categoryJunk: "Sampah & Cache",
    categoryDuplicates: "Salinan Duplikat",
    categoryLarge: "File Besar & Aplikasi",
    categoryFolderMap: "Peta Folder",
    totalSafeReclaimable: "Estimasi Ruang Aman",
    totalSafeNote:
      "Cache developer, duplikat, file besar, dan item Peta Folder selalu tidak tercentang sampai kamu memilihnya.",
    reviewChecklistHeading: "Tinjauan Cepat",
    reviewOpen: "Tinjau",
    quickErrorPrefix: "Scan gagal:",
  },
  scanActivity: {
    phaseJunk: "Memeriksa Daftar Putih Sampah & Cache",
    phaseLargeAndApps: "Memeriksa Downloads & Aplikasi Terpasang",
    phaseScanningFiles: "Membaca Berkas & Folder",
    phaseDuplicates: "Mencocokkan Duplikat (BLAKE3)",
    phasePreparing: "Menyiapkan Pemindaian",
    durationLabel: (formatted: string) => `Durasi ${formatted}`,
    etaCalculating: "Estimasi sisa dihitung saat mencocokkan duplikat",
    etaRemaining: (formatted: string) => `Sekitar ${formatted} lagi`,
    filesChecked: (count: string, rate: string) =>
      `${count} file telah diperiksa (${rate} file/dtk).`,
    readingPrefix: "Membaca",
    cancelScan: "Batalkan Scan",
    startingLabel: "Memulai pemindaian...",
  },
  junk: {
    title: "File Sampah & Cache",
    subtitle:
      "Hanya folder temp, crash dump, shader, dan cache aplikasi dari daftar putih ketat. Cookies, login, sesi, dan Firefox Roaming tidak pernah disentuh.",
    emptyNotScanned:
      "Belum ada pemindaian aktif. Jalankan Scan Cepat untuk memeriksa file sementara, cache browser, dan cache developer.",
    emptyClean: "Tidak ditemukan file sampah pada lokasi yang dipindai.",
    emptyFilter: "Tidak ada item sampah yang cocok dengan filter atau pencarian ini.",
    tabs: {
      all: "Semua",
      browser: "Browser",
      apps: "Aplikasi Harian",
      system: "Sistem & Temp",
      dev: "Cache Developer",
      other: "Lainnya",
    },
    devNote:
      "Cache developer (npm, pnpm, Yarn, pip, Cargo, Gradle, NuGet) tidak tercentang otomatis agar proyek aktif tidak terganggu.",
    selectSafeVisible: "Centang Aman Terlihat",
    clearVisible: "Hapus Centang Terlihat",
    selectedInfo: (count: number, size: string) =>
      `${count} tercentang (${size})`,
    browserGuardNote: "Dilewati aman bila aplikasi masih terbuka",
    itemKindFolder: "Folder cache",
    itemKindFile: "File sementara",
  },
  duplicates: {
    title: "File Duplikat",
    subtitle:
      "Kecocokan isi 100% identik lewat verifikasi BLAKE3 3 tahap. Minimal satu salinan asli dipertahankan di tiap grup secara default.",
    emptyNotScanned:
      "Belum ada pemindaian aktif. Jalankan Scan Cepat atau pilih folder untuk mendeteksi file duplikat.",
    emptyClean: "Tidak ditemukan file duplikat pada lokasi yang dipindai.",
    emptyFilter: "Tidak ada grup duplikat yang cocok dengan pencarian atau filter saat ini.",
    selectAllExtras: "Pilih Semua Duplikat Ekstra",
    clearAllExtras: "Hapus Centang Ekstra",
    keepOriginal: "Disimpan (Asli)",
    setAsOriginal: "Simpan salinan ini",
    extraCopy: "Salinan ekstra",
    allowDeleteAllGroup: "Izinkan hapus seluruh salinan di grup ini",
    allCopiesSelectedWarning:
      "Seluruh salinan di grup ini dipilih. Kamu akan diminta konfirmasi sebelum menghapus.",
    lastCopyProtected:
      "Minimal satu salinan asli tetap dilindungi kecuali kamu membuka kunci hapus penuh untuk grup ini.",
    reclaimableLabel: (size: string) => `Dapat dilegakan: ${size}`,
    hashPrefix: (hash: string) => `BLAKE3: ${hash.slice(0, 12)}`,
    loadMoreGroups: (remaining: number) => `Tampilkan ${remaining} grup lagi`,
    showingGroups: (shown: number, total: number) =>
      `Menampilkan ${shown} dari ${total} grup`,
    cloudCopyBadge: "OneDrive",
    copyCount: (n: number) => `${n} salinan identik`,
    filterAll: "Semua Grup",
    filterLocalOnly: "Lokal Saja",
    filterCloudOnly: "Ada di OneDrive",
  },
  largeAndApps: {
    title: "File Besar & Aplikasi",
    subtitle:
      "Tinjau file besar, installer/arsip di Downloads, folder AppData, dan program aktif. Aplikasi terpasang di Program Files dan Programs per-pengguna tetap terkunci.",
    emptyNotScanned:
      "Belum ada pemindaian aktif. Jalankan Scan Cepat untuk menemukan file besar dan aplikasi terpasang.",
    emptyClean: "Tidak ada file besar atau sisa aplikasi yang melewati batas saat ini.",
    emptyFilter: "Tidak ada item yang cocok dengan filter atau pencarian ini.",
    filterAll: "Semua",
    filterSafe: "Aman Dihapus",
    filterCheck: "Cek Dulu",
    filterLocked: "Dikunci",
    sortSizeDesc: "Terbesar dulu",
    sortNameAsc: "Nama A-Z",
    selectSafeOnly: "Centang Aman Saja",
  },
  folderMap: {
    title: "Peta Folder",
    subtitle:
      "Jelajahi pemakaian ruang per folder. Klik baris atau ubin untuk detail keamanan, klik dua kali atau tekan Enter untuk membuka folder.",
    emptyNotScanned:
      "Peta folder belum tersedia. Jalankan Scan Cepat atau pilih drive/folder untuk melihat penggunaan ruang.",
    emptyFolder: "Folder ini kosong atau seluruh isinya dikecualikan.",
    emptySearch: "Tidak ada item di folder ini yang cocok dengan pencarian.",
    loadErrorPrefix: "Gagal membuka folder:",
    loading: "Memuat isi folder...",
    upButton: "Naik",
    upAriaLabel: "Kembali ke folder induk",
    breadcrumbAriaLabel: "Jalur navigasi folder",
    sortSizeDesc: "Terbesar dulu",
    sortNameAsc: "Nama A-Z",
    itemCountLabel: (count: string) => `${count} item`,
    devArtifactHint: "Folder proyek dev",
    syntheticHint: "Ruang OS terproteksi",
    containsLockedHint: "Mengandung item terkunci",
    openFolderAria: (name: string) => `Buka folder ${name}`,
    showMoreRows: (step: number, remaining: number) =>
      `Tampilkan ${Math.min(step, remaining)} lagi (sisa ${remaining})`,
    collapseRows: (step: number) => `Ringkas ke ${step}`,
    loadMorePage: (remaining: number) =>
      `Muat lebih banyak (sisa ${remaining})`,
    showingRows: (shown: number, total: number) =>
      `Menampilkan ${shown} dari ${total} item`,
    treemapTitle: "Peta Visual Folder",
    treemapHint: "Klik kotak untuk memilih. Klik dua kali folder untuk membukanya.",
    treemapShow: "Tampilkan Peta",
    treemapHide: "Sembunyikan Peta",
    treemapOthersLabel: (count: number) => `Lainnya (${count} item)`,
    treemapOthersHint: "Item kecil yang digabungkan",
    treemapOpenHint: "Klik 2x buka",
    treemapOpenFolder: "Buka Folder",
    treemapInspectDetails: "Lihat Detail",
    treemapLegendSafe: "Aman Dihapus",
    treemapLegendCheck: "Folder / Cek Dulu (klik 2x masuk)",
    treemapLegendContainsLocked: "Berisi Terkunci",
    treemapLegendLocked: "Sistem / Aplikasi Aktif",
    treemapLegendNote: "Warna membedakan folder. Ikon dan label menandai keamanan.",
  },
  history: {
    title: "Riwayat Pembersihan",
    subtitle:
      "Ringkasan sesi lokal yang tersimpan di %LocalAppData%\\LegaEuy\\history.json tanpa menyimpan daftar path file penuh.",
    sessionCount: (count: number, max: number) =>
      `${count} / ${max} sesi tersimpan`,
    clearAll: "Hapus Semua Riwayat",
    confirmClearAll: "Konfirmasi Hapus",
    clearSuccess: "Seluruh riwayat pembersihan berhasil dihapus.",
    clearErrorFallback: "Gagal menghapus riwayat pembersihan.",
    emptyTitle: "Belum ada riwayat pembersihan",
    emptyBody:
      "Sesi pembersihan Recycle Bin atau Hapus Permanen yang selesai akan tercatat di sini lengkap dengan rincian per kategori.",
    skippedCount: (count: number) => `${count} dilewati`,
    itemsCleaned: (count: number) => `${count} item dibersihkan`,
    catJunk: "Sampah",
    catDuplicate: "Duplikat",
    catLarge: "File Besar",
    catFolderMap: "Peta Folder",
    legacyNote: "Catatan lama (tanpa rincian kategori)",
  },
  settings: {
    title: "Pengaturan",
    languageHeading: "Bahasa",
    languageSub:
      "Pilih bahasa tampilan yang kamu sukai. Perubahan langsung berlaku tanpa perlu scan ulang.",
    langEnTitle: "English (Default)",
    langEnDesc: "Use English across menus, safety notes, and reports.",
    langIdTitle: "Bahasa Indonesia",
    langIdDesc:
      "Gunakan Bahasa Indonesia di seluruh menu, panel keamanan, dan laporan.",
    themeHeading: "Tema Tampilan",
    themeSub:
      "Pilih permukaan yang paling nyaman untuk ruang kerjamu. Kedua tema memenuhi standar kontras WCAG AA dengan warna aksen khusus tombol aksi.",
    themeDarkTitle: "Warm Espresso Night",
    themeDarkDesc:
      "Permukaan arang hangat dengan aksen biru-teal cerah untuk ruangan redup.",
    themeLightTitle: "Warm Daylight (Bawaan)",
    themeLightDesc:
      "Latar linen hangat, kartu putih bersih, dan aksen cobalt-teal khusus aksi.",
    thresholdsHeading: "Ambang Batas Pemindaian",
    thresholdsSub:
      "Perubahan ambang batas berlaku pada sesi pemindaian berikutnya.",
    minLargeLabel: "Ukuran minimum File Besar (MB)",
    minDupLabel: "Ukuran minimum File Duplikat (KB)",
    saveThresholds: "Simpan Ambang Batas",
    thresholdsSaved: "Pengaturan ambang batas berhasil disimpan secara lokal.",
    thresholdsErrorFallback: "Gagal menyimpan pengaturan ke penyimpanan lokal.",
    excludeHeading: "Daftar Pengecualian",
    excludeSub:
      "Folder atau file di daftar ini dilewati sejak pemindaian dan tidak akan dihapus oleh LegaEuy. Perubahan berlaku penuh pada pemindaian berikutnya.",
    addFolder: "Tambah Folder",
    addFile: "Tambah File",
    pickFolderTitle: "Pilih folder untuk dikecualikan dari scan",
    pickFileTitle: "Pilih file untuk dikecualikan dari scan",
    excludeEmpty:
      'Belum ada folder atau file yang dikecualikan. Kamu juga bisa memakai tombol "Kecualikan dari Scan" di Panel Keamanan saat menyorot item.',
    removeExcludeAria: (path: string) => `Hapus pengecualian ${path}`,
    excludeAdded:
      "Jalur berhasil ditambahkan ke Daftar Pengecualian dan berlaku penuh pada scan berikutnya.",
    excludeRemoved: "Jalur dihapus dari Daftar Pengecualian.",
    excludeAddErrorFallback: "Gagal menambahkan jalur ke Daftar Pengecualian.",
    excludeRemoveErrorFallback: "Gagal menghapus jalur dari Daftar Pengecualian.",
  },
  modals: {
    confirmTitlePermanent: "Konfirmasi Hapus Permanen",
    confirmTitleRecycle: "Konfirmasi Pindah ke Recycle Bin",
    closeConfirmAria: "Tutup dialog konfirmasi",
    confirmLeadPrefix: "Kamu akan memproses",
    confirmLeadMid: "dengan total ukuran",
    confirmLeadSuffix: "lintas kategori berikut:",
    catJunk: "File Sampah",
    catDuplicate: "File Duplikat",
    catLarge: "File Besar & Sisa Aplikasi",
    catFolderMap: "Peta Folder",
    permanentWarningStrong: "Peringatan Penghapusan Permanen:",
    permanentWarningBody:
      "Item yang dihapus dengan metode ini langsung dibuang dari disk, tidak masuk ke Recycle Bin, dan tidak dapat dipulihkan kembali.",
    recycleNote:
      "Seluruh item akan dipindahkan ke Recycle Bin Windows sehingga masih bisa kamu pulihkan sewaktu-waktu.",
    threatenedDupTitle: (count: number) =>
      `Konfirmasi Hapus Seluruh Salinan Duplikat (${count} grup):`,
    threatenedDupBody:
      "Pilihan folder atau file saat ini mencakup seluruh salinan pada grup berikut tanpa menyisakan satu pun salinan asli:",
    threatenedDupCheckbox: (count: number) =>
      `Saya mengerti dan menyetujui penghapusan seluruh salinan pada ${count} grup duplikat di atas.`,
    alreadyUnlockedTitle: "Hapus Penuh Grup Duplikat:",
    alreadyUnlockedBody: (count: number) =>
      `Seluruh salinan pada ${count} grup duplikat ikut dipilih untuk dihapus tanpa menyisakan salinan asli.`,
    adminNote:
      "Daftar ini mencakup folder sisa di lokasi terlindungi (seperti Program Files). Windows akan menampilkan jendela persetujuan Administrator (UAC) saat eksekusi berjalan.",
    progressStatus: (processed: number, total: number, name: string) =>
      `Memproses ${processed} dari ${total}: ${name}`,
    processingBtn: "Sedang Memproses...",
    submitPermanent: "Hapus Permanen Sekarang",
    submitRecycle: "Pindahkan ke Recycle Bin",
    reportTitle: "Ringkasan Pembersihan",
    reportCloseAria: "Tutup ringkasan pembersihan",
    reportReclaimedLabel: "Ruang yang dilegakan",
    reportModeLabel: "Metode",
    reportSucceededLabel: (count: number) =>
      `${count} item berhasil diproses`,
    reportSkippedHeading: (count: number) =>
      `Item dilewati (${count})`,
    reportNoSkipped: "Seluruh item terpilih selesai diproses tanpa ada yang dilewati.",
    reportDoneBtn: "Selesai",
    targetTitle: "Pilih Target Pemindaian",
    targetCloseAria: "Tutup dialog target pemindaian",
    targetSubtitle:
      "Jalankan scan mendalam pada drive lokal atau periksa satu folder tertentu.",
    targetDrivesHeading: "Pindai Drive Lokal (Scan Mendalam)",
    targetDriveMeta: (used: string, total: string, fs: string) =>
      `${used} / ${total} (${fs})`,
    targetCustomHeading: "Pindai Folder Spesifik",
    targetCustomPlaceholder: "Contoh: D:\\Proyek atau C:\\Users\\Nama\\Videos",
    targetBrowseBtn: "Pilih Folder",
    targetBrowseTitle: "Pilih folder untuk dipindai",
    targetStartCustomBtn: "Pindai Folder Ini",
    targetErrorEmpty: "Masukkan atau pilih jalur folder terlebih dahulu.",
  },
  errors: {
    noActiveScanResult: "Belum ada hasil pemindaian aktif.",
    explorerFailed: "Gagal membuka File Explorer.",
    uninstallFailed: "Gagal membuka Pengaturan Uninstall Windows.",
    cleanupFailed:
      "Pembersihan gagal. Periksa daftar item dilewati atau coba lagi.",
    scanCancelled: "Pemindaian dibatalkan.",
  },
};
