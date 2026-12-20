use std::fs;
use std::path::Path;
use std::sync::atomic::AtomicBool;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use tempfile::TempDir;

use super::duplicates::{
    compute_partial_blake3, find_duplicates, has_copy_filename_pattern, DuplicateCandidate,
};
use super::junk::{scan_junk, JunkScanOptions};
use super::{execute_scan, ProgressThrottle, ScanSessionCache};
use crate::classifier::app_registry::{AppIndex, AppSource, InstalledApp};
use crate::classifier::rules::ClassificationEnv;
use crate::models::{SafetyLevel, ScanMode, StartScanRequest};

fn mock_env(root: &Path) -> ClassificationEnv {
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
    fs::create_dir_all(&env.windows_dir).expect("win");
    fs::create_dir_all(&env.program_files).expect("pf");
    fs::create_dir_all(&env.program_files_x86).expect("pf86");
    fs::create_dir_all(&env.program_data).expect("pd");
    fs::create_dir_all(&env.local_app_data).expect("lad");
    fs::create_dir_all(&env.roaming_app_data).expect("rad");
    fs::create_dir_all(&env.temp_dir).expect("temp");
    fs::create_dir_all(&env.user_profile).expect("profile");
    fs::create_dir_all(&env.downloads_dir).expect("dl");
    fs::create_dir_all(&env.cloud_roots[0]).expect("onedrive");
    env
}

#[test]
fn junk_scanner_packages_browser_caches_and_protects_logins_and_fresh_temp() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::default();

    // Chrome cache (allowed) + Cookies & Login Data (forbidden)
    let chrome_profile = env
        .local_app_data
        .join("Google")
        .join("Chrome")
        .join("User Data")
        .join("Default");
    let chrome_cache = chrome_profile.join("Cache").join("Cache_Data");
    fs::create_dir_all(&chrome_cache).expect("chrome cache");
    fs::write(chrome_cache.join("f_000001"), vec![1u8; 4096]).expect("cache1");
    fs::write(chrome_cache.join("f_000002"), vec![2u8; 4096]).expect("cache2");

    fs::create_dir_all(chrome_profile.join("Network")).expect("net");
    fs::write(chrome_profile.join("Network").join("Cookies"), b"secret-cookie").expect("cookies");
    fs::write(chrome_profile.join("Login Data"), b"secret-login").expect("login");

    // Firefox Local cache2 (allowed) + Roaming profile (forbidden)
    let ff_local = env
        .local_app_data
        .join("Mozilla")
        .join("Firefox")
        .join("Profiles")
        .join("p1.default")
        .join("cache2");
    fs::create_dir_all(&ff_local).expect("ff local");
    fs::write(ff_local.join("entry.bin"), vec![3u8; 4096]).expect("ff cache");

    let ff_roaming = env
        .roaming_app_data
        .join("Mozilla")
        .join("Firefox")
        .join("Profiles")
        .join("p1.default");
    fs::create_dir_all(&ff_roaming).expect("ff roaming");
    fs::write(ff_roaming.join("cookies.sqlite"), b"secret-ff").expect("ff cookies");

    // Temp file just created
    let temp_file = env.temp_dir.join("setup.tmp");
    fs::write(&temp_file, vec![4u8; 4096]).expect("temp file");

    let cancel = AtomicBool::new(false);

    // Case 1: With current timestamp and 1-hour minimum age, fresh temp file must be skipped.
    let now_opts = JunkScanOptions::default();
    let items_fresh = scan_junk(&env, &apps, now_opts, &cancel, |_, _, _| {});
    assert_eq!(items_fresh.len(), 2, "expected only Chrome Cache_Data and Firefox cache2");
    assert!(!items_fresh.iter().any(|i| i.path.contains("Cookies")));
    assert!(!items_fresh.iter().any(|i| i.path.contains("Login Data")));
    assert!(!items_fresh.iter().any(|i| i.path.contains("cookies.sqlite")));
    assert!(!items_fresh.iter().any(|i| i.path.contains("setup.tmp")));

    let chrome_item = items_fresh
        .iter()
        .find(|i| i.associated_process.as_deref() == Some("chrome.exe"))
        .expect("chrome cache parent unit");
    assert!(chrome_item.is_directory);
    assert!(chrome_item.default_checked);
    assert_eq!(chrome_item.safety_level, SafetyLevel::SafeToDelete);

    // Case 2: Simulate 2 hours later -> temp file now eligible (`SR-JNK-TEMP`).
    let now_sec = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .expect("time")
        .as_secs();
    let aged_opts = JunkScanOptions {
        temp_min_age_secs: 3600,
        now_unix_sec: now_sec + 7200,
    };
    let items_aged = scan_junk(&env, &apps, aged_opts, &cancel, |_, _, _| {});
    assert!(items_aged
        .iter()
        .any(|i| i.explanation.rule_code == "SR-JNK-TEMP" && i.display_name == "setup.tmp"));
}

