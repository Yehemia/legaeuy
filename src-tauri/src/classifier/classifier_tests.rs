use std::fs;
use std::path::{Path, PathBuf};

use tempfile::TempDir;

use super::app_registry::{extract_app_dir_from_command, AppIndex, AppSource, InstalledApp};
use super::downloads_inspect::{read_pe_version_info, PeVersionInfo};
use super::rules::{is_pure_junk_root_dir, ClassificationEnv};
use super::{classify_item, ClassifyInput, DuplicateRole};
use crate::models::SafetyLevel;

fn build_mock_env(root: &Path) -> ClassificationEnv {
    let env = ClassificationEnv {
        windows_dir: root.join("Windows"),
        program_files: root.join("Program Files"),
        program_files_x86: root.join("Program Files (x86)"),
        program_data: root.join("ProgramData"),
        local_app_data: root.join("Users").join("Alice").join("AppData").join("Local"),
        roaming_app_data: root
            .join("Users")
            .join("Alice")
            .join("AppData")
            .join("Roaming"),
        temp_dir: root
            .join("Users")
            .join("Alice")
            .join("AppData")
            .join("Local")
            .join("Temp"),
        user_profile: root.join("Users").join("Alice"),
        downloads_dir: root.join("Users").join("Alice").join("Downloads"),
        cloud_roots: vec![root.join("Users").join("Alice").join("OneDrive")],
    };
    fs::create_dir_all(&env.windows_dir).expect("win dir");
    fs::create_dir_all(&env.program_files).expect("pf dir");
    fs::create_dir_all(&env.program_files_x86).expect("pf86 dir");
    fs::create_dir_all(&env.program_data).expect("pd dir");
    fs::create_dir_all(&env.local_app_data).expect("local appdata");
    fs::create_dir_all(&env.roaming_app_data).expect("roaming appdata");
    fs::create_dir_all(&env.temp_dir).expect("temp dir");
    fs::create_dir_all(&env.user_profile).expect("user profile");
    fs::create_dir_all(&env.downloads_dir).expect("downloads dir");
    fs::create_dir_all(&env.cloud_roots[0]).expect("onedrive dir");
    env
}

fn build_mock_app_index(env: &ClassificationEnv) -> AppIndex {
    AppIndex::from_entries(vec![
        InstalledApp {
            display_name: "Discord".to_string(),
            publisher: Some("Discord Inc.".to_string()),
            source: AppSource::Win32Registry,
            package_family_name: None,
            owned_dirs: vec![env.program_files.join("Discord")],
        },
        InstalledApp {
            display_name: "Microsoft Visual Studio Code (User)".to_string(),
            publisher: Some("Microsoft Corporation".to_string()),
            source: AppSource::Win32Registry,
            package_family_name: None,
            owned_dirs: vec![env
                .local_app_data
                .join("Programs")
                .join("Microsoft VS Code")],
        },
        InstalledApp {
            display_name: "Microsoft Photos".to_string(),
            publisher: Some("Microsoft Corporation".to_string()),
            source: AppSource::MsixPackage,
            package_family_name: Some("Microsoft.Windows.Photos_8wekyb3d8bbwe".to_string()),
            owned_dirs: vec![env
                .local_app_data
                .join("Packages")
                .join("Microsoft.Windows.Photos_8wekyb3d8bbwe")],
        },
        InstalledApp {
            display_name: "Microsoft Teams".to_string(),
            publisher: Some("Microsoft Corporation".to_string()),
            source: AppSource::MsixPackage,
            package_family_name: Some("MSTeams_8wekyb3d8bbwe".to_string()),
            owned_dirs: vec![env
                .local_app_data
                .join("Packages")
                .join("MSTeams_8wekyb3d8bbwe")],
        },
        InstalledApp {
            display_name: "Some Store App".to_string(),
            publisher: Some("Example Corp".to_string()),
            source: AppSource::MsixPackage,
            package_family_name: Some("SomeStoreApp_8wekyb3d8bbwe".to_string()),
            owned_dirs: vec![env
                .local_app_data
                .join("Packages")
                .join("SomeStoreApp_8wekyb3d8bbwe")],
        },
    ])
}

