pub mod app_registry;
pub mod downloads_inspect;
pub mod rules;

use std::path::{Path, PathBuf};

use crate::models::{SafetyExplanation, SafetyLevel};
use crate::scanner::walker::{is_path_under_root, is_under_any_root};

use app_registry::{AppIndex, AppSource};
use downloads_inspect::{
    dir_contains_binary_extensions, find_extracted_sibling_dir, is_archive_or_image,
    is_installer_extension, looks_like_installer, read_pe_version_info, PeVersionInfo,
};
use rules::{
    is_direct_program_files_subfolder, is_inside_appdata, is_inside_downloads,
    is_inside_per_user_programs, is_inside_program_files, is_msix_allowlisted_cache,
    match_junk_allowlist, match_system_lock, ClassificationEnv,
};

/// Role of an item inside a confirmed BLAKE3 duplicate group.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Default)]
pub enum DuplicateRole {
    #[default]
    None,
    /// Primary copy preserved automatically (`SR-DUP-ORIGINAL`).
    Original,
    /// Extra duplicate copy (`SR-DUP-EXTRA`).
    Extra,
}

/// Input parameters for [`classify_item`].
#[derive(Debug, Clone)]
pub struct ClassifyInput<'a> {
    pub path: &'a Path,
    pub is_directory: bool,
    pub is_cloud_placeholder: bool,
    pub is_cloud_synced: bool,
    pub duplicate_role: DuplicateRole,
    /// Executable paths of currently running processes (used to avoid flagging running targets).
    pub active_process_paths: &'a [PathBuf],
    /// Optional PE version metadata override for deterministic testing without live PE binaries.
    pub pe_override: Option<PeVersionInfo>,
}

impl<'a> ClassifyInput<'a> {
    pub fn file(path: &'a Path) -> Self {
        Self {
            path,
            is_directory: false,
            is_cloud_placeholder: false,
            is_cloud_synced: false,
            duplicate_role: DuplicateRole::None,
            active_process_paths: &[],
            pe_override: None,
        }
    }

    pub fn dir(path: &'a Path) -> Self {
        Self {
            path,
            is_directory: true,
            is_cloud_placeholder: false,
            is_cloud_synced: false,
            duplicate_role: DuplicateRole::None,
            active_process_paths: &[],
            pe_override: None,
        }
    }
}

/// Deterministic classification output ready to attach to a [`crate::models::ScanItem`].
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ClassificationResult {
    pub safety_level: SafetyLevel,
    pub explanation: SafetyExplanation,
    pub associated_process: Option<String>,
    pub default_checked: bool,
}