#[test]
fn duplicate_pipeline_separates_same_size_files_with_different_middle_bytes() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::default();

    // 32 KB files with identical 4 KB head and identical 4 KB tail.
    let base = vec![0x5Au8; 32_768];
    let mut different_middle = base.clone();
    different_middle[16_384] = 0xFF; // Differs ONLY in the middle byte!

    let file_a = temp.path().join("alpha.bin");
    let file_b = temp.path().join("beta.bin");
    let file_c = temp.path().join("gamma_mid_diff.bin");
    fs::write(&file_a, &base).expect("write a");
    fs::write(&file_b, &base).expect("write b");
    fs::write(&file_c, &different_middle).expect("write c");

    // Verify Stage 2 partial hash DOES collide for all 3 files.
    let partial_a = compute_partial_blake3(&file_a, 32_768).expect("partial a");
    let partial_c = compute_partial_blake3(&file_c, 32_768).expect("partial c");
    assert_eq!(partial_a, partial_c, "head and tail bytes are identical");

    let candidates = vec![
        DuplicateCandidate {
            path: file_a.clone(),
            size_bytes: 32_768,
            modified_unix_sec: 100,
            created_unix_sec: 100,
            is_cloud_synced: false,
        },
        DuplicateCandidate {
            path: file_b.clone(),
            size_bytes: 32_768,
            modified_unix_sec: 200,
            created_unix_sec: 200,
            is_cloud_synced: false,
        },
        DuplicateCandidate {
            path: file_c.clone(),
            size_bytes: 32_768,
            modified_unix_sec: 300,
            created_unix_sec: 300,
            is_cloud_synced: false,
        },
    ];

    let cancel = AtomicBool::new(false);
    let groups = find_duplicates(candidates, 1024, 2, &env, &apps, &cancel, |_, _| {});

    assert_eq!(groups.len(), 1);
    assert_eq!(groups[0].members.len(), 2);
    assert!(!groups[0]
        .members
        .iter()
        .any(|m| m.display_name == "gamma_mid_diff.bin"));
    assert_eq!(groups[0].reclaimable_bytes, 32_768);
}

#[test]
fn duplicate_pipeline_picks_original_priority_and_protects_onedrive_member() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::default();

    let docs = temp.path().join("Users").join("Alice").join("Documents");
    fs::create_dir_all(&docs).expect("docs");

    let payload = vec![0x42u8; 16_384];
    let doc_orig = docs.join("thesis.pdf");
    let dl_copy = env.downloads_dir.join("thesis (1).pdf");
    let cloud_copy = env.cloud_roots[0].join("thesis.pdf");

    fs::write(&doc_orig, &payload).expect("doc");
    fs::write(&dl_copy, &payload).expect("dl");
    fs::write(&cloud_copy, &payload).expect("cloud");

    assert!(has_copy_filename_pattern(&dl_copy));
    assert!(!has_copy_filename_pattern(&doc_orig));

    let candidates = vec![
        DuplicateCandidate {
            path: dl_copy.clone(),
            size_bytes: 16_384,
            modified_unix_sec: 50, // Even if Downloads copy is older, Documents wins location rank!
            created_unix_sec: 50,
            is_cloud_synced: false,
        },
        DuplicateCandidate {
            path: cloud_copy.clone(),
            size_bytes: 16_384,
            modified_unix_sec: 200,
            created_unix_sec: 200,
            is_cloud_synced: true,
        },
        DuplicateCandidate {
            path: doc_orig.clone(),
            size_bytes: 16_384,
            modified_unix_sec: 150,
            created_unix_sec: 150,
            is_cloud_synced: false,
        },
    ];

    let cancel = AtomicBool::new(false);
    let groups = find_duplicates(candidates, 1024, 2, &env, &apps, &cancel, |_, _| {});

    assert_eq!(groups.len(), 1);
    let group = &groups[0];
    let kept = group
        .members
        .iter()
        .find(|m| m.id == group.kept_item_id)
        .expect("kept member");
    assert_eq!(kept.display_name, "thesis.pdf");
    assert!(kept.path.contains("Documents"));
    assert_eq!(kept.explanation.rule_code, "SR-DUP-ORIGINAL");

    let dl_member = group
        .members
        .iter()
        .find(|m| m.display_name == "thesis (1).pdf")
        .expect("dl member");
    assert_eq!(dl_member.safety_level, SafetyLevel::SafeToDelete);
    assert_eq!(dl_member.explanation.rule_code, "SR-DUP-EXTRA");
    assert!(!dl_member.default_checked);

    let cloud_member = group
        .members
        .iter()
        .find(|m| m.path.contains("OneDrive"))
        .expect("cloud member");
    assert_eq!(cloud_member.safety_level, SafetyLevel::CheckFirst);
    assert_eq!(cloud_member.explanation.rule_code, "SR-CLD-LOCAL");
    assert!(cloud_member.explanation.is_cloud_synced);
}

