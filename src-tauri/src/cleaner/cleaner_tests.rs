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
use crate::scanner::folder_tree::{FolderTreeStore, SYNTHETIC_WINDOWS_TILE_NAME};
use crate::scanner::walker::WalkEntry;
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

fn make_walk_entry(path: &Path, is_dir: bool, physical_size: u64) -> WalkEntry {
    WalkEntry {
        path: path.to_path_buf(),
        is_dir,
        logical_size: physical_size,
        physical_size,
        modified_unix_sec: 1_700_000_000,
        created_unix_sec: 1_700_000_000,
        is_cloud_synced: false,
        is_dev_artifact: false,
        dev_artifact_item_count: 0,
    }
}

fn find_tree_node_id_by_path(
    tree: &FolderTreeStore,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    target_path: &Path,
) -> Option<String> {
    let target_key = crate::scanner::walker::normalize_path_key(target_path);
    let mut stack = vec!["root".to_string()];
    while let Some(node_id) = stack.pop() {
        let payload = tree
            .get_children(&node_id, 0, 1000, env, app_index, &[])
            .ok()?;
        for child in payload.children {
            if crate::scanner::walker::normalize_path_key(Path::new(&child.item.path)) == target_key
            {
                return Some(child.node_id);
            }
            if child.has_children {
                stack.push(child.node_id);
            }
        }
    }
    None
}

fn find_synthetic_node_id(
    tree: &FolderTreeStore,
    env: &ClassificationEnv,
    app_index: &AppIndex,
) -> Option<String> {
    let payload = tree
        .get_children("root", 0, 1000, env, app_index, &[])
        .ok()?;
    payload
        .children
        .into_iter()
        .find(|c| c.is_synthetic_summary || c.item.display_name == SYNTHETIC_WINDOWS_TILE_NAME)
        .map(|c| c.node_id)
}

#[allow(clippy::too_many_arguments)]
fn make_dir_item(
    id: &str,
    path: &str,
    category: FindingCategory,
    safety_level: SafetyLevel,
    rule_code: &str,
    size_bytes: u64,
) -> ScanItem {
    let mut item = make_item(id, path, category, safety_level, rule_code, size_bytes, None, false);
    item.is_directory = true;
    item
}

#[test]
fn gate_1_rejects_mismatched_scan_id_and_unknown_item_id() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let session = build_sample_session(&env);
    let backend = MockDeleteBackend::default();
    let app_index = AppIndex::default();
    let running = HashSet::new();

    let wrong_scan = DeleteRequest {
        scan_id: "scan-stale".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["junk-chrome".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&wrong_scan, &session, &env, &app_index, &running, &backend, |_| {}).is_err());

    let forged_id = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["not-in-cache".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&forged_id, &session, &env, &app_index, &running, &backend, |_| {}).is_err());
    assert!(backend.recycled.lock().expect("lock").is_empty());
}

#[test]
fn gate_2_hard_rejects_locked_item_and_system_path() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let session = build_sample_session(&env);
    let backend = MockDeleteBackend::default();
    let app_index = AppIndex::default();
    let running = HashSet::new();

    let req_locked = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["junk-chrome".to_string(), "locked-app".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&req_locked, &session, &env, &app_index, &running, &backend, |_| {}).is_err());

    let req_sys = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::Permanent,
        selected_item_ids: vec!["forged-sys".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&req_sys, &session, &env, &app_index, &running, &backend, |_| {}).is_err());
    assert!(backend.recycled.lock().expect("lock").is_empty());
    assert!(backend.permanent_std.lock().expect("lock").is_empty());
}

#[test]
fn gate_3_rejects_deleting_100_percent_of_duplicate_group() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let session = build_sample_session(&env);
    let backend = MockDeleteBackend::default();
    let app_index = AppIndex::default();
    let running = HashSet::new();

    // Selecting ALL members of grp-1 without explicit opt-in must be rejected hard.
    let req_all = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["dup-1".to_string(), "dup-2".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(&req_all, &session, &env, &app_index, &running, &backend, |_| {}).is_err());

    // Selecting ALL members of grp-1 with explicit opt-in for that groupId succeeds.
    let req_all_opted_in = DeleteRequest {
        scan_id: "scan-abc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["dup-1".to_string(), "dup-2".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: vec!["grp-1".to_string()],
    };
    let full_outcome = execute_guarded_cleanup(
        &req_all_opted_in,
        &session,
        &env,
        &app_index,
        &running,
        &backend,
        |_| {},
    )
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
    let outcome = execute_guarded_cleanup(
        &req_one,
        &session,
        &env,
        &app_index,
        &running,
        &backend,
        |_| {},
    )
    .expect("ok");
    assert_eq!(outcome.batch_result.succeeded_count, 1);
    assert_eq!(outcome.batch_result.reclaimed_bytes, 100_000);
    assert!(outcome.succeeded_ids.contains("dup-2"));
}