#[test]
fn priority_1_system_paths_are_always_locked() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());
    let apps = build_mock_app_index(&env);

    let cases = [
        (r"C:\Windows\System32\kernel32.dll", "SR-SYS-WIN"),
        (r"D:\Boot\BCD", "SR-SYS-BOOT"),
        (r"C:\Recovery\WindowsRE", "SR-SYS-BOOT"),
        (r"C:\bootmgr", "SR-SYS-BOOT"),
        (r"D:\System Volume Information\restore", "SR-SYS-VOL"),
        (r"C:\$Recycle.Bin\S-1-5-21", "SR-SYS-VOL"),
        (r"C:\pagefile.sys", "SR-SYS-MEM"),
        (r"C:\hiberfil.sys", "SR-SYS-MEM"),
    ];

    for (raw_path, expected_rule) in cases {
        let mut input = ClassifyInput::file(Path::new(raw_path));
        // Even if marked as extra duplicate, Priority 1 must still lock it.
        input.duplicate_role = DuplicateRole::Extra;
        let res = classify_item(&input, &env, &apps);
        assert_eq!(res.safety_level, SafetyLevel::Locked, "path={raw_path}");
        assert_eq!(res.explanation.rule_code, expected_rule, "path={raw_path}");
    }

    let common_files = env.program_files.join("Common Files").join("System");
    let res = classify_item(&ClassifyInput::dir(&common_files), &env, &apps);
    assert_eq!(res.safety_level, SafetyLevel::Locked);
    assert_eq!(res.explanation.rule_code, "SR-SYS-MSFT");
}

#[test]
fn priority_2_active_apps_and_exe_in_program_files_are_locked() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());
    let apps = build_mock_app_index(&env);

    let discord_dir = env.program_files.join("Discord");
    let res_win32 = classify_item(&ClassifyInput::dir(&discord_dir), &env, &apps);
    assert_eq!(res_win32.safety_level, SafetyLevel::Locked);
    assert_eq!(res_win32.explanation.rule_code, "SR-APP-WIN32");
    assert_eq!(
        res_win32.explanation.owning_app_name.as_deref(),
        Some("Discord")
    );
    assert!(res_win32.explanation.can_open_uninstaller);

    let msix_state = env
        .local_app_data
        .join("Packages")
        .join("Microsoft.Windows.Photos_8wekyb3d8bbwe")
        .join("LocalState")
        .join("photos.db");
    let res_msix = classify_item(&ClassifyInput::file(&msix_state), &env, &apps);
    assert_eq!(res_msix.safety_level, SafetyLevel::Locked);
    assert_eq!(res_msix.explanation.rule_code, "SR-APP-MSIX");

    // Unregistered Program Files folder containing an .exe must be Locked (SR-APP-EXE-PF).
    let mystery_pf = env.program_files.join("MysteryTool");
    fs::create_dir_all(&mystery_pf).expect("mystery pf");
    fs::write(mystery_pf.join("tool.exe"), b"MZ").expect("write exe");
    let res_pf_exe = classify_item(&ClassifyInput::dir(&mystery_pf), &env, &apps);
    assert_eq!(res_pf_exe.safety_level, SafetyLevel::Locked);
    assert_eq!(res_pf_exe.explanation.rule_code, "SR-APP-EXE-PF");
}

#[test]
fn priority_3_onedrive_cloud_overrides_duplicates_and_placeholders() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());
    let apps = build_mock_app_index(&env);

    let synced_dup = env.cloud_roots[0].join("Photos").join("vacation.jpg");
    let mut input = ClassifyInput::file(&synced_dup);
    input.duplicate_role = DuplicateRole::Extra;
    let res = classify_item(&input, &env, &apps);
    assert_eq!(res.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res.explanation.rule_code, "SR-CLD-LOCAL");
    assert!(res.explanation.is_cloud_synced);

    let mut placeholder = ClassifyInput::file(&synced_dup);
    placeholder.is_cloud_placeholder = true;
    let res_ph = classify_item(&placeholder, &env, &apps);
    assert_eq!(res_ph.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res_ph.explanation.rule_code, "SR-CLD-PLACEHOLDER");
    assert!(res_ph.explanation.is_cloud_synced);
}