#[test]
fn orchestrator_quick_scan_cancellation_throttle_and_session_cache() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::from_entries(vec![InstalledApp {
        display_name: "ActiveApp".to_string(),
        publisher: Some("Vendor".to_string()),
        source: AppSource::Win32Registry,
        package_family_name: None,
        owned_dirs: vec![env.program_files.join("ActiveApp")],
    }]);

    // Populate an orphan Program Files folder, an extracted archive, and 2 duplicate files.
    let orphan_pf = env.program_files.join("LegacyLeftover");
    fs::create_dir_all(&orphan_pf).expect("orphan");
    fs::write(orphan_pf.join("old.log"), vec![9u8; 4096]).expect("log");

    let zip_file = env.downloads_dir.join("bundle.zip");
    let zip_dir = env.downloads_dir.join("bundle");
    fs::write(&zip_file, vec![7u8; 8192]).expect("zip");
    fs::create_dir_all(&zip_dir).expect("zip dir");
    fs::write(zip_dir.join("readme.txt"), b"hello").expect("readme");

    let docs = temp.path().join("Users").join("Alice").join("Documents");
    fs::create_dir_all(&docs).expect("docs");
    let dup_payload = vec![0x11u8; 16_384];
    fs::write(docs.join("video.mp4"), &dup_payload).expect("dup1");
    fs::write(env.downloads_dir.join("video (1).mp4"), &dup_payload).expect("dup2");

    // Throttle check: phase change emits immediately, immediate repeat in same phase is suppressed.
    let mut throttle = ProgressThrottle::new(Duration::from_millis(100));
    assert!(throttle.should_emit("junk"));
    assert!(!throttle.should_emit("junk"));
    assert!(throttle.should_emit("duplicates"));

    // Session cache check: rejects overlapping scans cleanly.
    let mut cache = ScanSessionCache::default();
    let (scan_id, token) = cache.begin_scan().expect("begin first scan");
    assert!(cache.begin_scan().is_err(), "concurrent scan must be rejected");

    let request = StartScanRequest {
        mode: ScanMode::Quick,
        target_path: None,
        min_large_file_bytes: 100_000_000,
        min_duplicate_bytes: 8_192,
    };

    let mut progress_events = 0usize;
    let payload = execute_scan(
        &scan_id,
        &request,
        &env,
        &apps,
        &[],
        JunkScanOptions::default(),
        &token,
        |_ev| {
            progress_events += 1;
        },
    )
    .expect("scan ok")
    .expect("not cancelled");

    assert!(progress_events >= 1);
    assert_eq!(payload.duplicate_groups.len(), 1);
    assert!(payload
        .large_and_app_items
        .iter()
        .any(|i| i.explanation.rule_code == "SR-ORP-PROGFILES"));
    assert!(payload
        .large_and_app_items
        .iter()
        .any(|i| i.explanation.rule_code == "SR-DL-ARCHIVE-EXTRACTED"));
    assert!(payload.total_safe_reclaimable_bytes > 0);

    cache.finish_scan(&scan_id, payload);
    assert!(!cache.has_active_scan());
    let cached = cache.get_session(&scan_id).expect("cached session");
    assert!(!cached.items_by_id.is_empty());
    assert_eq!(cached.duplicate_group_members.len(), 1);

    // Pre-cancelled scan must return Ok(None) immediately.
    let cancelled = AtomicBool::new(true);
    let res = execute_scan(
        "cancelled-id",
        &request,
        &env,
        &apps,
        &[],
        JunkScanOptions::default(),
        &cancelled,
        |_| {},
    )
    .expect("cancelled scan returns Ok(None)");
    assert!(res.is_none());

    // Empty scan_id fallback cancels the currently active scan cleanly.
    let (_active_id, active_token) = cache.begin_scan().expect("begin second scan");
    assert!(cache.cancel_scan("").is_ok());
    assert!(active_token.load(std::sync::atomic::Ordering::Acquire));
}

