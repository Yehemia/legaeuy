import type { LanguageMode, ScanItem, SkippedCleanupItem } from "../ipc/types";

export interface LocalizedExplanation {
  headline: string;
  detail: string;
}

const JUNK_LABELS: Record<string, { en: string; id: string }> = {
  "SR-JNK-TEMP": { en: "Windows temporary files", id: "File sementara Windows" },
  "SR-JNK-CHROME": { en: "Google Chrome cache", id: "Cache Google Chrome" },
  "SR-JNK-EDGE": { en: "Microsoft Edge cache", id: "Cache Microsoft Edge" },
  "SR-JNK-BRAVE": { en: "Brave Browser cache", id: "Cache Brave Browser" },
  "SR-JNK-VIVALDI": { en: "Vivaldi cache", id: "Cache Vivaldi" },
  "SR-JNK-OPERA": { en: "Opera / Opera GX cache", id: "Cache Opera / Opera GX" },
  "SR-JNK-FIREFOX": { en: "Mozilla Firefox cache", id: "Cache Mozilla Firefox" },
  "SR-JNK-APP-DISCORD": { en: "Discord cache", id: "Cache Discord" },
  "SR-JNK-APP-SPOTIFY": { en: "Spotify cache", id: "Cache Spotify" },
  "SR-JNK-APP-VSCODE": { en: "VS Code cache", id: "Cache VS Code" },
  "SR-JNK-APP-STEAM": { en: "Steam web cache", id: "Cache web Steam" },
  "SR-JNK-APP-TEAMS": { en: "Microsoft Teams cache", id: "Cache Microsoft Teams" },
  "SR-JNK-MSIX-CACHE": { en: "Microsoft Store app cache", id: "Cache aplikasi Microsoft Store" },
  "SR-JNK-CRASHDUMP": { en: "Windows crash dump files", id: "File crash dump Windows" },
  "SR-JNK-DXCACHE": { en: "GPU shader cache", id: "Cache shader GPU" },
  "SR-JNK-DEV-NPM": { en: "npm package cache", id: "Cache paket npm" },
  "SR-JNK-DEV-PNPM": { en: "pnpm store cache", id: "Cache store pnpm" },
  "SR-JNK-DEV-YARN": { en: "Yarn package cache", id: "Cache paket Yarn" },
  "SR-JNK-DEV-PIP": { en: "pip package cache", id: "Cache paket pip" },
  "SR-JNK-DEV-CARGO": { en: "Cargo crate cache", id: "Cache crate Cargo" },
  "SR-JNK-DEV-GRADLE": { en: "Gradle build cache", id: "Cache build Gradle" },
  "SR-JNK-DEV-NUGET": { en: "NuGet package cache", id: "Cache paket NuGet" },
};

export const ALL_KNOWN_RULE_CODES = [
  "SR-SYS-WIN",
  "SR-SYS-BOOT",
  "SR-SYS-VOL",
  "SR-SYS-MEM",
  "SR-SYS-MSFT",
  "SR-APP-WIN32",
  "SR-APP-MSIX",
  "SR-APP-EXE-PF",
  "SR-APP-APPDATA",
  "SR-TREE-CONTAINS-LOCKED",
  "SR-CLD-PLACEHOLDER",
  "SR-CLD-LOCAL",
  "SR-DL-PORTABLE",
  "SR-DL-INST-INSTALLED",
  "SR-DL-INST-UNINSTALLED",
  "SR-DL-ARCHIVE-EXTRACTED",
  "SR-DL-ARCHIVE-ONLY",
  "SR-ORP-PROGFILES",
  "SR-DUP-ORIGINAL",
  "SR-DUP-EXTRA",
  "SR-DEV-GIT",
  "SR-DEV-ARTIFACT",
  "SR-FALLBACK",
  ...Object.keys(JUNK_LABELS),
] as const;

