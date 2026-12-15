use std::fs;
use std::path::{Path, PathBuf};

use tempfile::TempDir;

use super::app_registry::{extract_app_dir_from_command, AppIndex, AppSource, InstalledApp};
use super::downloads_inspect::{read_pe_version_info, PeVersionInfo};
use super::rules::ClassificationEnv;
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