#[test]
fn scan_junk_discovers_daily_apps_msix_and_unchecked_dev_caches() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::from_entries(vec![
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
    ]);

    // Expanded browsers: Opera GX Stable & Vivaldi
    let opera_gx_cache = env
        .local_app_data
        .join("Opera Software")
        .join("Opera GX Stable")
        .join("Cache")
        .join("Cache_Data");
    fs::create_dir_all(&opera_gx_cache).expect("opera gx");
    fs::write(opera_gx_cache.join("f_1"), vec![1u8; 4096]).expect("opera gx file");

    let vivaldi_cache = env
        .local_app_data
        .join("Vivaldi")
        .join("User Data")
        .join("Default")
        .join("Code Cache");
    fs::create_dir_all(&vivaldi_cache).expect("vivaldi");
    fs::write(vivaldi_cache.join("v.bin"), vec![1u8; 4096]).expect("vivaldi file");

    // Daily apps: Discord, Spotify, VS Code, Steam, Teams (MSIX & Classic)
    let discord_cache = env
        .roaming_app_data
        .join("discord")
        .join("Cache")
        .join("Cache_Data");
    fs::create_dir_all(&discord_cache).expect("discord");
    fs::write(discord_cache.join("d.bin"), vec![2u8; 4096]).expect("discord file");
    let discord_storage = env.roaming_app_data.join("discord").join("Local Storage");
    fs::create_dir_all(&discord_storage).expect("discord storage");
    fs::write(discord_storage.join("leveldb.ldb"), vec![2u8; 4096]).expect("discord secret");

    let spotify_cache = env.local_app_data.join("Spotify").join("Data");
    fs::create_dir_all(&spotify_cache).expect("spotify");
    fs::write(spotify_cache.join("s.bin"), vec![3u8; 4096]).expect("spotify file");

    let vscode_cache = env
        .roaming_app_data
        .join("Code")
        .join("CachedExtensionVSIXs");
    fs::create_dir_all(&vscode_cache).expect("vscode");
    fs::write(vscode_cache.join("ext.vsix"), vec![4u8; 4096]).expect("vscode file");
    let vscode_user = env.roaming_app_data.join("Code").join("User");
    fs::create_dir_all(&vscode_user).expect("vscode user");
    fs::write(vscode_user.join("settings.json"), b"{}").expect("vscode settings");

    let steam_cache = env
        .local_app_data
        .join("Steam")
        .join("htmlcache")
        .join("GPUCache");
    fs::create_dir_all(&steam_cache).expect("steam");
    fs::write(steam_cache.join("g.bin"), vec![5u8; 4096]).expect("steam file");

    let teams_msix_cache = env
        .local_app_data
        .join("Packages")
        .join("MSTeams_8wekyb3d8bbwe")
        .join("LocalCache")
        .join("Microsoft")
        .join("MSTeams")
        .join("EBWebView")
        .join("Default")
        .join("Cache")
        .join("Cache_Data");
    fs::create_dir_all(&teams_msix_cache).expect("teams msix");
    fs::write(teams_msix_cache.join("t.bin"), vec![6u8; 4096]).expect("teams msix file");

    let teams_classic_cache = env
        .roaming_app_data
        .join("Microsoft")
        .join("Teams")
        .join("Code Cache");
    fs::create_dir_all(&teams_classic_cache).expect("teams classic");
    fs::write(teams_classic_cache.join("tc.bin"), vec![6u8; 4096]).expect("teams classic file");

    // CrashDumps & MSIX AC\INetCache + TempState (while Store LocalCache stays untouched)
    let crash_dumps = env.local_app_data.join("CrashDumps");
    fs::create_dir_all(&crash_dumps).expect("crashdumps");
    fs::write(crash_dumps.join("app.exe.1234.dmp"), vec![7u8; 4096]).expect("dmp");

    let msix_inet = env
        .local_app_data
        .join("Packages")
        .join("Microsoft.Windows.Photos_8wekyb3d8bbwe")
        .join("AC")
        .join("INetCache");
    fs::create_dir_all(&msix_inet).expect("msix inet");
    fs::write(msix_inet.join("p.bin"), vec![8u8; 4096]).expect("msix inet file");

    let msix_tempstate = env
        .local_app_data
        .join("Packages")
        .join("Microsoft.Windows.Photos_8wekyb3d8bbwe")
        .join("TempState");
    fs::create_dir_all(&msix_tempstate).expect("msix tempstate");
    fs::write(msix_tempstate.join("ts.bin"), vec![8u8; 4096]).expect("msix tempstate file");

    let store_local_cache = env
        .local_app_data
        .join("Packages")
        .join("SomeStoreApp_8wekyb3d8bbwe")
        .join("LocalCache");
    fs::create_dir_all(&store_local_cache).expect("store localcache");
    fs::write(store_local_cache.join("data.db"), vec![8u8; 4096]).expect("store db");

    // Dev caches packaged per direct child with default_checked = false and associated_process = None
    let gradle_mod = env
        .user_profile
        .join(".gradle")
        .join("caches")
        .join("modules-2");
    fs::create_dir_all(&gradle_mod).expect("gradle");
    fs::write(gradle_mod.join("jar.bin"), vec![9u8; 4096]).expect("gradle file");
    fs::write(
        env.user_profile.join(".gradle").join("gradle.properties"),
        b"org.gradle.daemon=true",
    )
    .expect("gradle props");

    let npm_cacache = env.local_app_data.join("npm-cache").join("_cacache");
    fs::create_dir_all(&npm_cacache).expect("npm");
    fs::write(npm_cacache.join("index.json"), vec![9u8; 4096]).expect("npm file");

    let cargo_cache = env
        .user_profile
        .join(".cargo")
        .join("registry")
        .join("cache")
        .join("crates.io");
    fs::create_dir_all(&cargo_cache).expect("cargo");
    fs::write(cargo_cache.join("foo.crate"), vec![9u8; 4096]).expect("cargo file");
    fs::write(
        env.user_profile.join(".cargo").join("credentials.toml"),
        b"[registry]\ntoken=\"secret\"",
    )
    .expect("cargo creds");

    let cancel = AtomicBool::new(false);
    let items = scan_junk(&env, &apps, JunkScanOptions::default(), &cancel, |_, _, _| {});

    let assert_item = |rule: &str, expected_proc: Option<&str>, expected_checked: bool| {
        let found = items
            .iter()
            .find(|i| i.explanation.rule_code == rule && i.associated_process.as_deref() == expected_proc)
            .unwrap_or_else(|| panic!("missing item rule={rule} proc={expected_proc:?}"));
        assert_eq!(found.safety_level, SafetyLevel::SafeToDelete, "rule={rule}");
        assert_eq!(found.default_checked, expected_checked, "rule={rule}");
    };

    assert_item("SR-JNK-OPERA", Some("opera.exe"), true);
    assert_item("SR-JNK-VIVALDI", Some("vivaldi.exe"), true);
    assert_item("SR-JNK-APP-DISCORD", Some("Discord.exe"), true);
    assert_item("SR-JNK-APP-SPOTIFY", Some("Spotify.exe"), true);
    assert_item("SR-JNK-APP-VSCODE", Some("Code.exe"), true);
    assert_item("SR-JNK-APP-STEAM", Some("steam.exe"), true);
    assert_item("SR-JNK-APP-TEAMS", Some("ms-teams.exe"), true);
    assert_item("SR-JNK-APP-TEAMS", Some("Teams.exe"), true);
    assert_item("SR-JNK-CRASHDUMP", None, true);
    assert_item("SR-JNK-MSIX-CACHE", None, true);

    for (rule, dir_name) in [
        ("SR-JNK-DEV-GRADLE", "modules-2"),
        ("SR-JNK-DEV-NPM", "_cacache"),
        ("SR-JNK-DEV-CARGO", "crates.io"),
    ] {
        let item = items
            .iter()
            .find(|i| i.explanation.rule_code == rule && i.display_name == dir_name)
            .unwrap_or_else(|| panic!("missing dev item {rule}/{dir_name}"));
        assert_eq!(item.safety_level, SafetyLevel::SafeToDelete);
        assert!(!item.default_checked, "dev cache must default_checked=false: {rule}");
        assert_eq!(item.associated_process, None);
    }

    for forbidden in [
        "leveldb.ldb",
        "settings.json",
        "data.db",
        "gradle.properties",
        "credentials.toml",
    ] {
        assert!(
            !items.iter().any(|i| i.path.contains(forbidden)),
            "forbidden path leaked into scan_junk: {forbidden}"
        );
    }
}