export function localizeExplanation(
  item: ScanItem,
  lang: LanguageMode,
): LocalizedExplanation {
  const code = item.explanation.ruleCode;
  const appName = item.explanation.owningAppName;
  const isEn = lang === "en";

  const junk = JUNK_LABELS[code];
  if (junk) {
    if (code.startsWith("SR-JNK-DEV-")) {
      return isEn
        ? {
            headline: `${junk.en} can be rebuilt anytime.`,
            detail:
              "Developer caches are unchecked by default so active projects stay fast. Removing them only clears cached downloads, not your project source files.",
          }
        : {
            headline: `${junk.id} dapat diunduh ulang kapan saja.`,
            detail:
              "Cache developer tidak tercentang otomatis agar proyek aktif tetap cepat. Menghapusnya hanya membuang unduhan sementara, bukan kode sumber proyekmu.",
          };
    }
    if (item.associatedProcess) {
      return isEn
        ? {
            headline: `${junk.en} is safe to clean.`,
            detail: `Cookies, saved logins, settings, and sessions are never touched. Close ${item.associatedProcess} first so LegaEuy can clean this folder safely.`,
          }
        : {
            headline: `${junk.id} aman untuk dibersihkan.`,
            detail: `Cookies, login tersimpan, pengaturan, dan sesi tidak pernah disentuh. Tutup ${item.associatedProcess} terlebih dahulu agar folder ini dapat dibersihkan dengan aman.`,
          };
    }
    return isEn
      ? {
          headline: `${junk.en} is safe to clean.`,
          detail:
            "This folder only holds temporary or regenerated files. Removing it does not delete your personal documents or login sessions.",
        }
      : {
          headline: `${junk.id} aman untuk dibersihkan.`,
          detail:
            "Folder ini hanya berisi berkas sementara atau yang dapat dibuat ulang. Menghapusnya tidak mengganggu dokumen pribadi maupun sesi login.",
        };
  }

  switch (code) {
    case "SR-SYS-WIN":
      return isEn
        ? {
            headline: "Protected Windows system area.",
            detail:
              "This location holds core Windows files, drivers, or system libraries (.dll, .sys). Deletion is locked so Windows keeps running normally.",
          }
        : {
            headline: "Area sistem Windows & terproteksi.",
            detail:
              "Lokasi ini berisi komponen inti Windows, driver, dan pustaka sistem (.dll, .sys). Penghapusan dikunci mutlak agar Windows tetap bisa berjalan normal.",
          };
    case "SR-SYS-BOOT":
      return isEn
        ? {
            headline: "Windows boot and recovery files.",
            detail:
              "Boot and recovery folders are strictly locked so your PC never fails to start.",
          }
        : {
            headline: "Berkas boot dan pemulihan Windows.",
            detail:
              "Folder dan berkas boot dikunci mutlak agar laptop tidak gagal menyala.",
          };
    case "SR-SYS-VOL":
      return isEn
        ? {
            headline: "NTFS volume metadata and restore data.",
            detail:
              "System Volume Information, Recycle Bin, and Config.Msi are managed by Windows and cannot be deleted manually.",
          }
        : {
            headline: "Metadata volume NTFS dan titik pemulihan.",
            detail:
              "Folder sistem NTFS, Recycle Bin, dan Config.Msi dikelola langsung oleh Windows dan tidak boleh dihapus manual.",
          };
    case "SR-SYS-MEM":
      return isEn
        ? {
            headline: "Windows virtual memory or hibernation file.",
            detail:
              "Used directly by the Windows kernel for virtual memory and sleep/hibernation, so manual deletion is locked.",
          }
        : {
            headline: "Berkas memori virtual atau hibernasi Windows.",
            detail:
              "Berkas ini dipakai langsung oleh kernel Windows untuk memori virtual dan mode tidur/hibernasi, sehingga tidak boleh dihapus manual.",
          };
    case "SR-SYS-MSFT":
      return isEn
        ? {
            headline: "Core Microsoft Windows service and profile data.",
            detail:
              "Used by built-in Windows services or Microsoft system packages, so this folder is strictly locked.",
          }
        : {
            headline: "Komponen layanan dan profil inti Microsoft Windows.",
            detail:
              "Folder ini dipakai layanan bawaan Windows atau paket sistem Microsoft sehingga dikunci mutlak.",
          };
    case "SR-APP-WIN32": {
      const name = appName || item.displayName;
      return isEn
        ? {
            headline: `Part of active app ${name}.`,
            detail: `Used by ${name}, which is still installed in Windows. Manual deletion is locked to prevent breaking the program. Use Windows Uninstall Settings below if you no longer need it.`,
          }
        : {
            headline: `Bagian dari aplikasi aktif ${name}.`,
            detail: `Folder ini digunakan oleh ${name} yang masih terpasang di Windows. Penghapusan manual dikunci supaya program tidak gagal dibuka. Gunakan tombol Buka Pengaturan Uninstall Windows di bawah bila ingin menghapusnya.`,
          };
    }
    case "SR-APP-MSIX": {
      const name = appName || item.displayName;
      return isEn
        ? {
            headline: appName
              ? `Microsoft Store package data for ${name}.`
              : "Microsoft Store (MSIX) package folder.",
            detail:
              "Contains installed Microsoft Store app data. Use Windows Installed Apps settings to uninstall it cleanly.",
          }
        : {
            headline: appName
              ? `Folder paket Microsoft Store milik ${name}.`
              : "Folder paket aplikasi Microsoft Store (MSIX).",
            detail:
              "Folder ini memuat data aplikasi Microsoft Store yang terpasang. Gunakan Pengaturan Aplikasi Windows untuk menghapus aplikasi terkait dengan aman.",
          };
    }
    case "SR-APP-EXE-PF":
      return isEn
        ? {
            headline: "Active program folder is locked.",
            detail:
              "This folder contains executable program files (.exe, .sys, or .com) or a running per-user app. Manual deletion is locked to keep installed software intact.",
          }
        : {
            headline: "Folder program aktif terkunci.",
            detail:
              "Folder ini berisi berkas program (.exe, .sys, atau .com) atau proses aplikasi yang sedang berjalan. Penghapusan manual dikunci demi mencegah program penting rusak.",
          };
    case "SR-APP-APPDATA":
      return isEn
        ? {
            headline: "App data inside AppData needs a quick check.",
            detail:
              "AppData folders often hold local databases, settings, or login sessions. LegaEuy never marks them safe to delete automatically.",
          }
        : {
            headline: "Data aplikasi di dalam AppData perlu dicek dulu.",
            detail:
              "Folder di dalam AppData sering menyimpan database lokal, konfigurasi, atau sesi login aplikasi. LegaEuy tidak menandainya aman dihapus secara otomatis.",
          };
    case "SR-TREE-CONTAINS-LOCKED":
      return isEn
        ? {
            headline: "This folder contains protected system or active app items.",
            detail:
              "Whole-folder deletion is locked so nothing critical inside breaks. Open this folder to inspect cleanable subfolders individually.",
          }
        : {
            headline:
              "Folder ini memuat file sistem atau aplikasi aktif di dalamnya.",
            detail:
              "Penghapusan utuh dikunci agar aplikasi atau komponen Windows di dalamnya tidak rusak. Buka folder ini untuk meninjau sub-item yang aman dibersihkan secara terpisah.",
          };
    case "SR-CLD-PLACEHOLDER":
      return isEn
        ? {
            headline: "Stored in OneDrive cloud only.",
            detail:
              "This file is a cloud-only placeholder and does not use full local disk space. LegaEuy skipped reading its contents to avoid triggering downloads.",
          }
        : {
            headline: "Berkas hanya tersimpan di cloud OneDrive.",
            detail:
              "Berkas ini berstatus cloud-only dan tidak memakai ruang penuh di disk lokal. LegaEuy melewatkan pembacaan isinya agar tidak memicu unduhan otomatis.",
          };
    case "SR-CLD-LOCAL":
      return isEn
        ? {
            headline: "Inside a OneDrive synced folder.",
            detail:
              "Deleting this file locally may also delete it from your OneDrive cloud storage when online. Double-check before continuing.",
          }
        : {
            headline: "Berada di dalam folder yang tersinkron ke OneDrive.",
            detail:
              "Menghapus berkas ini dari laptop juga dapat menghapusnya dari penyimpanan OneDrive milikmu saat tersambung ke internet. Periksa kembali sebelum melanjutkan.",
          };
    case "SR-DL-PORTABLE":
      return isEn
        ? {
            headline: "May contain a portable app run without installing.",
            detail:
              "An executable (.exe) was found inside this folder without a matching Windows install entry. Confirm you no longer need the portable app or game before deleting.",
          }
        : {
            headline:
              "Folder ini berisi program yang mungkin dijalankan langsung tanpa instalasi.",
            detail:
              "Ditemukan berkas aplikasi (.exe) di dalam folder ini yang tidak tercatat di daftar instalasi Windows. Pastikan program atau game portable di dalamnya sudah tidak kamu perlukan sebelum menghapus.",
          };
    case "SR-DL-INST-INSTALLED":
      return isEn
        ? {
            headline: "Installer file for an already installed app.",
            detail: appName
              ? `${appName} is already installed in Windows. Deleting this installer in Downloads only frees the setup file and leaves the app intact.`
              : "The matching app is already installed in Windows. Deleting this installer only removes the setup file.",
          }
        : {
            headline: "File mentahan installer untuk aplikasi yang sudah terpasang.",
            detail: appName
              ? `Program ${appName} sudah terinstal di laptopmu. Menghapus file installer di folder Downloads ini hanya membuang berkas pemasangnya dan tidak mengganggu aplikasi yang sudah terpasang.`
              : "Program terkait sudah terinstal di laptopmu. Menghapus file installer ini hanya membuang berkas pemasangnya.",
          };
    case "SR-DL-INST-UNINSTALLED":
      return isEn
        ? {
            headline: "Installer in Downloads did not match an installed app.",
            detail:
              "No matching app was found in Windows Installed Apps, or this may be a standalone tool. Check before deleting.",
          }
        : {
            headline:
              "File installer atau program di Downloads belum cocok dengan aplikasi terpasang.",
            detail:
              "Program untuk berkas ini belum ditemukan di daftar aplikasi terpasang Windows, atau mungkin merupakan aplikasi mandiri (portable). Periksa dulu sebelum menghapus.",
          };
    case "SR-DL-ARCHIVE-EXTRACTED":
      return isEn
        ? {
            headline: "Archive that already has an extracted folder nearby.",
            detail:
              "A non-empty folder with the same name exists in Downloads. Once you confirm the extracted files look complete, this archive is safe to delete.",
          }
        : {
            headline: "File arsip yang sudah memiliki folder hasil ekstrak.",
            detail:
              "Ditemukan folder berisi berkas dengan nama yang sama di direktori Downloads. Jika isi hasil ekstraknya sudah sesuai, arsip mentahan ini aman dihapus.",
          };
    case "SR-DL-ARCHIVE-ONLY":
      return isEn
        ? {
            headline: "Archive or ISO with no extracted folder nearby.",
            detail:
              "Make sure its contents are backed up or no longer needed before deleting.",
          }
        : {
            headline: "File arsip atau ISO yang belum terlihat diekstrak.",
            detail:
              "Belum ditemukan folder hasil ekstrak bernama sama di sebelahnya. Pastikan isi arsip ini sudah kamu cadangkan atau tidak diperlukan lagi sebelum menghapus.",
          };
    case "SR-ORP-PROGFILES":
      return isEn
        ? {
            headline: "Leftover folder in Program Files after uninstall.",
            detail:
              "Does not match any active app in Windows, is not used by a running process, and contains no executable files (.exe, .sys, or .com). Removing it prompts Administrator permission (UAC).",
          }
        : {
            headline: "Folder sisa bekas uninstall di Program Files.",
            detail:
              "Folder ini tidak cocok dengan aplikasi aktif di Windows, tidak sedang digunakan proses apa pun, dan tidak lagi berisi berkas program (.exe, .sys, atau .com). Menghapusnya akan meminta izin Administrator (UAC).",
          };
    case "SR-DUP-ORIGINAL":
      return isEn
        ? {
            headline: "Primary original copy kept automatically.",
            detail:
              "LegaEuy picked this file as the original for an identical duplicate group. At least one copy stays protected so you do not lose the file.",
          }
        : {
            headline: "Salinan asli utama yang dipertahankan otomatis.",
            detail:
              "LegaEuy memilih berkas ini sebagai salinan asli untuk grup duplikat identik. Minimal satu salinan wajib dipertahankan agar datamu tidak hilang seluruhnya.",
          };
    case "SR-DUP-EXTRA":
      return isEn
        ? {
            headline: "Identical duplicate of a protected original copy.",
            detail:
              "Verified 100% identical via full BLAKE3 content hashing. Removing this extra copy still leaves the original safe on disk.",
          }
        : {
            headline: "Salinan duplikat identik dengan berkas asli yang dipertahankan.",
            detail:
              "Isi berkas ini terbukti 100% identik lewat pemeriksaan sidik jari BLAKE3 penuh. Menghapus salinan ekstra ini tetap menyisakan salinan aslinya di disk.",
          };
    case "SR-DEV-GIT":
      return isEn
        ? {
            headline: "Git repository history (.git) inside a project.",
            detail:
              "Stores all commits and branches for this repository. Confirm you no longer need its version history before deleting.",
          }
        : {
            headline: "Folder riwayat Git (.git) dalam proyek.",
            detail:
              "Menyimpan seluruh riwayat commit dan cabang repositori Git ini. Pastikan kamu tidak lagi membutuhkan riwayat versi proyek sebelum menghapusnya.",
          };
    case "SR-DEV-ARTIFACT":
      return isEn
        ? {
            headline: `Developer build or dependency folder (${item.displayName}).`,
            detail:
              "Total size is summed accurately without flooding Duplicates with thousands of tiny files. Usually safe to regenerate, but make sure the project is inactive first.",
          }
        : {
            headline: `Folder artefak pengembangan (${item.displayName}).`,
            detail:
              "Ukuran total folder dihitung akurat tanpa memecah ribuan berkas kecilnya ke daftar duplikat. Umumnya dapat dibangun atau diunduh ulang, tetapi pastikan proyek terkait tidak sedang aktif sebelum menghapus.",
          };
    case "SR-FALLBACK":
      return isEn
        ? {
            headline: "Check manually before deleting.",
            detail:
              "This item is neither allowlisted junk nor a locked system file. Make sure you no longer need it before removing it.",
          }
        : {
            headline: "Perlu diperiksa manual sebelum dihapus.",
            detail:
              "Berkas ini tidak termasuk kategori sampah otomatis maupun sistem terkunci. Pastikan kamu sudah tidak membutuhkannya sebelum menghapus.",
          };
    default:
      return {
        headline: item.explanation.headline,
        detail: item.explanation.detail,
      };
  }
}

