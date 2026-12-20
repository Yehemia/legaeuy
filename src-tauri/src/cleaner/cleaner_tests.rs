use std::collections::HashSet;
use std::fs;
use std::path::Path;
use std::sync::Mutex;

use tempfile::TempDir;

use super::elevated_worker::{
    execute_elevated_manifest, ElevatedDeleteManifest, ElevatedDeleteReport, ElevatedTarget,
};
use super::shell_delete::delete_permanently_standard;
use super::{execute_guarded_cleanup, DeleteBackend};
use crate::classifier::app_registry::{AppIndex, AppSource, InstalledApp};
use crate::classifier::rules::ClassificationEnv;
use crate::models::{
    DeleteMode, DeleteRequest, DuplicateGroup, FindingCategory, SafetyExplanation, SafetyLevel,
    ScanItem, ScanMode, ScanResultPayload, SkipReasonCode,
};
use crate::scanner::CachedScanSession;

#[derive(Default)]
struct MockDeleteBackend {
    recycled: Mutex<Vec<String>>,
    permanent_std: Mutex<Vec<String>>,
    elevated_batches: Mutex<Vec<Vec<String>>>,
    fail_elevated_with: Option<(SkipReasonCode, String)>,
}

impl DeleteBackend for MockDeleteBackend {
    fn recycle_item(&self, item: &ScanItem) -> Result<(), (SkipReasonCode, String)> {
        self.recycled.lock().expect("lock").push(item.path.clone());
        Ok(())
    }

    fn delete_permanent_standard(&self, item: &ScanItem) -> Result<(), (SkipReasonCode, String)> {
        self.permanent_std
            .lock()
            .expect("lock")
            .push(item.path.clone());
        Ok(())
    }

    fn delete_permanent_elevated(
        &self,
        targets: &[ElevatedTarget],
    ) -> Result<ElevatedDeleteReport, (SkipReasonCode, String)> {
        self.elevated_batches
            .lock()
            .expect("lock")
            .push(targets.iter().map(|t| t.path.clone()).collect());
        if let Some(ref err) = self.fail_elevated_with {
            return Err(err.clone());
        }
        Ok(ElevatedDeleteReport {
            succeeded_paths: targets.iter().map(|t| t.path.clone()).collect(),
            skipped_items: Vec::new(),
        })
    }
}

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
    fs::create_dir_all(&env.temp_dir).expect("temp");
    fs::create_dir_all(&env.user_profile).expect("profile");
    fs::create_dir_all(&env.downloads_dir).expect("dl");
    env
}

#[allow(clippy::too_many_arguments)]
fn make_item(
    id: &str,
    path: &str,
    category: FindingCategory,
    safety_level: SafetyLevel,
    rule_code: &str,
    size_bytes: u64,
    associated_process: Option<&str>,
    requires_admin: bool,
) -> ScanItem {
    ScanItem {
        id: id.to_string(),
        path: path.to_string(),
        display_name: Path::new(path)
            .file_name()
            .and_then(|n| n.to_str())
            .unwrap_or(id)
            .to_string(),
        parent_dir: Path::new(path)
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default(),
        is_directory: false,
        size_bytes,
        modified_unix_sec: 1_700_000_000,
        category,
        safety_level,
        explanation: SafetyExplanation {
            headline: "Test".to_string(),
            detail: "Test".to_string(),
            owning_app_name: None,
            owning_publisher: None,
            rule_code: rule_code.to_string(),
            is_cloud_synced: false,
            requires_admin_to_clean: requires_admin,
            can_open_uninstaller: false,
        },
        default_checked: false,
        associated_process: associated_process.map(str::to_string),
    }
}