#[test]
fn quick_and_deep_os_scan_inspect_appdata_and_lock_per_user_programs() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::from_entries(vec![InstalledApp {
        display_name: "Cursor".to_string(),
        publisher: Some("Anysphere".to_string()),
        source: AppSource::Win32Registry,
        package_family_name: None,
        owned_dirs: vec![env.local_app_data.join("Programs").join("Cursor")],
    }]);

    // Unregistered per-user program with .exe inside %LocalAppData%\Programs
    let vscode_dir = env.local_app_data.join("Programs").join("VSCode");
    fs::create_dir_all(&vscode_dir).expect("vscode dir");
    fs::write(vscode_dir.join("Code.exe"), vec![1u8; 8192]).expect("code exe");

    // Registered per-user program inside %LocalAppData%\Programs
    let cursor_dir = env.local_app_data.join("Programs").join("Cursor");
    fs::create_dir_all(&cursor_dir).expect("cursor dir");
    fs::write(cursor_dir.join("Cursor.exe"), vec![1u8; 8192]).expect("cursor exe");

    // %LocalAppData%\Microsoft\Windows must be skipped, while non-system sibling is inspected
    let ms_win = env.local_app_data.join("Microsoft").join("Windows");
    fs::create_dir_all(&ms_win).expect("ms win");
    fs::write(ms_win.join("big.dat"), vec![2u8; 8192]).expect("big dat");

    let ms_edge_update = env.local_app_data.join("Microsoft").join("EdgeUpdate");
    fs::create_dir_all(&ms_edge_update).expect("edge update");
    fs::write(ms_edge_update.join("update.dat"), vec![2u8; 8192]).expect("edge update dat");

    // General large AppData folder -> CheckFirst (SR-APP-APPDATA)
    let android_dir = env.local_app_data.join("Android");
    fs::create_dir_all(&android_dir).expect("android");
    fs::write(android_dir.join("big.img"), vec![3u8; 8192]).expect("big img");

    // Pure junk root dir must NOT be duplicated in large_and_app_items
    let npm_cache_dir = env.local_app_data.join("npm-cache");
    fs::create_dir_all(&npm_cache_dir).expect("npm cache");
    fs::write(npm_cache_dir.join("pkg.tgz"), vec![4u8; 8192]).expect("pkg tgz");

    let cancel = AtomicBool::new(false);

    for mode in [ScanMode::Quick, ScanMode::DeepDrive] {
        let request = StartScanRequest {
            mode,
            target_path: if mode == ScanMode::DeepDrive {
                Some(temp.path().to_string_lossy().into_owned())
            } else {
                None
            },
            min_large_file_bytes: 4096,
            min_duplicate_bytes: 1_000_000,
        };
        let payload = execute_scan(
            "scan-appdata",
            &request,
            &env,
            &apps,
            &[],
            JunkScanOptions::default(),
            &cancel,
            |_| {},
        )
        .expect("scan ok")
        .expect("not cancelled");

        let vscode_item = payload
            .large_and_app_items
            .iter()
            .find(|i| i.display_name == "VSCode" && i.is_directory)
            .unwrap_or_else(|| panic!("missing VSCode in {mode:?}"));
        assert_eq!(vscode_item.safety_level, SafetyLevel::Locked, "mode={mode:?}");

        let cursor_item = payload
            .large_and_app_items
            .iter()
            .find(|i| i.display_name == "Cursor" && i.is_directory)
            .unwrap_or_else(|| panic!("missing Cursor in {mode:?}"));
        assert_eq!(cursor_item.safety_level, SafetyLevel::Locked, "mode={mode:?}");

        assert!(
            !payload
                .large_and_app_items
                .iter()
                .any(|i| i.path.contains(r"Microsoft\Windows") || i.path.contains("Microsoft/Windows")),
            "Microsoft\\Windows must not appear in large_and_app_items ({mode:?})"
        );

        let android_item = payload
            .large_and_app_items
            .iter()
            .find(|i| i.display_name == "Android" && i.is_directory)
            .unwrap_or_else(|| panic!("missing Android in {mode:?}"));
        assert_eq!(android_item.safety_level, SafetyLevel::CheckFirst, "mode={mode:?}");
        assert_eq!(android_item.explanation.rule_code, "SR-APP-APPDATA", "mode={mode:?}");
        assert!(!android_item.default_checked, "mode={mode:?}");

        assert!(
            payload
                .large_and_app_items
                .iter()
                .any(|i| i.display_name == "EdgeUpdate" && i.safety_level == SafetyLevel::CheckFirst),
            "EdgeUpdate should be inspected under Microsoft ({mode:?})"
        );

        assert!(
            !payload
                .large_and_app_items
                .iter()
                .any(|i| i.path.contains("npm-cache")),
            "npm-cache must not be duplicated in large_and_app_items ({mode:?})"
        );
        assert!(
            payload
                .junk_items
                .iter()
                .any(|i| i.explanation.rule_code == "SR-JNK-DEV-NPM" && i.display_name == "pkg.tgz"),
            "npm-cache child should appear in junk_items ({mode:?})"
        );
    }
}

#[test]
fn quick_scan_includes_music_folder() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::default();

    let music_dir = env.user_profile.join("Music");
    fs::create_dir_all(&music_dir).expect("music");
    fs::write(music_dir.join("lossless_album.wav"), vec![5u8; 16_384]).expect("music file");

    let cancel = AtomicBool::new(false);
    let request = StartScanRequest {
        mode: ScanMode::Quick,
        target_path: None,
        min_large_file_bytes: 8_192,
        min_duplicate_bytes: 1_000_000,
    };
    let payload = execute_scan(
        "scan-music",
        &request,
        &env,
        &apps,
        &[],
        JunkScanOptions::default(),
        &cancel,
        |_| {},
    )
    .expect("scan ok")
    .expect("not cancelled");

    assert!(
        payload
            .large_and_app_items
            .iter()
            .any(|i| i.display_name == "lossless_album.wav"),
        "expected large file in Music folder to be discovered in Quick Scan"
    );
}