export function localizeSkippedReason(
  skipped: SkippedCleanupItem,
  lang: LanguageMode,
): string {
  const isEn = lang === "en";
  switch (skipped.reasonCode) {
    case "browserRunning":
      return isEn
        ? "The related app is still running. Close it first so its cache folder can be cleaned safely."
        : "Aplikasi terkait masih terbuka. Tutup terlebih dahulu agar folder cache dapat dibersihkan dengan aman.";
    case "fileInUse":
      return isEn
        ? "This file or folder is currently in use by another process."
        : "Berkas atau folder sedang digunakan oleh aplikasi atau proses lain.";
    case "uacCancelled":
      return isEn
        ? "Administrator permission (UAC) request was cancelled."
        : "Permintaan izin Administrator (UAC) dibatalkan oleh pengguna.";
    case "permissionDenied":
      return isEn
        ? "Access was denied by Windows or blocked by a safety check."
        : "Akses ditolak oleh Windows atau diblokir oleh pemeriksaan keamanan.";
    case "notFound":
      return isEn
        ? "This file or folder no longer exists at its original location."
        : "Berkas atau folder sudah tidak ditemukan di lokasi asalnya.";
    case "excludedByUser":
      return isEn
        ? "Skipped because this item (or a file inside it) is in your Exclusion List."
        : "Dilewati karena item ini (atau berkas di dalamnya) ada di Daftar Pengecualian kamu.";
    default:
      return skipped.userMessage;
  }
}

export function localizeFolderNodeLabel(
  label: string,
  flags: { isVirtualQuickRoot?: boolean; isSyntheticSummary?: boolean },
  lang: LanguageMode,
): string {
  if (flags.isVirtualQuickRoot) {
    return lang === "en" ? "Quick Scan Areas" : "Area Scan Cepat";
  }
  if (flags.isSyntheticSummary) {
    return lang === "en"
      ? "Windows System & Protected Area"
      : "Area Sistem Windows & Terproteksi";
  }
  return label;
}