/// Evaluates `input` using the 7-level Strict Precedence safety matrix in `docs/SAFETY-RULES.md`.
pub fn classify_item(
    input: &ClassifyInput<'_>,
    env: &ClassificationEnv,
    app_index: &AppIndex,
) -> ClassificationResult {
    let path = input.path;

    // -------------------------------------------------------------------------
    // Priority 1: Absolute OS System Lock (SR-SYS-*) -> Locked
    // -------------------------------------------------------------------------
    if let Some(rule_code) = match_system_lock(path, env) {
        return locked_system_result(rule_code);
    }

    // -------------------------------------------------------------------------
    // Priority 2: Active Registered Win32 / MSIX Apps (SR-APP-WIN32, SR-APP-MSIX, SR-APP-EXE-PF)
    // -------------------------------------------------------------------------
    if let Some(app_match) = app_index.find_owner_for_path(path) {
        let is_msix_cache =
            app_match.source == AppSource::MsixPackage && is_msix_allowlisted_cache(path, env);
        if !is_msix_cache {
            let (rule_code, detail) = match app_match.source {
                AppSource::Win32Registry => (
                    "SR-APP-WIN32",
                    format!(
                        "Folder ini digunakan oleh {} yang masih terpasang di Windows. Penghapusan manual dikunci supaya program tidak gagal dibuka. Jika aplikasi ini sudah jarang kamu pakai, gunakan tombol Buka Pengaturan Uninstall Windows di bawah.",
                        app_match.display_name
                    ),
                ),
                AppSource::MsixPackage => (
                    "SR-APP-MSIX",
                    format!(
                        "Folder ini dimiliki oleh aplikasi Microsoft Store {} yang masih aktif. Gunakan Pengaturan Aplikasi Windows jika ingin menghapus aplikasi ini dengan bersih.",
                        app_match.display_name
                    ),
                ),
            };
            return ClassificationResult {
                safety_level: SafetyLevel::Locked,
                explanation: SafetyExplanation {
                    headline: format!("Bagian dari aplikasi aktif {}.", app_match.display_name),
                    detail,
                    owning_app_name: Some(app_match.display_name),
                    owning_publisher: app_match.publisher,
                    rule_code: rule_code.to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: true,
                },
                associated_process: None,
                default_checked: false,
            };
        }
    }

    // SR-APP-EXE-PF: unregistered folder inside Program Files or %LocalAppData%\Programs
    // that still holds .exe / .sys / .com (or has a running process inside it).
    if input.is_directory {
        let in_pf = is_inside_program_files(path, env);
        let in_per_user_programs = !in_pf && is_inside_per_user_programs(path, env);
        if in_pf && dir_contains_binary_extensions(path, &["exe", "sys", "com"], 5) {
            return ClassificationResult {
                safety_level: SafetyLevel::Locked,
                explanation: SafetyExplanation {
                    headline: "Folder program aktif di dalam Program Files.".to_string(),
                    detail: "Folder ini tidak tercatat jelas di daftar Uninstall Windows, tetapi masih berisi berkas program (.exe, .sys, atau .com). Penghapusan dikunci demi mencegah program penting rusak.".to_string(),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: "SR-APP-EXE-PF".to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: true,
                },
                associated_process: None,
                default_checked: false,
            };
        }
        if in_per_user_programs {
            let has_running = input
                .active_process_paths
                .iter()
                .any(|proc_path| is_path_under_root(proc_path, path));
            if has_running || dir_contains_binary_extensions(path, &["exe", "sys", "com"], 5) {
                return ClassificationResult {
                    safety_level: SafetyLevel::Locked,
                    explanation: SafetyExplanation {
                        headline: "Folder program aktif di dalam AppData\\Local\\Programs."
                            .to_string(),
                        detail: "Folder ini berisi berkas program (.exe, .sys, atau .com) atau proses aplikasi per-pengguna yang sedang berjalan. Penghapusan manual dikunci demi mencegah program penting rusak.".to_string(),
                        owning_app_name: None,
                        owning_publisher: None,
                        rule_code: "SR-APP-EXE-PF".to_string(),
                        is_cloud_synced: false,
                        requires_admin_to_clean: false,
                        can_open_uninstaller: true,
                    },
                    associated_process: None,
                    default_checked: false,
                };
            }
        }
    }

    // -------------------------------------------------------------------------
    // Priority 3: Cloud Sync / OneDrive (SR-CLD-*) -> CheckFirst (overrides Downloads & Duplicates)
    // -------------------------------------------------------------------------
    if input.is_cloud_placeholder {
        return ClassificationResult {
            safety_level: SafetyLevel::CheckFirst,
            explanation: SafetyExplanation {
                headline: "Berkas hanya tersimpan di cloud OneDrive.".to_string(),
                detail: "Berkas ini berstatus cloud-only dan tidak memakai ruang penuh di disk lokal. LegaEuy melewatkan pembacaan isinya agar tidak memicu unduhan otomatis.".to_string(),
                owning_app_name: None,
                owning_publisher: None,
                rule_code: "SR-CLD-PLACEHOLDER".to_string(),
                is_cloud_synced: true,
                requires_admin_to_clean: false,
                can_open_uninstaller: false,
            },
            associated_process: None,
            default_checked: false,
        };
    }

    let is_cloud = input.is_cloud_synced || is_under_any_root(path, &env.cloud_roots);
    if is_cloud {
        return ClassificationResult {
            safety_level: SafetyLevel::CheckFirst,
            explanation: SafetyExplanation {
                headline: "Berada di dalam folder yang tersinkron ke OneDrive.".to_string(),
                detail: "Menghapus berkas ini dari laptop juga dapat menghapusnya dari penyimpanan OneDrive milikmu saat tersambung ke internet. Periksa kembali sebelum melanjutkan.".to_string(),
                owning_app_name: None,
                owning_publisher: None,
                rule_code: "SR-CLD-LOCAL".to_string(),
                is_cloud_synced: true,
                requires_admin_to_clean: false,
                can_open_uninstaller: false,
            },
            associated_process: None,
            default_checked: false,
        };
    }

    // -------------------------------------------------------------------------
    // Priority 4: Strict Junk & Pure Cache Allowlist (SR-JNK-*) -> SafeToDelete
    // -------------------------------------------------------------------------
    if let Some(junk) = match_junk_allowlist(path, env) {
        let detail = if let Some(proc_name) = junk.associated_process {
            if junk.rule_code.starts_with("SR-JNK-APP-") {
                format!(
                    "{}. Hanya menyentuh folder cache murni sehingga akun, sesi login, database lokal, dan pengaturan tetap aman. Tutup {} sebelum membersihkan jika sedang aktif.",
                    junk.label, proc_name
                )
            } else {
                format!(
                    "{}. Hanya menyentuh folder cache murni sehingga login, cookie, dan bookmark tetap aman. Tutup {} sebelum membersihkan jika sedang aktif.",
                    junk.label, proc_name
                )
            }
        } else if junk.rule_code.starts_with("SR-JNK-DEV-") {
            format!(
                "{}. Aman dibersihkan untuk menghemat ruang, dan paket yang dibutuhkan akan diunduh ulang otomatis saat proses build atau instalasi berikutnya. Tidak dicentang otomatis agar tidak mengganggu pekerjaan proyekmu saat ini.",
                junk.label
            )
        } else {
            format!(
                "{}. Berkas sementara ini akan dibuat ulang secara otomatis oleh Windows atau aplikasi saat dibutuhkan.",
                junk.label
            )
        };
        return ClassificationResult {
            safety_level: SafetyLevel::SafeToDelete,
            explanation: SafetyExplanation {
                headline: format!("{} aman untuk dibersihkan.", junk.label),
                detail,
                owning_app_name: None,
                owning_publisher: None,
                rule_code: junk.rule_code.to_string(),
                is_cloud_synced: false,
                requires_admin_to_clean: false,
                can_open_uninstaller: false,
            },
            associated_process: junk.associated_process.map(str::to_string),
            default_checked: junk.default_checked,
        };
    }

    // SR-APP-APPDATA: non-allowlist AppData paths never get SafeToDelete automatically.
    if is_inside_appdata(path, env) {
        return ClassificationResult {
            safety_level: SafetyLevel::CheckFirst,
            explanation: SafetyExplanation {
                headline: "Data aplikasi di dalam AppData perlu dicek dulu.".to_string(),
                detail: "Folder di dalam AppData sering menyimpan database lokal, konfigurasi, atau sesi login aplikasi. LegaEuy tidak menandainya aman dihapus secara otomatis.".to_string(),
                owning_app_name: None,
                owning_publisher: None,
                rule_code: "SR-APP-APPDATA".to_string(),
                is_cloud_synced: false,
                requires_admin_to_clean: false,
                can_open_uninstaller: false,
            },
            associated_process: None,
            default_checked: false,
        };
    }

    // -------------------------------------------------------------------------
    // Priority 5: Contextual Downloads & Orphan Program Files (SR-ORP-*, SR-DL-*)
    // -------------------------------------------------------------------------
    if input.is_directory && is_direct_program_files_subfolder(path, env) {
        let running_inside = input
            .active_process_paths
            .iter()
            .any(|proc_path| is_path_under_root(proc_path, path));
        if !running_inside {
            // Earlier checks guaranteed: not built-in, not in AppIndex, no .exe/.sys/.com inside.
            return ClassificationResult {
                safety_level: SafetyLevel::SafeToDelete,
                explanation: SafetyExplanation {
                    headline: "Folder sisa bekas uninstall di Program Files.".to_string(),
                    detail: "Folder ini tidak cocok dengan aplikasi aktif di Windows, tidak sedang digunakan proses apa pun, dan tidak lagi berisi berkas program (.exe, .sys, atau .com). Menghapusnya akan meminta izin Administrator (UAC).".to_string(),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: "SR-ORP-PROGFILES".to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: true,
                    can_open_uninstaller: false,
                },
                associated_process: None,
                default_checked: false,
            };
        }
    }

    if let Some(dl_result) = classify_downloads_and_portable(input, env, app_index) {
        return dl_result;
    }

    // -------------------------------------------------------------------------
    // Priority 6: Local Non-Cloud Duplicates (SR-DUP-*)
    // -------------------------------------------------------------------------
    match input.duplicate_role {
        DuplicateRole::Original => {
            return ClassificationResult {
                safety_level: SafetyLevel::CheckFirst,
                explanation: SafetyExplanation {
                    headline: "Salinan asli utama yang dipertahankan otomatis.".to_string(),
                    detail: "LegaEuy memilih berkas ini sebagai salinan asli untuk grup duplikat identik. Minimal satu salinan wajib dipertahankan agar datamu tidak hilang seluruhnya.".to_string(),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: "SR-DUP-ORIGINAL".to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: false,
                },
                associated_process: None,
                default_checked: false,
            };
        }
        DuplicateRole::Extra => {
            return ClassificationResult {
                safety_level: SafetyLevel::SafeToDelete,
                explanation: SafetyExplanation {
                    headline: "Salinan duplikat identik dengan berkas asli yang dipertahankan."
                        .to_string(),
                    detail: "Isi berkas ini terbukti 100% identik lewat pemeriksaan sidik jari BLAKE3 penuh. Menghapus salinan ekstra ini tetap menyisakan salinan aslinya di disk.".to_string(),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: "SR-DUP-EXTRA".to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: false,
                },
                associated_process: None,
                default_checked: false,
            };
        }
        DuplicateRole::None => {}
    }

    // -------------------------------------------------------------------------
    // Priority 7: Safety Net Fallback (SR-FALLBACK) -> CheckFirst
    // -------------------------------------------------------------------------
    ClassificationResult {
        safety_level: SafetyLevel::CheckFirst,
        explanation: SafetyExplanation {
            headline: "Perlu diperiksa manual sebelum dihapus.".to_string(),
            detail: "Berkas ini tidak termasuk kategori sampah otomatis maupun sistem terkunci. Pastikan kamu sudah tidak membutuhkannya sebelum menghapus.".to_string(),
            owning_app_name: None,
            owning_publisher: None,
            rule_code: "SR-FALLBACK".to_string(),
            is_cloud_synced: false,
            requires_admin_to_clean: false,
            can_open_uninstaller: false,
        },
        associated_process: None,
        default_checked: false,
    }
}