#[test]
fn priority_4_junk_allowlist_protects_cookies_and_firefox_roaming() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());
    let apps = build_mock_app_index(&env);

    // Allowed: Chrome Cache_Data
    let chrome_cache = env
        .local_app_data
        .join("Google")
        .join("Chrome")
        .join("User Data")
        .join("Default")
        .join("Cache")
        .join("Cache_Data");
    let res_chrome = classify_item(&ClassifyInput::dir(&chrome_cache), &env, &apps);
    assert_eq!(res_chrome.safety_level, SafetyLevel::SafeToDelete);
    assert_eq!(res_chrome.explanation.rule_code, "SR-JNK-CHROME");
    assert_eq!(res_chrome.associated_process.as_deref(), Some("chrome.exe"));

    // Forbidden from SafeToDelete: Chrome Cookies & Login Data
    let chrome_cookies = env
        .local_app_data
        .join("Google")
        .join("Chrome")
        .join("User Data")
        .join("Default")
        .join("Network")
        .join("Cookies");
    let res_cookies = classify_item(&ClassifyInput::file(&chrome_cookies), &env, &apps);
    assert_eq!(res_cookies.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res_cookies.explanation.rule_code, "SR-APP-APPDATA");

    // Allowed: Firefox Local cache2
    let ff_local_cache = env
        .local_app_data
        .join("Mozilla")
        .join("Firefox")
        .join("Profiles")
        .join("abc.default-release")
        .join("cache2");
    let res_ff_local = classify_item(&ClassifyInput::dir(&ff_local_cache), &env, &apps);
    assert_eq!(res_ff_local.safety_level, SafetyLevel::SafeToDelete);
    assert_eq!(res_ff_local.explanation.rule_code, "SR-JNK-FIREFOX");
    assert_eq!(
        res_ff_local.associated_process.as_deref(),
        Some("firefox.exe")
    );

    // Forbidden from SafeToDelete: Firefox Roaming profile
    let ff_roaming = env
        .roaming_app_data
        .join("Mozilla")
        .join("Firefox")
        .join("Profiles")
        .join("abc.default-release")
        .join("cookies.sqlite");
    let res_ff_roam = classify_item(&ClassifyInput::file(&ff_roaming), &env, &apps);
    assert_eq!(res_ff_roam.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res_ff_roam.explanation.rule_code, "SR-APP-APPDATA");

    // Allowed: Temp & DXCache
    let temp_file = env.temp_dir.join("installer_temp.tmp");
    let res_tmp = classify_item(&ClassifyInput::file(&temp_file), &env, &apps);
    assert_eq!(res_tmp.safety_level, SafetyLevel::SafeToDelete);
    assert_eq!(res_tmp.explanation.rule_code, "SR-JNK-TEMP");

    let dx_file = env.local_app_data.join("NVIDIA").join("DXCache").join("s.bin");
    let res_dx = classify_item(&ClassifyInput::file(&dx_file), &env, &apps);
    assert_eq!(res_dx.safety_level, SafetyLevel::SafeToDelete);
    assert_eq!(res_dx.explanation.rule_code, "SR-JNK-DXCACHE");
}