#[test]
fn dev_folder_size_counted_in_tree_but_skipped_from_duplicates() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::default();

    let project = temp.path().join("Projects").join("WebApp");
    let nm_a = project.join("node_modules").join("dep-a");
    let nm_b = project.join("node_modules").join("dep-b");
    fs::create_dir_all(&nm_a).expect("nm_a");
    fs::create_dir_all(&nm_b).expect("nm_b");

    let identical = vec![0x77u8; 16_384];
    fs::write(nm_a.join("bundle.js"), &identical).expect("bundle a");
    fs::write(nm_b.join("bundle.js"), &identical).expect("bundle b");
    fs::write(project.join("app.js"), vec![0x33u8; 512]).expect("app.js");

    let request = StartScanRequest {
        mode: ScanMode::CustomFolder,
        target_path: Some(project.to_string_lossy().into_owned()),
        min_large_file_bytes: 10_000,
        min_duplicate_bytes: 8_192,
    };

    let cancel = AtomicBool::new(false);
    let outcome = super::execute_scan_with_tree(
        "scan-dev-tree",
        &request,
        &env,
        &apps,
        &[],
        JunkScanOptions::default(),
        None,
        &cancel,
        |_| {},
    )
    .expect("scan ok")
    .expect("not cancelled");

    assert!(
        outcome.payload.duplicate_groups.is_empty(),
        "identical files inside node_modules must not produce duplicate groups"
    );
    assert!(
        !outcome
            .payload
            .large_and_app_items
            .iter()
            .any(|i| i.path.contains("node_modules")),
        "dev artifact summary must not leak into flat large_and_app_items"
    );

    let root_summary = outcome
        .payload
        .folder_map_root
        .as_ref()
        .expect("folder_map_root present");
    assert_eq!(root_summary.total_bytes, 32_768 + 512);
    assert_eq!(root_summary.total_items, 3);

    let tree = outcome.folder_tree.as_ref().expect("folder_tree present");
    let children = tree
        .get_children(&root_summary.root_node_id, 0, 50, &env, &apps, &[])
        .expect("get root children");
    let nm_entry = children
        .children
        .iter()
        .find(|c| c.item.display_name == "node_modules")
        .expect("node_modules entry in tree");
    assert!(nm_entry.is_dev_artifact);
    assert_eq!(nm_entry.item.size_bytes, 32_768);
    assert_eq!(nm_entry.item_count, 2);
}

#[test]
fn quick_appdata_tree_collection_skips_heavy_locked_walks_and_emits_progress() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());

    let local_cache = env.local_app_data.join("SomeTool");
    let ms_win = env.local_app_data.join("Microsoft").join("Windows");
    let packages = env.local_app_data.join("Packages").join("DemoApp");
    let roaming_dir = env.roaming_app_data.join("DemoRoaming");
    fs::create_dir_all(&local_cache).expect("local cache");
    fs::create_dir_all(&ms_win).expect("ms win");
    fs::create_dir_all(&packages).expect("packages");
    fs::create_dir_all(&roaming_dir).expect("roaming");

    fs::write(local_cache.join("data.bin"), vec![1u8; 300]).expect("local file");
    fs::write(ms_win.join("sys.dat"), vec![2u8; 400]).expect("ms win file");
    fs::write(packages.join("pkg.dat"), vec![3u8; 500]).expect("pkg file");
    fs::write(roaming_dir.join("cfg.dat"), vec![4u8; 200]).expect("roaming file");

    let cancel = AtomicBool::new(false);
    let mut events: Vec<(String, u64, u64)> = Vec::new();
    let temp_dir_junk = env.temp_dir.join("stale.tmp");
    fs::create_dir_all(&env.temp_dir).expect("temp dir");
    fs::write(&temp_dir_junk, vec![5u8; 700]).expect("stale tmp");
    let junk_items = vec![crate::models::ScanItem {
        id: "junk-temp-1".to_string(),
        path: temp_dir_junk.to_string_lossy().into_owned(),
        display_name: "stale.tmp".to_string(),
        parent_dir: env.temp_dir.to_string_lossy().into_owned(),
        is_directory: false,
        size_bytes: 700,
        modified_unix_sec: 1_700_000_000,
        category: crate::models::FindingCategory::Junk,
        safety_level: SafetyLevel::SafeToDelete,
        explanation: crate::models::SafetyExplanation {
            headline: "Temp aman.".to_string(),
            detail: "Aman dihapus.".to_string(),
            owning_app_name: None,
            owning_publisher: None,
            rule_code: "SR-JNK-TEMP".to_string(),
            is_cloud_synced: false,
            requires_admin_to_clean: false,
            can_open_uninstaller: false,
        },
        default_checked: true,
        associated_process: None,
    }];

    let (sections, summaries) = super::collect_quick_appdata_tree_sections(
        &env,
        &junk_items,
        &cancel,
        &mut |p, files, bytes| {
            events.push((p.to_string_lossy().into_owned(), files, bytes));
        },
    );

    assert_eq!(sections.len(), 2);
    // 2 locked markers (Windows, Packages) + 1 reused Temp summary (if under AppData\Local).
    let expected_summaries = if super::is_path_under_root(&env.temp_dir, &env.local_app_data)
        || super::is_path_under_root(&env.temp_dir, &env.roaming_app_data)
    {
        3
    } else {
        2
    };
    assert_eq!(summaries.len(), expected_summaries);

    // Only AppData\Local (SomeTool) and AppData\Roaming (DemoRoaming) are walked;
    // Microsoft\Windows, Packages, and Temp are NOT walked file-by-file.
    let total_files: u64 = events.iter().map(|(_, f, _)| *f).sum();
    let total_bytes: u64 = events.iter().map(|(_, _, b)| *b).sum();
    assert_eq!(total_files, 2);
    assert_eq!(total_bytes, 500);

    if expected_summaries == 3 {
        let temp_summary = summaries
            .iter()
            .find(|s| s.path == env.temp_dir)
            .expect("reused Temp summary");
        assert_eq!(temp_summary.size_bytes, 700);
        assert!(!temp_summary.is_self_locked);
    }

    let ms_win_summary = summaries
        .iter()
        .find(|s| s.path == ms_win)
        .expect("Windows marker");
    assert!(ms_win_summary.is_self_locked);
    assert_eq!(ms_win_summary.self_locked_rule.as_deref(), Some("SR-SYS-MSFT"));
    assert_eq!(ms_win_summary.size_bytes, 0);
    assert_eq!(ms_win_summary.item_count, 0);

    let packages_summary = summaries
        .iter()
        .find(|s| s.path == env.local_app_data.join("Packages"))
        .expect("Packages marker");
    assert!(packages_summary.is_self_locked);
    assert_eq!(packages_summary.self_locked_rule.as_deref(), Some("SR-APP-MSIX"));
    assert_eq!(packages_summary.size_bytes, 0);
    assert_eq!(packages_summary.item_count, 0);

    assert!(
        events.iter().any(|(p, _, _)| p.contains("Roaming")),
        "expected progress callback for AppData\\Roaming walk"
    );
}