fn classify_downloads_and_portable(
    input: &ClassifyInput<'_>,
    env: &ClassificationEnv,
    app_index: &AppIndex,
) -> Option<ClassificationResult> {
    let path = input.path;

    // SR-DL-PORTABLE: directory inside Downloads (or user dir) containing an .exe not in Registry
    if input.is_directory {
        if dir_contains_binary_extensions(path, &["exe"], 3) {
            return Some(ClassificationResult {
                safety_level: SafetyLevel::CheckFirst,
                explanation: SafetyExplanation {
                    headline: "Folder ini berisi program yang mungkin dijalankan langsung tanpa instalasi.".to_string(),
                    detail: "Ditemukan berkas aplikasi (.exe) di dalam folder ini yang tidak tercatat di daftar instalasi Windows. Pastikan program atau game portable di dalamnya sudah tidak kamu perlukan sebelum menghapus.".to_string(),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: "SR-DL-PORTABLE".to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: false,
                },
                associated_process: None,
                default_checked: false,
            });
        }
        return None;
    }

    if !is_inside_downloads(path, env) {
        return None;
    }

    // SR-DL-INST-INSTALLED / SR-DL-INST-UNINSTALLED
    if is_installer_extension(path) {
        let pe = input
            .pe_override
            .clone()
            .or_else(|| read_pe_version_info(path));
        let is_running = input
            .active_process_paths
            .iter()
            .any(|p| is_path_under_root(p, path));

        if !is_running && looks_like_installer(path, pe.as_ref()) {
            let stem = path.file_stem().and_then(|s| s.to_str());
            let matched = app_index.find_matching_installed_app(
                pe.as_ref().and_then(|i| i.product_name.as_deref()),
                pe.as_ref().and_then(|i| i.company_name.as_deref()),
                stem,
            );
            if let Some(app) = matched {
                return Some(ClassificationResult {
                    safety_level: SafetyLevel::SafeToDelete,
                    explanation: SafetyExplanation {
                        headline: "File mentahan installer untuk aplikasi yang sudah terpasang."
                            .to_string(),
                        detail: format!(
                            "Program {} sudah terinstal di laptopmu. Menghapus file installer di folder Downloads ini hanya membuang berkas pemasangnya dan tidak mengganggu aplikasi yang sudah terpasang.",
                            app.display_name
                        ),
                        owning_app_name: Some(app.display_name.clone()),
                        owning_publisher: app.publisher.clone(),
                        rule_code: "SR-DL-INST-INSTALLED".to_string(),
                        is_cloud_synced: false,
                        requires_admin_to_clean: false,
                        can_open_uninstaller: false,
                    },
                    associated_process: None,
                    default_checked: false,
                });
            }
        }

        return Some(ClassificationResult {
            safety_level: SafetyLevel::CheckFirst,
            explanation: SafetyExplanation {
                headline: "File installer atau program di Downloads belum cocok dengan aplikasi terpasang.".to_string(),
                detail: "Program untuk berkas ini belum ditemukan di daftar aplikasi terpasang Windows, atau mungkin merupakan aplikasi mandiri (portable). Periksa dulu sebelum menghapus.".to_string(),
                owning_app_name: None,
                owning_publisher: None,
                rule_code: "SR-DL-INST-UNINSTALLED".to_string(),
                is_cloud_synced: false,
                requires_admin_to_clean: false,
                can_open_uninstaller: false,
            },
            associated_process: None,
            default_checked: false,
        });
    }

    // SR-DL-ARCHIVE-EXTRACTED / SR-DL-ARCHIVE-ONLY
    if is_archive_or_image(path) {
        if let Some(sibling) = find_extracted_sibling_dir(path) {
            let folder_name = sibling
                .file_name()
                .and_then(|n| n.to_str())
                .unwrap_or("folder hasil ekstrak");
            return Some(ClassificationResult {
                safety_level: SafetyLevel::SafeToDelete,
                explanation: SafetyExplanation {
                    headline: "File arsip yang sudah memiliki folder hasil ekstrak.".to_string(),
                    detail: format!(
                        "Ditemukan folder '{}' berisi berkas di direktori Downloads yang sama. Jika isi hasil ekstraknya sudah sesuai, arsip mentahan ini aman dihapus.",
                        folder_name
                    ),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: "SR-DL-ARCHIVE-EXTRACTED".to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: false,
                },
                associated_process: None,
                default_checked: false,
            });
        }

        return Some(ClassificationResult {
            safety_level: SafetyLevel::CheckFirst,
            explanation: SafetyExplanation {
                headline: "File arsip atau ISO yang belum terlihat diekstrak.".to_string(),
                detail: "Belum ditemukan folder hasil ekstrak bernama sama di sebelahnya. Pastikan isi arsip ini sudah kamu cadangkan atau tidak diperlukan lagi sebelum menghapus.".to_string(),
                owning_app_name: None,
                owning_publisher: None,
                rule_code: "SR-DL-ARCHIVE-ONLY".to_string(),
                is_cloud_synced: false,
                requires_admin_to_clean: false,
                can_open_uninstaller: false,
            },
            associated_process: None,
            default_checked: false,
        });
    }

    None
}