#[test]
fn gate_4_skips_running_browser_cache_and_batches_elevated_uac_cancel() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let session = build_sample_session(&env);
    let app_index = AppIndex::default();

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
    let outcome =
        execute_guarded_cleanup(&req, &session, &env, &app_index, &running, &backend, |_| {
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
fn gate2_rejects_folder_containing_locked_descendant_or_system_ancestor() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let dev_root = temp.path().join("Users").join("Dev");
    let active_app_dir = dev_root.join("ActiveApp");
    let app_index = AppIndex::from_entries(vec![InstalledApp {
        display_name: "ActiveApp".to_string(),
        publisher: None,
        source: AppSource::Win32Registry,
        package_family_name: None,
        owned_dirs: vec![active_app_dir.clone()],
    }]);

    let tree_root = temp.path().join("ScanRoot");
    let parent_with_locked = tree_root.join("MixedFolder");
    let locked_child = parent_with_locked.join("Protected");
    let app_index_with_child = AppIndex::from_entries(vec![
        InstalledApp {
            display_name: "ActiveApp".to_string(),
            publisher: None,
            source: AppSource::Win32Registry,
            package_family_name: None,
            owned_dirs: vec![active_app_dir.clone()],
        },
        InstalledApp {
            display_name: "ProtectedChild".to_string(),
            publisher: None,
            source: AppSource::Win32Registry,
            package_family_name: None,
            owned_dirs: vec![locked_child.clone()],
        },
    ]);

    let tree = FolderTreeStore::build_for_target(
        &tree_root,
        vec![
            make_walk_entry(&parent_with_locked, true, 0),
            make_walk_entry(&locked_child, true, 0),
            make_walk_entry(&locked_child.join("app.dll"), false, 4096),
            make_walk_entry(&parent_with_locked.join("notes.txt"), false, 1024),
        ],
        Vec::new(),
        Some(50_000),
        &env,
        &app_index_with_child,
        &[],
    );

    let mixed_id = find_tree_node_id_by_path(&tree, &env, &app_index_with_child, &parent_with_locked)
        .expect("mixed node");
    let synthetic_id = find_synthetic_node_id(&tree, &env, &app_index_with_child)
        .expect("synthetic node");

    let pf_ancestor_item = make_dir_item(
        "pf-ancestor",
        &temp.path().to_string_lossy(),
        FindingCategory::FolderMap,
        SafetyLevel::CheckFirst,
        "SR-FALLBACK",
        10_000,
    );
    let active_app_ancestor_item = make_dir_item(
        "app-ancestor",
        &dev_root.to_string_lossy(),
        FindingCategory::FolderMap,
        SafetyLevel::CheckFirst,
        "SR-FALLBACK",
        10_000,
    );
    let packages_ancestor_item = make_dir_item(
        "packages-ancestor",
        &env.local_app_data.to_string_lossy(),
        FindingCategory::FolderMap,
        SafetyLevel::CheckFirst,
        "SR-FALLBACK",
        10_000,
    );

    let mut session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-g2".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 5,
        junk_items: Vec::new(),
        duplicate_groups: Vec::new(),
        large_and_app_items: vec![
            pf_ancestor_item,
            active_app_ancestor_item,
            packages_ancestor_item,
        ],
        total_safe_reclaimable_bytes: 0,
        folder_map_root: Some(tree.root_summary()),
    });
    session.folder_tree = Some(tree);

    let backend = MockDeleteBackend::default();
    let running = HashSet::new();

    for id in [
        mixed_id.as_str(),
        synthetic_id.as_str(),
        "pf-ancestor",
        "app-ancestor",
        "packages-ancestor",
    ] {
        let req = DeleteRequest {
            scan_id: "scan-g2".to_string(),
            mode: DeleteMode::RecycleBin,
            selected_item_ids: vec![id.to_string()],
            duplicate_keep_overrides: None,
            allow_delete_all_duplicate_group_ids: Vec::new(),
        };
        assert!(
            execute_guarded_cleanup(
                &req,
                &session,
                &env,
                &app_index,
                &running,
                &backend,
                |_| {}
            )
            .is_err(),
            "expected Gate 2 to reject id={id}"
        );
    }
    assert!(backend.recycled.lock().expect("lock").is_empty());
}

