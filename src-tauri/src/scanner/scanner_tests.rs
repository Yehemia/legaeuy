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