#[test]
fn priority_5_orphan_program_files_and_downloads_context_rules() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());
    let apps = build_mock_app_index(&env);

    // SR-ORP-PROGFILES: orphan folder with only log file -> SafeToDelete + requiresAdminToClean
    let orphan_pf = env.program_files.join("OldRemovedApp");
    fs::create_dir_all(&orphan_pf).expect("orphan pf");
    fs::write(orphan_pf.join("uninstall.log"), b"done").expect("log");
    let res_orphan = classify_item(&ClassifyInput::dir(&orphan_pf), &env, &apps);
    assert_eq!(res_orphan.safety_level, SafetyLevel::SafeToDelete);
    assert_eq!(res_orphan.explanation.rule_code, "SR-ORP-PROGFILES");
    assert!(res_orphan.explanation.requires_admin_to_clean);

    // If a running process lives inside it, it must NOT be SafeToDelete.
    let active_procs = vec![orphan_pf.join("helper.bin")];
    let mut running_orphan = ClassifyInput::dir(&orphan_pf);
    running_orphan.active_process_paths = &active_procs;
    let res_running = classify_item(&running_orphan, &env, &apps);
    assert_eq!(res_running.safety_level, SafetyLevel::CheckFirst);

    // SR-DL-INST-INSTALLED: installer matching installed VS Code
    let vscode_setup = env.downloads_dir.join("VSCodeUserSetup-x64-1.95.exe");
    fs::write(&vscode_setup, b"fake").expect("write installer");
    let mut inst_input = ClassifyInput::file(&vscode_setup);
    inst_input.pe_override = Some(PeVersionInfo {
        product_name: Some("Microsoft Visual Studio Code".to_string()),
        company_name: Some("Microsoft Corporation".to_string()),
        file_description: Some("Visual Studio Code Setup".to_string()),
        original_filename: Some("VSCodeSetup.exe".to_string()),
    });
    let res_inst = classify_item(&inst_input, &env, &apps);
    assert_eq!(res_inst.safety_level, SafetyLevel::SafeToDelete);
    assert_eq!(res_inst.explanation.rule_code, "SR-DL-INST-INSTALLED");

    // SR-DL-INST-UNINSTALLED: installer not in Registry
    let unknown_setup = env.downloads_dir.join("UnknownAppSetup.exe");
    fs::write(&unknown_setup, b"fake").expect("write unknown");
    let res_uninst = classify_item(&ClassifyInput::file(&unknown_setup), &env, &apps);
    assert_eq!(res_uninst.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res_uninst.explanation.rule_code, "SR-DL-INST-UNINSTALLED");

    // SR-DL-ARCHIVE-EXTRACTED: .zip with non-empty sibling dir
    let zip_ok = env.downloads_dir.join("design_assets.zip");
    let zip_ok_dir = env.downloads_dir.join("design_assets");
    fs::write(&zip_ok, b"PK").expect("write zip");
    fs::create_dir_all(&zip_ok_dir).expect("extract dir");
    fs::write(zip_ok_dir.join("logo.svg"), b"<svg/>").expect("extracted file");
    let res_zip_ok = classify_item(&ClassifyInput::file(&zip_ok), &env, &apps);
    assert_eq!(res_zip_ok.safety_level, SafetyLevel::SafeToDelete);
    assert_eq!(res_zip_ok.explanation.rule_code, "SR-DL-ARCHIVE-EXTRACTED");

    // SR-DL-ARCHIVE-ONLY: .zip with empty sibling dir must stay CheckFirst
    let zip_empty = env.downloads_dir.join("backup_docs.zip");
    let zip_empty_dir = env.downloads_dir.join("backup_docs");
    fs::write(&zip_empty, b"PK").expect("write zip empty");
    fs::create_dir_all(&zip_empty_dir).expect("empty extract dir");
    let res_zip_empty = classify_item(&ClassifyInput::file(&zip_empty), &env, &apps);
    assert_eq!(res_zip_empty.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res_zip_empty.explanation.rule_code, "SR-DL-ARCHIVE-ONLY");

    // SR-DL-PORTABLE: folder in Downloads with .exe not in Registry -> CheckFirst
    let portable_dir = env.downloads_dir.join("RetroGamePortable");
    fs::create_dir_all(&portable_dir).expect("portable dir");
    fs::write(portable_dir.join("game.exe"), b"MZ").expect("portable exe");
    let res_portable = classify_item(&ClassifyInput::dir(&portable_dir), &env, &apps);
    assert_eq!(res_portable.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res_portable.explanation.rule_code, "SR-DL-PORTABLE");
}