fn build_sample_session(env: &ClassificationEnv) -> CachedScanSession {
    let chrome_cache = make_item(
        "junk-chrome",
        &env.local_app_data
            .join("Google")
            .join("Chrome")
            .join("User Data")
            .join("Default")
            .join("Cache")
            .join("Cache_Data")
            .to_string_lossy(),
        FindingCategory::Junk,
        SafetyLevel::SafeToDelete,
        "SR-JNK-CHROME",
        50_000,
        Some("chrome.exe"),
        false,
    );

    let locked_app = make_item(
        "locked-app",
        &env.program_files.join("Discord").to_string_lossy(),
        FindingCategory::LargeAndApps,
        SafetyLevel::Locked,
        "SR-APP-WIN32",
        900_000,
        None,
        false,
    );

    // Deliberately mislabeled system path to verify Gate 2 double-checks `match_system_lock`.
    let forged_sys = make_item(
        "forged-sys",
        r"C:\Windows\System32\drivers\etc\hosts",
        FindingCategory::LargeAndApps,
        SafetyLevel::SafeToDelete,
        "SR-FALLBACK",
        1024,
        None,
        false,
    );

    let orphan_pf = make_item(
        "orphan-pf",
        &env.program_files.join("OldRemovedApp").to_string_lossy(),
        FindingCategory::LargeAndApps,
        SafetyLevel::SafeToDelete,
        "SR-ORP-PROGFILES",
        20_000,
        None,
        true,
    );

    let dup_1 = make_item(
        "dup-1",
        &env.downloads_dir.join("video.mp4").to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::CheckFirst,
        "SR-DUP-ORIGINAL",
        100_000,
        None,
        false,
    );
    let dup_2 = make_item(
        "dup-2",
        &env.downloads_dir.join("video (1).mp4").to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::SafeToDelete,
        "SR-DUP-EXTRA",
        100_000,
        None,
        false,
    );

    let payload = ScanResultPayload {
        scan_id: "scan-abc".to_string(),
        mode: ScanMode::Quick,
        duration_ms: 12,
        junk_items: vec![chrome_cache],
        duplicate_groups: vec![DuplicateGroup {
            group_id: "grp-1".to_string(),
            content_hash: "deadbeef".to_string(),
            file_size_bytes: 100_000,
            reclaimable_bytes: 100_000,
            kept_item_id: "dup-1".to_string(),
            members: vec![dup_1, dup_2],
        }],
        large_and_app_items: vec![locked_app, forged_sys, orphan_pf],
        total_safe_reclaimable_bytes: 170_000,
        folder_map_root: None,
    };

    CachedScanSession::from_payload(payload)
}

#[test]
fn gate_1_rejects_mismatched_scan_id_and_unknown_item_id() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let session = build_sample_session(&env);
    let backend = MockDeleteBackend::default();
    let running = HashSet::new();

    let wrong_scan = DeleteRequest {
        scan_id: "scan-stale".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["junk-chrome".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&wrong_scan, &session, &env, &running, &backend, |_| {}).is_err());

    let forged_id = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["not-in-cache".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&forged_id, &session, &env, &running, &backend, |_| {}).is_err());
    assert!(backend.recycled.lock().expect("lock").is_empty());
}

#[test]
fn gate_2_hard_rejects_locked_item_and_system_path() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let session = build_sample_session(&env);
    let backend = MockDeleteBackend::default();
    let running = HashSet::new();

    let req_locked = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["junk-chrome".to_string(), "locked-app".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&req_locked, &session, &env, &running, &backend, |_| {}).is_err());

    let req_sys = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::Permanent,
        selected_item_ids: vec!["forged-sys".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&req_sys, &session, &env, &running, &backend, |_| {}).is_err());
    assert!(backend.recycled.lock().expect("lock").is_empty());
    assert!(backend.permanent_std.lock().expect("lock").is_empty());
}

#[test]
fn gate_3_rejects_deleting_100_percent_of_duplicate_group() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let session = build_sample_session(&env);
    let backend = MockDeleteBackend::default();
    let running = HashSet::new();

    // Selecting ALL members of grp-1 without explicit opt-in must be rejected hard.
    let req_all = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["dup-1".to_string(), "dup-2".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&req_all, &session, &env, &running, &backend, |_| {}).is_err());

    // Selecting ALL members of grp-1 with explicit opt-in for that groupId succeeds.
    let req_all_opted_in = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["dup-1".to_string(), "dup-2".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: vec!["grp-1".to_string()],
    };
    let full_outcome =
        execute_guarded_cleanup(&req_all_opted_in, &session, &env, &running, &backend, |_| {})
            .expect("explicit opt-in allows deleting all copies");
    assert_eq!(full_outcome.batch_result.succeeded_count, 2);
    assert_eq!(full_outcome.batch_result.reclaimed_bytes, 200_000);
    assert!(full_outcome.succeeded_ids.contains("dup-1"));
    assert!(full_outcome.succeeded_ids.contains("dup-2"));

    // Selecting only 1 member leaves 1 original safe and succeeds without opt-in.
    let req_one = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["dup-2".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    let outcome =
        execute_guarded_cleanup(&req_one, &session, &env, &running, &backend, |_| {}).expect("ok");
    assert_eq!(outcome.batch_result.succeeded_count, 1);
    assert_eq!(outcome.batch_result.reclaimed_bytes, 100_000);
    assert!(outcome.succeeded_ids.contains("dup-2"));
}