fn locked_system_result(rule_code: &'static str) -> ClassificationResult {
    let (headline, detail) = match rule_code {
        "SR-SYS-WIN" => (
            "Berkas inti sistem operasi Windows.",
            "Lokasi ini berisi komponen inti Windows, driver, dan pustaka sistem (.dll, .sys). Penghapusan dikunci mutlak agar Windows tetap bisa berjalan normal.",
        ),
        "SR-SYS-BOOT" => (
            "Data pemulihan dan pemuat awal (bootloader) komputer.",
            "Folder dan berkas boot dikunci mutlak agar laptop tidak gagal menyala.",
        ),
        "SR-SYS-VOL" => (
            "Struktur metadata NTFS atau titik pemulihan Windows.",
            "Folder ini dikelola langsung oleh sistem file NTFS dan fitur pemulihan Windows, sehingga dikunci mutlak.",
        ),
        "SR-SYS-MEM" => (
            "Berkas memori virtual atau hibernasi aktif Windows.",
            "Berkas ini dipakai langsung oleh kernel Windows untuk memori virtual dan mode tidur/hibernasi, sehingga tidak boleh dihapus manual.",
        ),
        _ => (
            "Komponen layanan dan profil inti Microsoft Windows.",
            "Folder ini dipakai layanan bawaan Windows, Windows Defender, atau paket sistem Microsoft sehingga dikunci mutlak.",
        ),
    };

    ClassificationResult {
        safety_level: SafetyLevel::Locked,
        explanation: SafetyExplanation {
            headline: headline.to_string(),
            detail: detail.to_string(),
            owning_app_name: Some("Windows".to_string()),
            owning_publisher: Some("Microsoft".to_string()),
            rule_code: rule_code.to_string(),
            is_cloud_synced: false,
            requires_admin_to_clean: false,
            can_open_uninstaller: false,
        },
        associated_process: None,
        default_checked: false,
    }
}

#[cfg(test)]
#[path = "classifier_tests.rs"]
mod tests;