#[test]
fn gate2_does_not_confuse_sibling_prefix_paths() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let active_app_dir = temp.path().join("Users").join("Dev").join("ActiveApp");
    let sibling_old_dir = temp.path().join("Users").join("Dev2").join("Old");
    let app_index = AppIndex::from_entries(vec![InstalledApp {
        display_name: "ActiveApp".to_string(),
        publisher: None,
        source: AppSource::Win32Registry,
        package_family_name: None,
        owned_dirs: vec![active_app_dir],
    }]);

    let sibling_item = make_dir_item(
        "sibling-old",
        &sibling_old_dir.to_string_lossy(),
        FindingCategory::FolderMap,
        SafetyLevel::CheckFirst,
        "SR-FALLBACK",
        4096,
    );

    let session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-sib".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 5,
        junk_items: Vec::new(),
        duplicate_groups: Vec::new(),
        large_and_app_items: vec![sibling_item],
        total_safe_reclaimable_bytes: 0,
        folder_map_root: None,
    });

    let backend = MockDeleteBackend::default();
    let running = HashSet::new();
    let req = DeleteRequest {
        scan_id: "scan-sib".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["sibling-old".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    let outcome =
        execute_guarded_cleanup(&req, &session, &env, &app_index, &running, &backend, |_| {})
            .expect("sibling prefix path must not be blocked");
    assert_eq!(outcome.batch_result.succeeded_count, 1);
    assert_eq!(outcome.batch_result.reclaimed_bytes, 4096);
}

#[test]
fn gate2_allows_msix_inetcache_while_rejecting_package_root() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let pkg_root = env
        .local_app_data
        .join("Packages")
        .join("Contoso.Reader_8wekyb3d8bbwe");
    let inet_cache = pkg_root.join("AC").join("INetCache");

    let app_index = AppIndex::from_entries(vec![InstalledApp {
        display_name: "Contoso Reader".to_string(),
        publisher: Some("Contoso".to_string()),
        source: AppSource::MsixPackage,
        package_family_name: Some("Contoso.Reader_8wekyb3d8bbwe".to_string()),
        owned_dirs: vec![pkg_root.clone()],
    }]);

    let cache_item = make_dir_item(
        "msix-inetcache",
        &inet_cache.to_string_lossy(),
        FindingCategory::Junk,
        SafetyLevel::SafeToDelete,
        "SR-JNK-MSIX-CACHE",
        8192,
    );
    let pkg_item = make_dir_item(
        "msix-root",
        &pkg_root.to_string_lossy(),
        FindingCategory::FolderMap,
        SafetyLevel::CheckFirst,
        "SR-FALLBACK",
        65536,
    );

    let session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-msix".to_string(),
        mode: ScanMode::Quick,
        duration_ms: 5,
        junk_items: vec![cache_item],
        duplicate_groups: Vec::new(),
        large_and_app_items: vec![pkg_item],
        total_safe_reclaimable_bytes: 8192,
        folder_map_root: None,
    });

    let backend = MockDeleteBackend::default();
    let running = HashSet::new();

    let reject_req = DeleteRequest {
        scan_id: "scan-msix".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["msix-root".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(
        execute_guarded_cleanup(
            &reject_req,
            &session,
            &env,
            &app_index,
            &running,
            &backend,
            |_| {}
        )
        .is_err(),
        "package root itself must be rejected by Gate 2"
    );

    let allow_req = DeleteRequest {
        scan_id: "scan-msix".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["msix-inetcache".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    let outcome = execute_guarded_cleanup(
        &allow_req,
        &session,
        &env,
        &app_index,
        &running,
        &backend,
        |_| {},
    )
    .expect("AC\\INetCache must pass Gate 2");
    assert_eq!(outcome.batch_result.succeeded_count, 1);
    assert_eq!(outcome.batch_result.reclaimed_bytes, 8192);
}

#[test]
fn gate3_allows_deleting_build_dist_folder_when_src_copy_remains() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let app_index = AppIndex::default();

    let proj_dir = temp.path().join("proj");
    let src_logo = proj_dir.join("src").join("logo.png");
    let dist_dir = proj_dir.join("dist");
    let dist_logo = dist_dir.join("logo.png");

    let tree = FolderTreeStore::build_for_target(
        &proj_dir,
        vec![
            make_walk_entry(&proj_dir.join("src"), true, 0),
            make_walk_entry(&src_logo, false, 50_000),
            make_walk_entry(&dist_dir, true, 0),
            make_walk_entry(&dist_logo, false, 50_000),
        ],
        Vec::new(),
        None,
        &env,
        &app_index,
        &[],
    );
    let dist_node_id =
        find_tree_node_id_by_path(&tree, &env, &app_index, &dist_dir).expect("dist node");

    let dup_src = make_item(
        "dup-src",
        &src_logo.to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::CheckFirst,
        "SR-DUP-ORIGINAL",
        50_000,
        None,
        false,
    );
    let dup_dist = make_item(
        "dup-dist",
        &dist_logo.to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::SafeToDelete,
        "SR-DUP-EXTRA",
        50_000,
        None,
        false,
    );

    let mut session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-dist".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 5,
        junk_items: Vec::new(),
        duplicate_groups: vec![DuplicateGroup {
            group_id: "grp-proj".to_string(),
            content_hash: "abc".to_string(),
            file_size_bytes: 50_000,
            reclaimable_bytes: 50_000,
            kept_item_id: "dup-src".to_string(),
            members: vec![dup_src, dup_dist],
        }],
        large_and_app_items: Vec::new(),
        total_safe_reclaimable_bytes: 50_000,
        folder_map_root: Some(tree.root_summary()),
    });
    session.folder_tree = Some(tree);

    let backend = MockDeleteBackend::default();
    let running = HashSet::new();
    let req = DeleteRequest {
        scan_id: "scan-dist".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec![dist_node_id],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    let outcome =
        execute_guarded_cleanup(&req, &session, &env, &app_index, &running, &backend, |_| {})
            .expect("deleting proj\\dist while proj\\src remains must succeed");
    assert_eq!(outcome.batch_result.succeeded_count, 1);
    assert_eq!(outcome.deleted_paths, vec![dist_dir]);
}

#[test]
fn gate3_blocks_parent_folder_deleting_all_duplicate_copies_without_override() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let app_index = AppIndex::default();

    let root_dir = temp.path().join("workspace");
    let proj_dir = root_dir.join("proj");
    let src_logo = proj_dir.join("src").join("logo.png");
    let dist_logo = proj_dir.join("dist").join("logo.png");

    let tree = FolderTreeStore::build_for_target(
        &root_dir,
        vec![
            make_walk_entry(&proj_dir, true, 0),
            make_walk_entry(&proj_dir.join("src"), true, 0),
            make_walk_entry(&src_logo, false, 50_000),
            make_walk_entry(&proj_dir.join("dist"), true, 0),
            make_walk_entry(&dist_logo, false, 50_000),
        ],
        Vec::new(),
        None,
        &env,
        &app_index,
        &[],
    );
    let proj_node_id =
        find_tree_node_id_by_path(&tree, &env, &app_index, &proj_dir).expect("proj node");

    let dup_src = make_item(
        "dup-src",
        &src_logo.to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::CheckFirst,
        "SR-DUP-ORIGINAL",
        50_000,
        None,
        false,
    );
    let dup_dist = make_item(
        "dup-dist",
        &dist_logo.to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::SafeToDelete,
        "SR-DUP-EXTRA",
        50_000,
        None,
        false,
    );

    let mut session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-parent-dup".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 5,
        junk_items: Vec::new(),
        duplicate_groups: vec![DuplicateGroup {
            group_id: "grp-proj".to_string(),
            content_hash: "abc".to_string(),
            file_size_bytes: 50_000,
            reclaimable_bytes: 50_000,
            kept_item_id: "dup-src".to_string(),
            members: vec![dup_src, dup_dist],
        }],
        large_and_app_items: Vec::new(),
        total_safe_reclaimable_bytes: 50_000,
        folder_map_root: Some(tree.root_summary()),
    });
    session.folder_tree = Some(tree);

    let backend = MockDeleteBackend::default();
    let running = HashSet::new();

    let req_blocked = DeleteRequest {
        scan_id: "scan-parent-dup".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec![proj_node_id.clone()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(execute_guarded_cleanup(
        &req_blocked,
        &session,
        &env,
        &app_index,
        &running,
        &backend,
        |_| {}
    )
    .is_err());

    let req_override = DeleteRequest {
        scan_id: "scan-parent-dup".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec![proj_node_id],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: vec!["grp-proj".to_string()],
    };
    let outcome = execute_guarded_cleanup(
        &req_override,
        &session,
        &env,
        &app_index,
        &running,
        &backend,
        |_| {},
    )
    .expect("override allows deleting parent folder containing all duplicates");
    assert_eq!(outcome.batch_result.succeeded_count, 1);
    assert_eq!(outcome.deleted_paths, vec![proj_dir]);
}

#[test]
fn gate3_blocks_cross_tab_folder_plus_duplicate_wiping_100_percent() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let app_index = AppIndex::default();

    let root_dir = temp.path().join("docs");
    let dir_a = root_dir.join("dirA");
    let dir_b = root_dir.join("dirB");
    let orig_pdf = dir_a.join("orig.pdf");
    let copy_pdf = dir_b.join("copy.pdf");

    let tree = FolderTreeStore::build_for_target(
        &root_dir,
        vec![
            make_walk_entry(&dir_a, true, 0),
            make_walk_entry(&orig_pdf, false, 80_000),
            make_walk_entry(&dir_b, true, 0),
            make_walk_entry(&copy_pdf, false, 80_000),
        ],
        Vec::new(),
        None,
        &env,
        &app_index,
        &[],
    );
    let dir_a_node_id =
        find_tree_node_id_by_path(&tree, &env, &app_index, &dir_a).expect("dirA node");

    let dup_a = make_item(
        "dup-a",
        &orig_pdf.to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::CheckFirst,
        "SR-DUP-ORIGINAL",
        80_000,
        None,
        false,
    );
    let dup_b = make_item(
        "dup-b",
        &copy_pdf.to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::SafeToDelete,
        "SR-DUP-EXTRA",
        80_000,
        None,
        false,
    );

    let mut session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-cross".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 5,
        junk_items: Vec::new(),
        duplicate_groups: vec![DuplicateGroup {
            group_id: "grp-pdf".to_string(),
            content_hash: "pdfhash".to_string(),
            file_size_bytes: 80_000,
            reclaimable_bytes: 80_000,
            kept_item_id: "dup-a".to_string(),
            members: vec![dup_a, dup_b],
        }],
        large_and_app_items: Vec::new(),
        total_safe_reclaimable_bytes: 80_000,
        folder_map_root: Some(tree.root_summary()),
    });
    session.folder_tree = Some(tree);

    let backend = MockDeleteBackend::default();
    let running = HashSet::new();
    let req = DeleteRequest {
        scan_id: "scan-cross".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec![dir_a_node_id, "dup-b".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    assert!(
        execute_guarded_cleanup(&req, &session, &env, &app_index, &running, &backend, |_| {})
            .is_err()
    );
    assert!(backend.recycled.lock().expect("lock").is_empty());
}

#[test]
fn deduplicates_nested_parent_and_child_selections() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let app_index = AppIndex::default();

    let parent_dir = temp.path().join("Kuliah").join("Lama");
    let child_file = parent_dir.join("video.mp4");

    let parent_item = make_dir_item(
        "dir-lama",
        &parent_dir.to_string_lossy(),
        FindingCategory::FolderMap,
        SafetyLevel::CheckFirst,
        "SR-FALLBACK",
        10_000_000,
    );
    let child_item = make_item(
        "file-video",
        &child_file.to_string_lossy(),
        FindingCategory::LargeAndApps,
        SafetyLevel::CheckFirst,
        "SR-FALLBACK",
        8_000_000,
        None,
        false,
    );

    let session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-nested".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 5,
        junk_items: Vec::new(),
        duplicate_groups: Vec::new(),
        large_and_app_items: vec![parent_item, child_item],
        total_safe_reclaimable_bytes: 0,
        folder_map_root: None,
    });

    let backend = MockDeleteBackend::default();
    let running = HashSet::new();
    // Pass child before parent to verify sorting by depth ascending.
    let req = DeleteRequest {
        scan_id: "scan-nested".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec!["file-video".to_string(), "dir-lama".to_string()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    let outcome =
        execute_guarded_cleanup(&req, &session, &env, &app_index, &running, &backend, |_| {})
            .expect("nested dedup should succeed");

    assert_eq!(backend.recycled.lock().expect("lock").len(), 1);
    assert_eq!(outcome.batch_result.succeeded_count, 1);
    assert_eq!(outcome.batch_result.reclaimed_bytes, 10_000_000);
    assert_eq!(outcome.deleted_paths, vec![parent_dir]);
    assert!(outcome.succeeded_ids.contains("dir-lama"));
    assert!(outcome.succeeded_ids.contains("file-video"));
}

#[test]
fn gate4_preserves_child_associated_process_after_nested_dedup() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let app_index = AppIndex::default();

    let cache_parent = env
        .local_app_data
        .join("Google")
        .join("Chrome")
        .join("User Data")
        .join("Default")
        .join("Cache");
    let cache_child = cache_parent.join("Cache_Data");

    let parent_item = make_dir_item(
        "fm-chrome-cache-parent",
        &cache_parent.to_string_lossy(),
        FindingCategory::FolderMap,
        SafetyLevel::CheckFirst,
        "SR-FM-FOLDER",
        80_000_000,
    );
    let child_item = make_item(
        "junk-chrome-cache-data",
        &cache_child.to_string_lossy(),
        FindingCategory::Junk,
        SafetyLevel::SafeToDelete,
        "SR-JNK-CHROME",
        75_000_000,
        Some("chrome.exe"),
        false,
    );

    let session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-nested-proc".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 5,
        junk_items: vec![child_item],
        duplicate_groups: Vec::new(),
        large_and_app_items: vec![parent_item],
        total_safe_reclaimable_bytes: 75_000_000,
        folder_map_root: None,
    });

    let backend = MockDeleteBackend::default();
    let mut running = HashSet::new();
    running.insert("chrome.exe".to_string());

    // Pass child before parent to confirm depth sorting keeps parent while preserving child's process guard.
    let req = DeleteRequest {
        scan_id: "scan-nested-proc".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec![
            "junk-chrome-cache-data".to_string(),
            "fm-chrome-cache-parent".to_string(),
        ],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };

    let outcome =
        execute_guarded_cleanup(&req, &session, &env, &app_index, &running, &backend, |_| {})
            .expect("cleanup returns skip report instead of hard error");

    assert_eq!(outcome.batch_result.succeeded_count, 0);
    assert_eq!(outcome.batch_result.reclaimed_bytes, 0);
    assert_eq!(outcome.batch_result.skipped_items.len(), 1);
    assert_eq!(
        outcome.batch_result.skipped_items[0].reason_code,
        SkipReasonCode::BrowserRunning
    );
    assert!(outcome.batch_result.skipped_items[0]
        .user_message
        .contains("chrome.exe"));
    assert!(backend.recycled.lock().expect("lock").is_empty());
}