#[test]
fn priority_6_and_7_duplicates_and_fallback() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());
    let apps = build_mock_app_index(&env);

    let doc = temp.path().join("Users").join("Alice").join("Documents").join("report.pdf");

    let mut orig = ClassifyInput::file(&doc);
    orig.duplicate_role = DuplicateRole::Original;
    let res_orig = classify_item(&orig, &env, &apps);
    assert_eq!(res_orig.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res_orig.explanation.rule_code, "SR-DUP-ORIGINAL");

    let mut extra = ClassifyInput::file(&doc);
    extra.duplicate_role = DuplicateRole::Extra;
    let res_extra = classify_item(&extra, &env, &apps);
    assert_eq!(res_extra.safety_level, SafetyLevel::SafeToDelete);
    assert_eq!(res_extra.explanation.rule_code, "SR-DUP-EXTRA");

    let res_fallback = classify_item(&ClassifyInput::file(&doc), &env, &apps);
    assert_eq!(res_fallback.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res_fallback.explanation.rule_code, "SR-FALLBACK");
}

#[test]
fn app_registry_command_extraction_and_live_windows_smoke() {
    assert_eq!(
        extract_app_dir_from_command(r#""C:\Program Files\Git\unins000.exe" /SILENT"#),
        Some(PathBuf::from(r"C:\Program Files\Git"))
    );
    assert_eq!(
        extract_app_dir_from_command(r"C:\Program Files\7-Zip\7zFM.exe,0"),
        Some(PathBuf::from(r"C:\Program Files\7-Zip"))
    );
    assert_eq!(extract_app_dir_from_command("MsiExec.exe /X{1234}"), None);
    assert_eq!(
        extract_app_dir_from_command(r"C:\Windows\System32\cmd.exe"),
        None
    );

    #[cfg(windows)]
    {
        // Live Windows smoke test: must read installed apps without panicking.
        let live_index = AppIndex::load_from_windows();
        assert!(
            !live_index.is_empty(),
            "Windows machine should report at least one installed Win32 or MSIX app"
        );

        // Live PE VersionInfo smoke test on system notepad.exe (read-only, never executed).
        let notepad = Path::new(r"C:\Windows\System32\notepad.exe");
        if notepad.exists() {
            let pe = read_pe_version_info(notepad).expect("notepad.exe should have PE version info");
            assert!(
                pe.company_name
                    .as_deref()
                    .unwrap_or("")
                    .contains("Microsoft"),
                "expected Microsoft company name, got: {:?}",
                pe.company_name
            );
        }
    }
}

#[test]
fn priority_4_expanded_browser_and_daily_app_caches() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());
    let apps = build_mock_app_index(&env);

    let cases = [
        (
            env.local_app_data
                .join("Opera Software")
                .join("Opera Stable")
                .join("Cache")
                .join("Cache_Data"),
            "SR-JNK-OPERA",
            Some("opera.exe"),
        ),
        (
            env.local_app_data
                .join("Opera Software")
                .join("Opera Stable")
                .join("Default")
                .join("Code Cache"),
            "SR-JNK-OPERA",
            Some("opera.exe"),
        ),
        (
            env.local_app_data
                .join("Opera Software")
                .join("Opera GX Stable")
                .join("GPUCache"),
            "SR-JNK-OPERA",
            Some("opera.exe"),
        ),
        (
            env.local_app_data
                .join("Opera Software")
                .join("Opera GX Stable")
                .join("Default")
                .join("Service Worker")
                .join("CacheStorage"),
            "SR-JNK-OPERA",
            Some("opera.exe"),
        ),
        (
            env.local_app_data
                .join("Vivaldi")
                .join("User Data")
                .join("Default")
                .join("Cache")
                .join("Cache_Data"),
            "SR-JNK-VIVALDI",
            Some("vivaldi.exe"),
        ),
        (
            env.roaming_app_data
                .join("discord")
                .join("Cache")
                .join("Cache_Data"),
            "SR-JNK-APP-DISCORD",
            Some("Discord.exe"),
        ),
        (
            env.roaming_app_data.join("discord").join("Code Cache"),
            "SR-JNK-APP-DISCORD",
            Some("Discord.exe"),
        ),
        (
            env.roaming_app_data.join("discord").join("GPUCache"),
            "SR-JNK-APP-DISCORD",
            Some("Discord.exe"),
        ),
        (
            env.local_app_data.join("Spotify").join("Data"),
            "SR-JNK-APP-SPOTIFY",
            Some("Spotify.exe"),
        ),
        (
            env.local_app_data.join("Spotify").join("Storage"),
            "SR-JNK-APP-SPOTIFY",
            Some("Spotify.exe"),
        ),
        (
            env.roaming_app_data
                .join("Code")
                .join("Cache")
                .join("Cache_Data"),
            "SR-JNK-APP-VSCODE",
            Some("Code.exe"),
        ),
        (
            env.roaming_app_data.join("Code").join("CachedData"),
            "SR-JNK-APP-VSCODE",
            Some("Code.exe"),
        ),
        (
            env.roaming_app_data.join("Code").join("GPUCache"),
            "SR-JNK-APP-VSCODE",
            Some("Code.exe"),
        ),
        (
            env.roaming_app_data
                .join("Code")
                .join("CachedExtensionVSIXs"),
            "SR-JNK-APP-VSCODE",
            Some("Code.exe"),
        ),
        (
            env.local_app_data
                .join("Steam")
                .join("htmlcache")
                .join("Cache")
                .join("Cache_Data"),
            "SR-JNK-APP-STEAM",
            Some("steam.exe"),
        ),
        (
            env.local_app_data
                .join("Steam")
                .join("htmlcache")
                .join("Code Cache"),
            "SR-JNK-APP-STEAM",
            Some("steam.exe"),
        ),
        (
            env.local_app_data
                .join("Steam")
                .join("htmlcache")
                .join("GPUCache"),
            "SR-JNK-APP-STEAM",
            Some("steam.exe"),
        ),
        (
            env.local_app_data
                .join("Packages")
                .join("MSTeams_8wekyb3d8bbwe")
                .join("LocalCache")
                .join("Microsoft")
                .join("MSTeams")
                .join("EBWebView")
                .join("Default")
                .join("Cache")
                .join("Cache_Data"),
            "SR-JNK-APP-TEAMS",
            Some("ms-teams.exe"),
        ),
        (
            env.roaming_app_data
                .join("Microsoft")
                .join("Teams")
                .join("Cache")
                .join("Cache_Data"),
            "SR-JNK-APP-TEAMS",
            Some("Teams.exe"),
        ),
        (
            env.roaming_app_data
                .join("Microsoft")
                .join("Teams")
                .join("Code Cache"),
            "SR-JNK-APP-TEAMS",
            Some("Teams.exe"),
        ),
        (
            env.roaming_app_data
                .join("Microsoft")
                .join("Teams")
                .join("GPUCache"),
            "SR-JNK-APP-TEAMS",
            Some("Teams.exe"),
        ),
    ];

    for (path, expected_rule, expected_proc) in cases {
        let res = classify_item(&ClassifyInput::dir(&path), &env, &apps);
        assert_eq!(res.safety_level, SafetyLevel::SafeToDelete, "path={path:?}");
        assert_eq!(res.explanation.rule_code, expected_rule, "path={path:?}");
        assert_eq!(
            res.associated_process.as_deref(),
            expected_proc,
            "path={path:?}"
        );
        assert!(res.default_checked, "path={path:?}");
        assert!(!res.explanation.detail.contains('\u{2014}'));
    }
}