#[test]
fn scan_junk_with_exclusions_skips_excluded_cache_dir_and_temp_file() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::default();

    let excluded_cache = env
        .local_app_data
        .join("Google")
        .join("Chrome")
        .join("User Data")
        .join("Default")
        .join("Cache")
        .join("Cache_Data");
    let kept_cache = env
        .local_app_data
        .join("Microsoft")
        .join("Edge")
        .join("User Data")
        .join("Default")
        .join("Cache")
        .join("Cache_Data");
    fs::create_dir_all(&excluded_cache).expect("chrome cache");
    fs::create_dir_all(&kept_cache).expect("edge cache");
    fs::write(excluded_cache.join("data_0"), vec![1u8; 4096]).expect("chrome file");
    fs::write(kept_cache.join("data_0"), vec![2u8; 4096]).expect("edge file");

    fs::create_dir_all(&env.temp_dir).expect("temp dir");
    let excluded_temp = env.temp_dir.join("keep_me.tmp");
    let kept_temp = env.temp_dir.join("clean_me.tmp");
    fs::write(&excluded_temp, vec![3u8; 2048]).expect("excluded temp");
    fs::write(&kept_temp, vec![4u8; 2048]).expect("kept temp");

    let old_opts = JunkScanOptions {
        temp_min_age_secs: 0,
        now_unix_sec: u64::MAX / 2,
    };
    let cancel = AtomicBool::new(false);
    let excluded = vec![excluded_cache.clone(), excluded_temp.clone()];
    let items = super::junk::scan_junk_with_exclusions(
        &env,
        &apps,
        old_opts,
        &excluded,
        &cancel,
        |_, _, _| {},
    );

    assert!(items.iter().any(|i| i.path.contains("Edge")));
    assert!(!items.iter().any(|i| i.path.contains("Chrome")));
    assert!(items.iter().any(|i| i.display_name == "clean_me.tmp"));
    assert!(!items.iter().any(|i| i.display_name == "keep_me.tmp"));
}

#[test]
fn execute_scan_with_tree_and_exclusions_skips_folder_and_file_without_prefix_collision() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::default();

    let root = temp.path().join("Data");
    let skripsi = root.join("Skripsi");
    let skripsi_final = root.join("SkripsiFinal");
    fs::create_dir_all(&skripsi).expect("skripsi");
    fs::create_dir_all(&skripsi_final).expect("skripsi final");

    let payload = vec![0x5Au8; 16_384];
    fs::write(skripsi.join("bab1.bin"), &payload).expect("bab1");
    fs::write(skripsi_final.join("final_a.bin"), &payload).expect("final_a");
    fs::write(skripsi_final.join("final_b.bin"), &payload).expect("final_b");

    let ignored_file = root.join("ignored_single.bin");
    let kept_file = root.join("kept_single.bin");
    fs::write(&ignored_file, vec![0x11u8; 20_000]).expect("ignored_single");
    fs::write(&kept_file, vec![0x22u8; 20_000]).expect("kept_single");

    let request = StartScanRequest {
        mode: ScanMode::CustomFolder,
        target_path: Some(root.to_string_lossy().into_owned()),
        min_large_file_bytes: 10_000,
        min_duplicate_bytes: 4_096,
    };

    let cancel = AtomicBool::new(false);
    let excluded = vec![skripsi.clone(), ignored_file.clone()];
    let outcome = super::execute_scan_with_tree_and_exclusions(
        "scan-excl",
        &request,
        &env,
        &apps,
        &[],
        JunkScanOptions::default(),
        None,
        &excluded,
        &cancel,
        |_| {},
    )
    .expect("scan ok")
    .expect("not cancelled");

    assert!(
        !outcome
            .payload
            .large_and_app_items
            .iter()
            .any(|i| i.path.contains("\\Skripsi\\") || i.display_name == "ignored_single.bin")
    );
    assert!(
        outcome
            .payload
            .large_and_app_items
            .iter()
            .any(|i| i.path.contains("SkripsiFinal"))
    );
    assert!(
        outcome
            .payload
            .large_and_app_items
            .iter()
            .any(|i| i.display_name == "kept_single.bin")
    );

    assert_eq!(outcome.payload.duplicate_groups.len(), 1);
    assert_eq!(outcome.payload.duplicate_groups[0].members.len(), 2);
    assert!(outcome.payload.duplicate_groups[0]
        .members
        .iter()
        .all(|m| m.path.contains("SkripsiFinal")));

    let root_summary = outcome
        .payload
        .folder_map_root
        .as_ref()
        .expect("folder_map_root");
    let tree = outcome.folder_tree.as_ref().expect("folder_tree");
    let children = tree
        .get_children(&root_summary.root_node_id, 0, 50, &env, &apps, &[])
        .expect("root children");
    assert!(children
        .children
        .iter()
        .any(|c| c.item.display_name == "SkripsiFinal"));
    assert!(!children
        .children
        .iter()
        .any(|c| c.item.display_name == "Skripsi"));
    assert!(!children
        .children
        .iter()
        .any(|c| c.item.display_name == "ignored_single.bin"));
    assert!(children
        .children
        .iter()
        .any(|c| c.item.display_name == "kept_single.bin"));
}