#[test]
fn post_cleanup_prunes_tree_and_descendant_items_across_tabs() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let app_index = AppIndex::default();

    let root_dir = temp.path().join("Data");
    let old_dir = root_dir.join("Old");
    let keep_dir = root_dir.join("Keep");
    let old_video = old_dir.join("video.mp4");
    let keep_video = keep_dir.join("keep.mp4");
    let old_dup = old_dir.join("dup.pdf");
    let keep_dup = keep_dir.join("dup.pdf");

    let tree = FolderTreeStore::build_for_target(
        &root_dir,
        vec![
            make_walk_entry(&old_dir, true, 0),
            make_walk_entry(&old_video, false, 8_000_000),
            make_walk_entry(&old_dup, false, 200_000),
            make_walk_entry(&keep_dir, true, 0),
            make_walk_entry(&keep_video, false, 5_000_000),
            make_walk_entry(&keep_dup, false, 200_000),
        ],
        Vec::new(),
        None,
        &env,
        &app_index,
        &[],
    );
    let old_node_id =
        find_tree_node_id_by_path(&tree, &env, &app_index, &old_dir).expect("old node");
    let old_video_node_id =
        find_tree_node_id_by_path(&tree, &env, &app_index, &old_video).expect("old video node");

    let mut session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-prune".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 5,
        junk_items: Vec::new(),
        duplicate_groups: vec![DuplicateGroup {
            group_id: "grp-1".to_string(),
            content_hash: "h".to_string(),
            file_size_bytes: 200_000,
            reclaimable_bytes: 200_000,
            kept_item_id: "dup-keep".to_string(),
            members: vec![
                make_item(
                    "dup-old",
                    &old_dup.to_string_lossy(),
                    FindingCategory::Duplicate,
                    SafetyLevel::SafeToDelete,
                    "SR-DUP-EXTRA",
                    200_000,
                    None,
                    false,
                ),
                make_item(
                    "dup-keep",
                    &keep_dup.to_string_lossy(),
                    FindingCategory::Duplicate,
                    SafetyLevel::CheckFirst,
                    "SR-DUP-ORIGINAL",
                    200_000,
                    None,
                    false,
                ),
            ],
        }],
        large_and_app_items: vec![
            make_item(
                "large-old",
                &old_video.to_string_lossy(),
                FindingCategory::LargeAndApps,
                SafetyLevel::CheckFirst,
                "SR-FALLBACK",
                8_000_000,
                None,
                false,
            ),
            make_item(
                "large-keep",
                &keep_video.to_string_lossy(),
                FindingCategory::LargeAndApps,
                SafetyLevel::CheckFirst,
                "SR-FALLBACK",
                5_000_000,
                None,
                false,
            ),
        ],
        total_safe_reclaimable_bytes: 200_000,
        folder_map_root: Some(tree.root_summary()),
    });
    session.folder_tree = Some(tree);

    let backend = MockDeleteBackend::default();
    let running = HashSet::new();
    let req = DeleteRequest {
        scan_id: "scan-prune".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec![old_node_id.clone()],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };
    let outcome =
        execute_guarded_cleanup(&req, &session, &env, &app_index, &running, &backend, |_| {})
            .expect("delete old dir");

    session.remove_deleted_items(&outcome.succeeded_ids, &outcome.deleted_paths);

    let pruned_tree = session.folder_tree.as_ref().expect("tree exists");
    assert!(pruned_tree
        .resolve_item_by_id(&old_node_id, &env, &app_index, &[])
        .is_none());
    assert!(pruned_tree
        .resolve_item_by_id(&old_video_node_id, &env, &app_index, &[])
        .is_none());
    assert_eq!(pruned_tree.root_summary().total_bytes, 5_200_000);
    assert_eq!(
        session.payload.folder_map_root.as_ref().expect("root").total_bytes,
        5_200_000
    );

    assert_eq!(session.payload.large_and_app_items.len(), 1);
    assert_eq!(session.payload.large_and_app_items[0].id, "large-keep");
    assert!(!session.items_by_id.contains_key("large-old"));
    assert!(!session.items_by_id.contains_key("dup-old"));

    assert_eq!(session.payload.duplicate_groups[0].members.len(), 1);
    assert_eq!(session.payload.duplicate_groups[0].members[0].id, "dup-keep");
    assert_eq!(
        session.duplicate_group_members["grp-1"],
        vec!["dup-keep".to_string()]
    );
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