#[test]
fn priority_4_windows_crashdump_msix_and_unchecked_dev_caches() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());
    let apps = build_mock_app_index(&env);

    // Windows CrashDumps & MSIX caches: default_checked = true
    let windows_cases = [
        (
            env.local_app_data.join("CrashDumps").join("app.exe.1234.dmp"),
            "SR-JNK-CRASHDUMP",
        ),
        (
            env.local_app_data
                .join("Packages")
                .join("Microsoft.Windows.Photos_8wekyb3d8bbwe")
                .join("AC")
                .join("INetCache"),
            "SR-JNK-MSIX-CACHE",
        ),
        (
            env.local_app_data
                .join("Packages")
                .join("Microsoft.Windows.Photos_8wekyb3d8bbwe")
                .join("TempState")
                .join("temp.bin"),
            "SR-JNK-MSIX-CACHE",
        ),
    ];

    for (path, expected_rule) in windows_cases {
        let res = classify_item(&ClassifyInput::file(&path), &env, &apps);
        assert_eq!(res.safety_level, SafetyLevel::SafeToDelete, "path={path:?}");
        assert_eq!(res.explanation.rule_code, expected_rule, "path={path:?}");
        assert_eq!(res.associated_process, None, "path={path:?}");
        assert!(res.default_checked, "path={path:?}");
    }

    // CrashDumps root itself must NOT be SafeToDelete
    let crashdumps_root = env.local_app_data.join("CrashDumps");
    let res_root = classify_item(&ClassifyInput::dir(&crashdumps_root), &env, &apps);
    assert_eq!(res_root.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(res_root.explanation.rule_code, "SR-APP-APPDATA");

    // Developer package caches: SafeToDelete, associated_process = None, default_checked = false
    let dev_cases = [
        (
            env.local_app_data.join("npm-cache").join("_cacache"),
            "SR-JNK-DEV-NPM",
        ),
        (
            env.roaming_app_data.join("npm-cache").join("pkg.tgz"),
            "SR-JNK-DEV-NPM",
        ),
        (
            env.local_app_data.join("pnpm-store").join("v3"),
            "SR-JNK-DEV-PNPM",
        ),
        (
            env.local_app_data.join("pnpm").join("store").join("v3"),
            "SR-JNK-DEV-PNPM",
        ),
        (
            env.local_app_data.join("Yarn").join("Cache").join("v6"),
            "SR-JNK-DEV-YARN",
        ),
        (
            env.local_app_data.join("pip").join("Cache").join("http"),
            "SR-JNK-DEV-PIP",
        ),
        (
            env.user_profile
                .join(".cargo")
                .join("registry")
                .join("cache")
                .join("index"),
            "SR-JNK-DEV-CARGO",
        ),
        (
            env.user_profile
                .join(".cargo")
                .join("registry")
                .join("src")
                .join("crate"),
            "SR-JNK-DEV-CARGO",
        ),
        (
            env.user_profile
                .join(".gradle")
                .join("caches")
                .join("modules-2"),
            "SR-JNK-DEV-GRADLE",
        ),
        (
            env.user_profile
                .join(".nuget")
                .join("packages")
                .join("serilog"),
            "SR-JNK-DEV-NUGET",
        ),
        (
            env.local_app_data.join("NuGet").join("v3-cache").join("feed"),
            "SR-JNK-DEV-NUGET",
        ),
    ];

    for (path, expected_rule) in dev_cases {
        let res = classify_item(&ClassifyInput::dir(&path), &env, &apps);
        assert_eq!(res.safety_level, SafetyLevel::SafeToDelete, "path={path:?}");
        assert_eq!(res.explanation.rule_code, expected_rule, "path={path:?}");
        assert_eq!(res.associated_process, None, "path={path:?}");
        assert!(!res.default_checked, "path={path:?}");
        assert!(
            res.explanation.detail.contains("diunduh ulang"),
            "expected re-download explanation for {path:?}, got: {}",
            res.explanation.detail
        );
        assert!(!res.explanation.detail.contains('\u{2014}'));
    }
}