#[test]
fn gate_4_skips_running_browser_cache_and_batches_elevated_uac_cancel() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let session = build_sample_session(&env);

    // Chrome is currently running -> must be skipped with BrowserRunning without calling backend!
    let mut running = HashSet::new();
    running.insert("chrome.exe".to_string());

    let backend = MockDeleteBackend {
        fail_elevated_with: Some((
            SkipReasonCode::UacCancelled,
            "Permintaan UAC dibatalkan.".to_string(),
        )),
        ..MockDeleteBackend::default()
    };

    let req = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::Permanent,
        selected_item_ids: vec![
            "junk-chrome".to_string(),
            "dup-2".to_string(),
            "orphan-pf".to_string(),
        ],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };

    let mut progress_count = 0usize;
    let outcome = execute_guarded_cleanup(&req, &session, &env, &running, &backend, |_| {
        progress_count += 1;
    })
    .expect("cleanup executes");

    assert_eq!(progress_count, 3);
    assert_eq!(outcome.batch_result.succeeded_count, 1);
    assert_eq!(outcome.batch_result.reclaimed_bytes, 100_000);
    assert_eq!(outcome.batch_result.skipped_items.len(), 2);

    assert!(outcome
        .batch_result
        .skipped_items
        .iter()
        .any(|s| s.reason_code == SkipReasonCode::BrowserRunning));
    assert!(outcome
        .batch_result
        .skipped_items
        .iter()
        .any(|s| s.reason_code == SkipReasonCode::UacCancelled));
    assert_eq!(backend.elevated_batches.lock().expect("lock").len(), 1);
}

#[test]
fn elevated_manifest_revalidation_only_deletes_verified_orphan_program_files() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());

    let active_dir = env.program_files.join("ActiveApp");
    let exe_dir = env.program_files.join("MysteryExeApp");
    let orphan_dir = env.program_files.join("CleanOrphanApp");
    fs::create_dir_all(&active_dir).expect("active");
    fs::create_dir_all(&exe_dir).expect("exe");
    fs::create_dir_all(&orphan_dir).expect("orphan");

    fs::write(active_dir.join("data.log"), b"active").expect("w1");
    fs::write(exe_dir.join("tool.exe"), b"MZ").expect("w2");
    fs::write(orphan_dir.join("old.log"), b"orphan").expect("w3");

    let app_index = AppIndex::from_entries(vec![InstalledApp {
        display_name: "ActiveApp".to_string(),
        publisher: None,
        source: AppSource::Win32Registry,
        package_family_name: None,
        owned_dirs: vec![active_dir.clone()],
    }]);

    let manifest_path = temp.path().join("manifest.json");
    let result_path = temp.path().join("result.json");
    let manifest = ElevatedDeleteManifest {
        session_token: "tok-1".to_string(),
        result_path: result_path.to_string_lossy().into_owned(),
        targets: vec![
            ElevatedTarget {
                path: env.windows_dir.to_string_lossy().into_owned(),
                display_name: "Windows".to_string(),
                size_bytes: 1,
            },
            ElevatedTarget {
                path: active_dir.to_string_lossy().into_owned(),
                display_name: "ActiveApp".to_string(),
                size_bytes: 1,
            },
            ElevatedTarget {
                path: exe_dir.to_string_lossy().into_owned(),
                display_name: "MysteryExeApp".to_string(),
                size_bytes: 1,
            },
            ElevatedTarget {
                path: orphan_dir.to_string_lossy().into_owned(),
                display_name: "CleanOrphanApp".to_string(),
                size_bytes: 6,
            },
        ],
    };
    fs::write(
        &manifest_path,
        serde_json::to_string(&manifest).expect("ser"),
    )
    .expect("write manifest");

    execute_elevated_manifest(&manifest_path, &env, &app_index).expect("run manifest");

    let report: ElevatedDeleteReport =
        serde_json::from_str(&fs::read_to_string(&result_path).expect("read res")).expect("de");

    assert_eq!(report.succeeded_paths.len(), 1);
    assert_eq!(report.skipped_items.len(), 3);
    assert!(!orphan_dir.exists(), "verified orphan should be deleted");
    assert!(active_dir.exists(), "active app must survive");
    assert!(exe_dir.exists(), "folder with .exe must survive");
    assert!(env.windows_dir.exists(), "system dir must survive");
}

#[test]
fn standard_permanent_delete_removes_regular_file_and_rejects_junction() {
    let temp = TempDir::new().expect("temp");
    let sample = temp.path().join("trash.tmp");
    fs::write(&sample, b"bye").expect("write");
    delete_permanently_standard(&sample, false).expect("delete file");
    assert!(!sample.exists());

    #[cfg(windows)]
    {
        let target_dir = temp.path().join("real_target");
        let junction_dir = temp.path().join("junc");
        fs::create_dir_all(&target_dir).expect("target");
        fs::write(target_dir.join("precious.txt"), b"keep").expect("keep");

        let status = std::process::Command::new("cmd")
            .args([
                "/C",
                "mklink",
                "/J",
                junction_dir.to_str().expect("utf8"),
                target_dir.to_str().expect("utf8"),
            ])
            .status()
            .expect("mklink");
        assert!(status.success());

        let err = delete_permanently_standard(&junction_dir, true).expect_err("must reject junction");
        assert_eq!(err.0, SkipReasonCode::PermissionDenied);
        assert!(target_dir.join("precious.txt").exists());

        let _ = fs::remove_dir(&junction_dir);
    }
}