#[test]
fn deep_drive_preserves_cleanable_junk_roots_instead_of_folding_into_synthetic_tile() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let apps = AppIndex::default();

    let crash_dir = env.local_app_data.join("CrashDumps");
    let shader_dir = env.local_app_data.join("D3DSCache");
    let dev_cache_dir = env.local_app_data.join("npm-cache");
    fs::create_dir_all(&env.temp_dir).expect("temp dir");
    fs::create_dir_all(&crash_dir).expect("crash dir");
    fs::create_dir_all(&shader_dir).expect("shader dir");
    fs::create_dir_all(&dev_cache_dir).expect("npm cache dir");

    fs::write(env.temp_dir.join("old.tmp"), vec![1u8; 4_000]).expect("temp file");
    fs::write(crash_dir.join("app.dmp"), vec![2u8; 3_000]).expect("crash file");
    fs::write(shader_dir.join("shader.bin"), vec![3u8; 2_000]).expect("shader file");
    fs::write(dev_cache_dir.join("pkg.tgz"), vec![4u8; 5_000]).expect("dev cache file");

    let regular_file = temp.path().join("notes.bin");
    fs::write(&regular_file, vec![5u8; 1_000]).expect("regular file");

    // 15_000 bytes of real + cleanable junk files, plus 6_000 bytes of protected OS data.
    let drive_used_bytes = 21_000u64;
    let request = StartScanRequest {
        mode: ScanMode::DeepDrive,
        target_path: Some(temp.path().to_string_lossy().into_owned()),
        min_large_file_bytes: 100_000,
        min_duplicate_bytes: 100_000,
    };
    let junk_opts = JunkScanOptions {
        temp_min_age_secs: 0,
        now_unix_sec: u64::MAX / 2,
    };
    let cancel = AtomicBool::new(false);
    let outcome = super::execute_scan_with_tree_and_exclusions(
        "scan-deep-junk",
        &request,
        &env,
        &apps,
        &[],
        junk_opts,
        Some(drive_used_bytes),
        &[],
        &cancel,
        |_| {},
    )
    .expect("scan ok")
    .expect("not cancelled");

    let root_summary = outcome
        .payload
        .folder_map_root
        .as_ref()
        .expect("folder_map_root");
    let tree = outcome.folder_tree.as_ref().expect("folder_tree");
    let root_children = tree
        .get_children(&root_summary.root_node_id, 0, 50, &env, &apps, &[])
        .expect("root children");

    let synthetic = root_children
        .children
        .iter()
        .find(|c| c.is_synthetic_summary)
        .expect("synthetic windows tile");
    assert_eq!(
        synthetic.item.size_bytes, 6_000,
        "cleanable Temp, CrashDumps, shader, and dev caches must not be folded into the synthetic locked tile"
    );

    // Confirm the rolled-up junk root sizes remain visible under Users\Alice\AppData\Local.
    let find_child = |parent_id: &str, name: &str| {
        tree.get_children(parent_id, 0, 50, &env, &apps, &[])
            .expect("children")
            .children
            .into_iter()
            .find(|c| c.item.display_name.eq_ignore_ascii_case(name))
            .unwrap_or_else(|| panic!("missing child {name}"))
    };
    let users = find_child(&root_summary.root_node_id, "Users");
    let alice = find_child(&users.node_id, "Alice");
    let appdata = find_child(&alice.node_id, "AppData");
    let local = find_child(&appdata.node_id, "Local");
    let local_children = tree
        .get_children(&local.node_id, 0, 50, &env, &apps, &[])
        .expect("Local children");

    let find_size = |name: &str| {
        local_children
            .children
            .iter()
            .find(|c| c.item.display_name.eq_ignore_ascii_case(name))
            .map(|c| c.item.size_bytes)
    };
    assert_eq!(find_size("Temp"), Some(4_000));
    assert_eq!(find_size("CrashDumps"), Some(3_000));
    assert_eq!(find_size("D3DSCache"), Some(2_000));
    assert_eq!(find_size("npm-cache"), Some(5_000));
}