#[test]
fn gate2_skips_user_excluded_paths_and_ancestors_without_prefix_collision() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let app_index = AppIndex::default();

    let projects_dir = temp.path().join("Projects");
    let skripsi_dir = projects_dir.join("Skripsi");
    let skripsi_file = skripsi_dir.join("bab1.docx");
    let sibling_dir = temp.path().join("SkripsiFinal");
    let sibling_file = sibling_dir.join("clean.bin");
    let excluded_single = temp.path().join("keep_single.bin");

    fs::create_dir_all(&skripsi_dir).expect("skripsi");
    fs::create_dir_all(&sibling_dir).expect("sibling");
    fs::write(&skripsi_file, b"keep").expect("skripsi file");
    fs::write(&sibling_file, b"ok").expect("sibling file");
    fs::write(&excluded_single, b"keep single").expect("single");

    let mut item_parent_dir = make_item(
        "parent-projects",
        &projects_dir.to_string_lossy(),
        FindingCategory::FolderMap,
        SafetyLevel::CheckFirst,
        "SR-FM-FOLDER",
        500,
        None,
        false,
    );
    item_parent_dir.is_directory = true;

    let item_child = make_item(
        "child-skripsi",
        &skripsi_file.to_string_lossy(),
        FindingCategory::LargeAndApps,
        SafetyLevel::CheckFirst,
        "SR-LARGE-FILE",
        100,
        None,
        false,
    );

    let item_single = make_item(
        "single-excl",
        &excluded_single.to_string_lossy(),
        FindingCategory::Junk,
        SafetyLevel::SafeToDelete,
        "SR-JNK-TEMP",
        200,
        None,
        false,
    );

    let item_sibling = make_item(
        "sibling-ok",
        &sibling_file.to_string_lossy(),
        FindingCategory::LargeAndApps,
        SafetyLevel::CheckFirst,
        "SR-LARGE-FILE",
        300,
        None,
        false,
    );

    let session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-excl-clean".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 10,
        junk_items: vec![item_single],
        duplicate_groups: Vec::new(),
        large_and_app_items: vec![item_child, item_sibling, item_parent_dir],
        total_safe_reclaimable_bytes: 200,
        folder_map_root: None,
    });

    let excluded_roots = vec![skripsi_dir.clone(), excluded_single.clone()];
    let backend = MockDeleteBackend::default();
    let running = HashSet::new();
    let req = DeleteRequest {
        scan_id: "scan-excl-clean".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec![
            "parent-projects".to_string(),
            "child-skripsi".to_string(),
            "single-excl".to_string(),
            "sibling-ok".to_string(),
        ],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };

    let outcome = super::execute_guarded_cleanup_with_exclusions(
        &req,
        &session,
        &env,
        &app_index,
        &running,
        &excluded_roots,
        &backend,
        |_| {},
    )
    .expect("mixed batch should succeed safely");

    assert_eq!(outcome.batch_result.succeeded_count, 1);
    assert_eq!(outcome.batch_result.reclaimed_bytes, 300);
    assert!(outcome.succeeded_ids.contains("sibling-ok"));
    assert_eq!(outcome.batch_result.skipped_items.len(), 3);
    assert!(outcome
        .batch_result
        .skipped_items
        .iter()
        .all(|s| s.reason_code == SkipReasonCode::ExcludedByUser));
}