#[test]
fn negative_safety_protects_sessions_settings_credentials_and_msix_localcache() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());
    let apps = build_mock_app_index(&env);

    let check_first_cases = [
        (
            env.roaming_app_data.join("discord").join("Local Storage"),
            "SR-APP-APPDATA",
        ),
        (
            env.roaming_app_data.join("Spotify").join("prefs"),
            "SR-APP-APPDATA",
        ),
        (
            env.roaming_app_data
                .join("Code")
                .join("User")
                .join("settings.json"),
            "SR-APP-APPDATA",
        ),
        (
            env.local_app_data.join("Steam").join("userdata"),
            "SR-APP-APPDATA",
        ),
        (
            env.local_app_data
                .join("Opera Software")
                .join("Opera Stable")
                .join("Default")
                .join("Login Data"),
            "SR-APP-APPDATA",
        ),
        (
            env.local_app_data
                .join("Vivaldi")
                .join("User Data")
                .join("Default")
                .join("Cookies"),
            "SR-APP-APPDATA",
        ),
        (
            env.user_profile.join(".cargo").join("bin"),
            "SR-FALLBACK",
        ),
        (
            env.user_profile.join(".cargo").join("credentials.toml"),
            "SR-FALLBACK",
        ),
        (
            env.user_profile.join(".gradle").join("gradle.properties"),
            "SR-FALLBACK",
        ),
    ];

    for (path, expected_rule) in check_first_cases {
        let res = classify_item(&ClassifyInput::file(&path), &env, &apps);
        assert_eq!(res.safety_level, SafetyLevel::CheckFirst, "path={path:?}");
        assert_eq!(res.explanation.rule_code, expected_rule, "path={path:?}");
        assert!(!res.default_checked, "path={path:?}");
    }

    // Store app LocalCache must remain Locked (SR-APP-MSIX)
    let store_local_cache = env
        .local_app_data
        .join("Packages")
        .join("SomeStoreApp_8wekyb3d8bbwe")
        .join("LocalCache")
        .join("data.db");
    let res_store = classify_item(&ClassifyInput::file(&store_local_cache), &env, &apps);
    assert_eq!(res_store.safety_level, SafetyLevel::Locked);
    assert_eq!(res_store.explanation.rule_code, "SR-APP-MSIX");

    // Non-cache folders inside Teams LocalCache must also stay Locked (SR-APP-MSIX)
    let teams_indexeddb = env
        .local_app_data
        .join("Packages")
        .join("MSTeams_8wekyb3d8bbwe")
        .join("LocalCache")
        .join("Microsoft")
        .join("MSTeams")
        .join("EBWebView")
        .join("Default")
        .join("IndexedDB");
    let res_teams_idb = classify_item(&ClassifyInput::dir(&teams_indexeddb), &env, &apps);
    assert_eq!(res_teams_idb.safety_level, SafetyLevel::Locked);
    assert_eq!(res_teams_idb.explanation.rule_code, "SR-APP-MSIX");
}

