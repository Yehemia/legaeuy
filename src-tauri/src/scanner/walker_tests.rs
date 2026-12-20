use std::fs;
use std::path::Path;
use std::sync::atomic::{AtomicBool, Ordering};

use tempfile::TempDir;

use super::*;

#[test]
fn attribute_bitmasks_detect_reparse_and_cloud_placeholders() {
    assert!(is_reparse_point_attr(FILE_ATTRIBUTE_REPARSE_POINT));
    assert!(is_reparse_point_attr(FILE_ATTRIBUTE_REPARSE_POINT | 0x0000_0010));
    assert!(!is_reparse_point_attr(0x0000_0020));

    assert!(is_cloud_placeholder_attr(FILE_ATTRIBUTE_OFFLINE));
    assert!(is_cloud_placeholder_attr(FILE_ATTRIBUTE_RECALL_ON_OPEN));
    assert!(is_cloud_placeholder_attr(
        FILE_ATTRIBUTE_RECALL_ON_DATA_ACCESS
    ));
    assert!(!is_cloud_placeholder_attr(0x0000_0020));
}

#[test]
fn path_under_root_handles_case_and_prefix_boundaries() {
    let root = Path::new(r"C:\Users\Alice\OneDrive");
    assert!(is_path_under_root(
        Path::new(r"c:\users\alice\onedrive\Documents\report.pdf"),
        root
    ));
    assert!(is_path_under_root(
        Path::new(r"\\?\C:\Users\Alice\OneDrive\"),
        root
    ));
    assert!(!is_path_under_root(
        Path::new(r"C:\Users\Alice\OneDriveBackup\report.pdf"),
        root
    ));
    assert!(is_path_under_root(
        Path::new(r"C:\Windows\System32"),
        Path::new(r"C:\")
    ));
}

#[cfg(windows)]
#[test]
fn walk_safe_skips_real_windows_junction_without_infinite_loop() {
    let temp = TempDir::new().expect("tempdir");
    let parent = temp.path().join("parent");
    fs::create_dir_all(&parent).expect("create parent");

    let alpha = parent.join("alpha.txt");
    let zeta = parent.join("zeta.txt");
    fs::write(&alpha, b"alpha content").expect("write alpha");
    fs::write(&zeta, b"zeta content").expect("write zeta");

    let junction = parent.join("loop_junction");
    let status = std::process::Command::new("cmd")
        .args([
            "/C",
            "mklink",
            "/J",
            junction.to_str().expect("junction utf8"),
            parent.to_str().expect("parent utf8"),
        ])
        .status()
        .expect("run mklink /J");
    assert!(status.success(), "mklink /J should succeed without admin");
    assert!(is_reparse_point(&junction));

    let cancel = AtomicBool::new(false);
    let options = WalkOptions {
        cloud_roots: Vec::new(),
        ..WalkOptions::default()
    };

    let mut visited_names = Vec::new();
    let stats = walk_safe(&parent, &options, &cancel, |entry| {
        if let Some(name) = entry.path.file_name().and_then(|n| n.to_str()) {
            visited_names.push(name.to_string());
        }
    });

    // Clean up junction before TempDir drop.
    let _ = fs::remove_dir(&junction);

    visited_names.sort();
    assert!(!stats.cancelled);
    assert_eq!(stats.skipped_reparse_points, 1);
    assert_eq!(stats.visited_files, 2);
    assert_eq!(visited_names, vec!["alpha.txt", "zeta.txt"]);
}

#[test]
fn walk_safe_flags_cloud_synced_and_respects_excluded_roots() {
    let temp = TempDir::new().expect("tempdir");
    let onedrive = temp.path().join("OneDrive");
    let local = temp.path().join("Local");
    let excluded = temp.path().join("Excluded");

    fs::create_dir_all(&onedrive).expect("create onedrive");
    fs::create_dir_all(&local).expect("create local");
    fs::create_dir_all(&excluded).expect("create excluded");

    fs::write(onedrive.join("synced.txt"), b"cloud").expect("write synced");
    fs::write(local.join("normal.txt"), b"local").expect("write normal");
    fs::write(excluded.join("secret.txt"), b"skip").expect("write excluded");

    let cancel = AtomicBool::new(false);
    let options = WalkOptions {
        cloud_roots: vec![onedrive.clone()],
        excluded_roots: vec![excluded],
        ..WalkOptions::default()
    };

    let mut entries = Vec::new();
    let stats = walk_safe(temp.path(), &options, &cancel, |entry| {
        entries.push(entry);
    });

    assert_eq!(stats.visited_files, 2);
    let synced = entries
        .iter()
        .find(|e| e.path.ends_with("synced.txt"))
        .expect("synced entry");
    let normal = entries
        .iter()
        .find(|e| e.path.ends_with("normal.txt"))
        .expect("normal entry");
    assert!(synced.is_cloud_synced);
    assert!(!normal.is_cloud_synced);
    assert!(!entries.iter().any(|e| e.path.ends_with("secret.txt")));
}

#[test]
fn walk_safe_stops_immediately_when_cancelled() {
    let temp = TempDir::new().expect("tempdir");
    for i in 0..20 {
        fs::write(temp.path().join(format!("file_{i:02}.bin")), b"payload")
            .expect("write test file");
    }

    let cancel = AtomicBool::new(false);
    let options = WalkOptions {
        cloud_roots: Vec::new(),
        ..WalkOptions::default()
    };

    let stats = walk_safe(temp.path(), &options, &cancel, |_entry| {
        cancel.store(true, Ordering::Relaxed);
    });

    assert!(stats.cancelled);
    assert_eq!(stats.visited_files, 1);
}

#[test]
fn physical_file_size_reads_real_file_and_falls_back_on_missing() {
    let temp = TempDir::new().expect("tempdir");
    let file = temp.path().join("sample.bin");
    let data = vec![0xABu8; 8192];
    fs::write(&file, &data).expect("write sample");

    let phys = physical_file_size(&file, data.len() as u64);
    assert_eq!(phys, 8192);

    let missing = temp.path().join("does_not_exist.bin");
    assert_eq!(physical_file_size(&missing, 1234), 1234);
}

#[test]
fn compressed_size_query_only_triggers_for_compressed_or_sparse_attrs() {
    assert!(!needs_compressed_size_query(0x0000_0020)); // FILE_ATTRIBUTE_ARCHIVE
    assert!(needs_compressed_size_query(FILE_ATTRIBUTE_COMPRESSED));
    assert!(needs_compressed_size_query(FILE_ATTRIBUTE_SPARSE_FILE));
    assert!(needs_compressed_size_query(
        FILE_ATTRIBUTE_COMPRESSED | 0x0000_0020
    ));
}

#[test]
fn walk_safe_parallel_matches_cloud_flags_excludes_roots_and_cancels() {
    let temp = TempDir::new().expect("tempdir");
    let onedrive = temp.path().join("OneDrive");
    let local = temp.path().join("Local").join("Nested");
    let excluded = temp.path().join("Excluded");

    fs::create_dir_all(&onedrive).expect("onedrive");
    fs::create_dir_all(&local).expect("local");
    fs::create_dir_all(&excluded).expect("excluded");

    fs::write(onedrive.join("doc.txt"), b"cloud-data").expect("doc");
    fs::write(local.join("movie.bin"), vec![1u8; 4096]).expect("movie");
    fs::write(excluded.join("ignore.txt"), b"skip").expect("skip");

    let cancel = AtomicBool::new(false);
    let git_dir = temp.path().join("Local").join(".git");
    let node_mods = temp.path().join("Local").join("node_modules");
    fs::create_dir_all(&git_dir).expect("git");
    fs::create_dir_all(&node_mods).expect("node_modules");
    fs::write(git_dir.join("HEAD"), b"ref: refs/heads/main").expect("head");
    fs::write(node_mods.join("pkg.js"), b"module.exports = {}").expect("pkg");

    let options = WalkOptions {
        cloud_roots: vec![onedrive],
        excluded_roots: vec![excluded],
        excluded_dir_names: vec![".git".to_string(), "node_modules".to_string()],
        ..WalkOptions::default()
    };

    let collected = Mutex::new(Vec::new());
    let stats = walk_safe_parallel(temp.path(), &options, 4, &cancel, |batch| {
        collected.lock().expect("lock").extend(batch);
    });

    let entries = collected.into_inner().expect("entries");
    assert!(!stats.cancelled);
    assert_eq!(stats.visited_files, 2);
    assert!(entries
        .iter()
        .find(|e| e.path.ends_with("doc.txt"))
        .expect("doc")
        .is_cloud_synced);
    assert!(!entries
        .iter()
        .find(|e| e.path.ends_with("movie.bin"))
        .expect("movie")
        .is_cloud_synced);
    assert!(!entries.iter().any(|e| e.path.ends_with("ignore.txt")));

    // Pre-cancelled parallel walk exits immediately without visiting files.
    let pre_cancel = AtomicBool::new(true);
    let cancelled_stats = walk_safe_parallel(temp.path(), &options, 4, &pre_cancel, |_| {});
    assert!(cancelled_stats.cancelled);
    assert_eq!(cancelled_stats.visited_files, 0);
}

#[cfg(windows)]
#[test]
fn walk_safe_parallel_skips_real_windows_junction_without_infinite_loop() {
    let temp = TempDir::new().expect("tempdir");
    let parent = temp.path().join("parent");
    fs::create_dir_all(&parent).expect("create parent");

    fs::write(parent.join("alpha.txt"), b"alpha content").expect("write alpha");
    fs::write(parent.join("zeta.txt"), b"zeta content").expect("write zeta");

    let junction = parent.join("loop_junction");
    let status = std::process::Command::new("cmd")
        .args([
            "/C",
            "mklink",
            "/J",
            junction.to_str().expect("junction utf8"),
            parent.to_str().expect("parent utf8"),
        ])
        .status()
        .expect("run mklink /J");
    assert!(status.success(), "mklink /J should succeed without admin");

    let cancel = AtomicBool::new(false);
    let options = WalkOptions {
        cloud_roots: Vec::new(),
        ..WalkOptions::default()
    };

    let visited = Mutex::new(Vec::new());
    let stats = walk_safe_parallel(&parent, &options, 4, &cancel, |batch| {
        let mut g = visited.lock().expect("lock");
        for entry in batch {
            if let Some(name) = entry.path.file_name().and_then(|n| n.to_str()) {
                g.push(name.to_string());
            }
        }
    });

    let (dir_bytes, dir_files, dir_cancelled) = directory_physical_size(&parent, &cancel);
    let (st_bytes, st_files, st_cancelled) =
        directory_physical_size_single_thread(&parent, &cancel);
    let _ = fs::remove_dir(&junction);

    let mut names = visited.into_inner().expect("visited");
    names.sort();
    assert!(!stats.cancelled);
    assert_eq!(stats.skipped_reparse_points, 1);
    assert_eq!(stats.visited_files, 2);
    assert_eq!(names, vec!["alpha.txt", "zeta.txt"]);
    assert!(!dir_cancelled);
    assert_eq!(dir_files, 2);
    assert_eq!(dir_bytes, 25);
    assert!(!st_cancelled);
    assert_eq!(st_files, 2);
    assert_eq!(st_bytes, 25);
}

#[test]
fn walker_summarizes_dev_artifact_dir_without_emitting_inner_files() {
    let temp = TempDir::new().expect("tempdir");
    let project = temp.path().join("project");
    let node_modules = project.join("node_modules");
    fs::create_dir_all(node_modules.join("pkg-a")).expect("pkg-a");
    fs::create_dir_all(node_modules.join("pkg-b")).expect("pkg-b");

    fs::write(project.join("index.js"), vec![1u8; 128]).expect("index.js");
    let mut expected_dev_bytes = 0u64;
    for i in 0..50 {
        let dir = if i < 25 {
            node_modules.join("pkg-a")
        } else {
            node_modules.join("pkg-b")
        };
        let len = 64 + i as u64;
        fs::write(dir.join(format!("mod_{i:02}.js")), vec![2u8; len as usize]).expect("mod file");
        expected_dev_bytes += len;
    }

    let cancel = AtomicBool::new(false);
    let options = WalkOptions {
        cloud_roots: Vec::new(),
        dev_artifact_dir_names: vec!["node_modules".to_string()],
        emit_dirs: false,
        ..WalkOptions::default()
    };

    // Test walk_safe
    let mut seq_entries = Vec::new();
    let seq_stats = walk_safe(&project, &options, &cancel, |e| seq_entries.push(e));
    assert!(!seq_stats.cancelled);
    assert_eq!(seq_entries.len(), 2, "expected only index.js and node_modules summary");
    let seq_dev = seq_entries
        .iter()
        .find(|e| e.is_dev_artifact)
        .expect("dev artifact summary in walk_safe");
    assert!(seq_dev.is_dir);
    assert_eq!(seq_dev.physical_size, expected_dev_bytes);
    assert_eq!(seq_dev.dev_artifact_item_count, 50);
    assert!(!seq_entries.iter().any(|e| e.path.to_string_lossy().contains("mod_")));

    // Test walk_safe_parallel
    let par_collected = Mutex::new(Vec::new());
    let par_stats = walk_safe_parallel(&project, &options, 4, &cancel, |batch| {
        par_collected.lock().expect("lock").extend(batch);
    });
    let par_entries = par_collected.into_inner().expect("par entries");
    assert!(!par_stats.cancelled);
    assert_eq!(par_entries.len(), 2, "expected only index.js and node_modules summary");
    let par_dev = par_entries
        .iter()
        .find(|e| e.is_dev_artifact)
        .expect("dev artifact summary in walk_safe_parallel");
    assert!(par_dev.is_dir);
    assert_eq!(par_dev.physical_size, expected_dev_bytes);
    assert_eq!(par_dev.dev_artifact_item_count, 50);
    assert!(!par_entries.iter().any(|e| e.path.to_string_lossy().contains("mod_")));
}

#[test]
fn recommended_workers_leaves_one_thread_free_and_caps_at_eight() {
    assert_eq!(compute_recommended_workers(0), 1);
    assert_eq!(compute_recommended_workers(1), 1);
    assert_eq!(compute_recommended_workers(2), 1);
    assert_eq!(compute_recommended_workers(4), 3);
    assert_eq!(compute_recommended_workers(8), 7);
    assert_eq!(compute_recommended_workers(12), 8);
    assert_eq!(compute_recommended_workers(32), 8);
    let runtime = recommended_scan_workers();
    assert!((1..=8).contains(&runtime));
}

#[test]
fn walk_safe_parallel_shares_nested_dev_artifact_subtrees_without_duplicates() {
    let temp = TempDir::new().expect("tempdir");
    let root = temp.path().join("workspace");
    let nm = root.join("node_modules");
    let nested_nm = nm.join("pkg-a").join("node_modules").join("dep");
    let deep_target = root.join("rust-app").join("target").join("debug").join("deps");
    fs::create_dir_all(&nested_nm).expect("nested node_modules");
    fs::create_dir_all(&deep_target).expect("deep target");

    fs::write(root.join("README.md"), vec![0u8; 40]).expect("readme");
    fs::write(nm.join("a.js"), vec![1u8; 100]).expect("a.js");
    fs::write(nested_nm.join("b.js"), vec![2u8; 250]).expect("b.js");
    fs::write(deep_target.join("lib.rlib"), vec![3u8; 500]).expect("lib.rlib");

    let cancel = AtomicBool::new(false);
    let options = WalkOptions {
        cloud_roots: Vec::new(),
        dev_artifact_dir_names: vec!["node_modules".to_string(), "target".to_string()],
        emit_dirs: true,
        ..WalkOptions::default()
    };

    let collected = Mutex::new(Vec::new());
    let stats = walk_safe_parallel(&root, &options, 4, &cancel, |batch| {
        collected.lock().expect("lock").extend(batch);
    });
    let entries = collected.into_inner().expect("entries");

    assert!(!stats.cancelled);
    assert_eq!(stats.visited_files, 4);

    let dev_entries: Vec<_> = entries.iter().filter(|e| e.is_dev_artifact).collect();
    assert_eq!(dev_entries.len(), 2, "only outer node_modules and target should emit");

    let nm_entry = dev_entries
        .iter()
        .find(|e| e.path == nm)
        .expect("outer node_modules summary");
    assert_eq!(nm_entry.physical_size, 350);
    assert_eq!(nm_entry.dev_artifact_item_count, 2);

    let target_entry = dev_entries
        .iter()
        .find(|e| e.path == root.join("rust-app").join("target"))
        .expect("target summary");
    assert_eq!(target_entry.physical_size, 500);
    assert_eq!(target_entry.dev_artifact_item_count, 1);

    // Ensure no duplicate non-dev entry was emitted for node_modules or target,
    // and no inner files escaped into the batch stream.
    assert!(!entries
        .iter()
        .any(|e| !e.is_dev_artifact && (e.path == nm || e.path == target_entry.path)));
    assert!(!entries
        .iter()
        .any(|e| e.path.ends_with("a.js") || e.path.ends_with("b.js") || e.path.ends_with("lib.rlib")));
}

#[cfg(windows)]
#[test]
fn walk_safe_parallel_skips_junction_inside_dev_artifact_dir() {
    let temp = TempDir::new().expect("tempdir");
    let root = temp.path().join("proj");
    let nm = root.join("node_modules");
    fs::create_dir_all(&nm).expect("node_modules");
    fs::write(nm.join("index.js"), vec![7u8; 64]).expect("index.js");

    let junction = nm.join("self_loop");
    let status = std::process::Command::new("cmd")
        .args([
            "/C",
            "mklink",
            "/J",
            junction.to_str().expect("junction utf8"),
            nm.to_str().expect("nm utf8"),
        ])
        .status()
        .expect("run mklink /J");
    assert!(status.success(), "mklink /J should succeed without admin");

    let cancel = AtomicBool::new(false);
    let options = WalkOptions {
        cloud_roots: Vec::new(),
        dev_artifact_dir_names: vec!["node_modules".to_string()],
        emit_dirs: false,
        ..WalkOptions::default()
    };

    let collected = Mutex::new(Vec::new());
    let stats = walk_safe_parallel(&root, &options, 4, &cancel, |batch| {
        collected.lock().expect("lock").extend(batch);
    });
    let _ = fs::remove_dir(&junction);

    let entries = collected.into_inner().expect("entries");
    assert!(!stats.cancelled);
    assert_eq!(stats.skipped_reparse_points, 1);
    assert_eq!(entries.len(), 1);
    assert!(entries[0].is_dev_artifact);
    assert_eq!(entries[0].physical_size, 64);
    assert_eq!(entries[0].dev_artifact_item_count, 1);
}

#[cfg(windows)]
#[test]
fn find_pattern_and_filetime_helpers_behave_accurately() {
    let decode = |v: Vec<u16>| {
        let end = v.iter().position(|&c| c == 0).unwrap_or(v.len());
        String::from_utf16_lossy(&v[..end])
    };
    assert_eq!(decode(build_find_pattern(Path::new(r"C:\"))), r"C:\*");
    assert_eq!(
        decode(build_find_pattern(Path::new(r"C:\Users\Alice"))),
        r"C:\Users\Alice\*"
    );
    assert_eq!(
        decode(build_find_pattern(Path::new(r"C:\Users\Alice\"))),
        r"C:\Users\Alice\*"
    );

    let long_path = format!(r"C:\{}", "a".repeat(250));
    assert_eq!(
        decode(build_find_pattern(Path::new(&long_path))),
        format!(r"\\?\{long_path}\*")
    );

    // 2024-01-01T00:00:00Z = 1_704_067_200 unix seconds
    let total_secs = 11_644_473_600u64 + 1_704_067_200u64;
    let ticks = total_secs * 10_000_000u64;
    let ft = FILETIME {
        dwLowDateTime: ticks as u32,
        dwHighDateTime: (ticks >> 32) as u32,
    };
    assert_eq!(filetime_to_unix_sec(ft), 1_704_067_200);
}

#[test]
fn recommended_workers_throttles_hdd_to_single_thread() {
    assert_eq!(
        compute_recommended_workers_for_media(12, StorageMediaKind::Hdd),
        1
    );
    assert_eq!(
        compute_recommended_workers_for_media(4, StorageMediaKind::Hdd),
        1
    );
    assert_eq!(
        compute_recommended_workers_for_media(12, StorageMediaKind::Ssd),
        8
    );
    assert_eq!(
        compute_recommended_workers_for_media(8, StorageMediaKind::Unknown),
        7
    );
}

#[test]
fn drive_media_map_matches_longest_prefix_case_insensitively() {
    let map = DriveMediaMap::from_entries(vec![
        (PathBuf::from(r"C:\"), StorageMediaKind::Ssd),
        (PathBuf::from(r"D:\"), StorageMediaKind::Hdd),
        (PathBuf::from(r"D:\FastCache"), StorageMediaKind::Ssd),
    ]);

    assert_eq!(
        map.media_for_path(Path::new(r"c:\users\student\downloads")),
        StorageMediaKind::Ssd
    );
    assert_eq!(
        map.media_for_path(Path::new(r"d:\archive\videos")),
        StorageMediaKind::Hdd
    );
    assert_eq!(
        map.media_for_path(Path::new(r"D:\fastcache\temp")),
        StorageMediaKind::Ssd
    );
    assert_eq!(
        map.media_for_path(Path::new(r"E:\usb")),
        StorageMediaKind::Unknown
    );
    assert_eq!(
        map.workers_for_paths([
            Path::new(r"C:\Users\student\Downloads"),
            Path::new(r"D:\Videos"),
        ]),
        1
    );
}