#[test]
fn cleanup_records_accurate_category_breakdown_for_succeeded_items_only() {
    let temp = TempDir::new().expect("temp");
    let env = mock_env(temp.path());
    let app_index = AppIndex::default();

    let f_junk = temp.path().join("junk.tmp");
    let f_dup = temp.path().join("dup.bin");
    let f_dup_keep = temp.path().join("dup_keep.bin");
    let f_large = temp.path().join("large.iso");
    let f_map = temp.path().join("map.dat");
    for f in [&f_junk, &f_dup, &f_dup_keep, &f_large, &f_map] {
        fs::write(f, b"data").expect("write");
    }

    let junk = make_item(
        "i-junk",
        &f_junk.to_string_lossy(),
        FindingCategory::Junk,
        SafetyLevel::SafeToDelete,
        "SR-JNK-TEMP",
        100,
        None,
        false,
    );

    let dup_del = make_item(
        "i-dup-del",
        &f_dup.to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::SafeToDelete,
        "SR-DUP-EXACT",
        200,
        None,
        false,
    );

    let dup_keep = make_item(
        "i-dup-keep",
        &f_dup_keep.to_string_lossy(),
        FindingCategory::Duplicate,
        SafetyLevel::SafeToDelete,
        "SR-DUP-EXACT",
        200,
        None,
        false,
    );

    let large = make_item(
        "i-large",
        &f_large.to_string_lossy(),
        FindingCategory::LargeAndApps,
        SafetyLevel::CheckFirst,
        "SR-LARGE-FILE",
        300,
        None,
        false,
    );

    let map_item = make_item(
        "i-map",
        &f_map.to_string_lossy(),
        FindingCategory::FolderMap,
        SafetyLevel::CheckFirst,
        "SR-FM-FILE",
        400,
        None,
        false,
    );

    let session = CachedScanSession::from_payload(ScanResultPayload {
        scan_id: "scan-cat".to_string(),
        mode: ScanMode::CustomFolder,
        duration_ms: 10,
        junk_items: vec![junk],
        duplicate_groups: vec![DuplicateGroup {
            group_id: "g-1".to_string(),
            content_hash: "abc".to_string(),
            file_size_bytes: 200,
            reclaimable_bytes: 200,
            kept_item_id: "i-dup-keep".to_string(),
            members: vec![dup_keep, dup_del],
        }],
        large_and_app_items: vec![large, map_item],
        total_safe_reclaimable_bytes: 300,
        folder_map_root: None,
    });

    let backend = MockDeleteBackend::default();
    let running = HashSet::new();
    let req = DeleteRequest {
        scan_id: "scan-cat".to_string(),
        mode: DeleteMode::RecycleBin,
        selected_item_ids: vec![
            "i-junk".to_string(),
            "i-dup-del".to_string(),
            "i-large".to_string(),
            "i-map".to_string(),
        ],
        duplicate_keep_overrides: None,
        allow_delete_all_duplicate_group_ids: Vec::new(),
    };

    let outcome =
        execute_guarded_cleanup(&req, &session, &env, &app_index, &running, &backend, |_| {})
            .expect("cleanup ok");

    let bd = &outcome.batch_result.category_breakdown;
    assert_eq!(bd.junk_count, 1);
    assert_eq!(bd.junk_bytes, 100);
    assert_eq!(bd.duplicate_count, 1);
    assert_eq!(bd.duplicate_bytes, 200);
    assert_eq!(bd.large_and_apps_count, 1);
    assert_eq!(bd.large_and_apps_bytes, 300);
    assert_eq!(bd.folder_map_count, 1);
    assert_eq!(bd.folder_map_bytes, 400);
}