#[test]
fn pure_junk_root_dir_helper_matches_expected_roots() {
    let temp = TempDir::new().expect("temp");
    let env = build_mock_env(temp.path());

    let expected_true = [
        env.temp_dir.clone(),
        env.local_app_data.join("CrashDumps"),
        env.local_app_data.join("D3DSCache"),
        env.local_app_data.join("NVIDIA").join("DXCache"),
        env.local_app_data.join("AMD").join("DxCache"),
        env.local_app_data.join("npm-cache"),
        env.roaming_app_data.join("npm-cache"),
        env.local_app_data.join("pnpm-store"),
        env.local_app_data.join("pnpm").join("store"),
        env.local_app_data.join("Yarn").join("Cache"),
        env.local_app_data.join("pip").join("Cache"),
        env.local_app_data.join("NuGet").join("v3-cache"),
        env.user_profile.join(".cargo").join("registry").join("cache"),
        env.user_profile.join(".cargo").join("registry").join("src"),
        env.user_profile.join(".gradle").join("caches"),
        env.user_profile.join(".nuget").join("packages"),
    ];
    for p in expected_true {
        assert!(is_pure_junk_root_dir(&p, &env), "expected true for {p:?}");
    }

    let expected_false = [
        env.local_app_data.join("Android"),
        env.roaming_app_data.join("discord"),
        env.local_app_data.join("Packages"),
        env.local_app_data.join("npm-cache").join("_cacache"),
        env.user_profile.join(".cargo"),
        env.user_profile.join(".gradle"),
    ];
    for p in expected_false {
        assert!(!is_pure_junk_root_dir(&p, &env), "expected false for {p:?}");
    }
}
