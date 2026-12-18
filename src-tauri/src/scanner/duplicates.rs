use std::collections::HashMap;
use std::fs::File;
use std::io::{Read, Seek, SeekFrom};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Instant;

use uuid::Uuid;

use crate::classifier::app_registry::AppIndex;
use crate::classifier::rules::{is_inside_downloads, ClassificationEnv};
use crate::classifier::{classify_item, ClassifyInput, DuplicateRole};
use crate::models::{DuplicateGroup, FindingCategory, ScanItem};
use crate::scanner::walker::{
    is_path_under_root, is_reparse_or_cloud_placeholder, normalize_path_key,
};

const PARTIAL_WINDOW_BYTES: usize = 4096;
const FULL_STREAM_BUFFER_BYTES: usize = 128 * 1024;
const MAX_HASH_THREADS: usize = 4;

/// A candidate regular file eligible for duplicate comparison.
#[derive(Debug, Clone)]
pub struct DuplicateCandidate {
    pub path: PathBuf,
    pub size_bytes: u64,
    pub modified_unix_sec: u64,
    pub created_unix_sec: u64,
    pub is_cloud_synced: bool,
}

/// Real measured progress snapshot emitted during duplicate hashing stages.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct DuplicateProgress {
    pub processed: u64,
    pub percent: u8,
    pub estimated_remaining_sec: Option<u64>,
}

/// Runs the 3-stage BLAKE3 duplicate detection pipeline from `docs/TDD.md` Section 5.3:
/// 1. Exact byte size grouping (`>= min_duplicate_bytes`)
/// 2. Partial 8 KB BLAKE3 fingerprint (4 KB head + 4 KB tail)
/// 3. Full streaming 128 KB BLAKE3 hash with bounded worker threads and cancellation
pub fn find_duplicates<F>(
    candidates: Vec<DuplicateCandidate>,
    min_duplicate_bytes: u64,
    max_workers: usize,
    env: &ClassificationEnv,
    app_index: &AppIndex,
    cancel_token: &AtomicBool,
    mut on_progress: F,
) -> Vec<DuplicateGroup>
where
    F: FnMut(&Path, DuplicateProgress) + Send,
{
    if cancel_token.load(Ordering::Acquire) {
        return Vec::new();
    }

    // Stage 1: Exact byte size grouping (zero disk reads).
    let mut by_size: HashMap<u64, Vec<DuplicateCandidate>> = HashMap::new();
    for cand in candidates {
        if cand.size_bytes < min_duplicate_bytes {
            continue;
        }
        by_size.entry(cand.size_bytes).or_default().push(cand);
    }

    // Stage 2: Parallel partial 8 KB BLAKE3 fingerprint (4 KB head + 4 KB tail).
    let mut stage2_queue: Vec<DuplicateCandidate> = Vec::new();
    for (_size, group) in by_size {
        if group.len() >= 2 {
            stage2_queue.extend(group);
        }
    }

    if stage2_queue.is_empty() || cancel_token.load(Ordering::Acquire) {
        return Vec::new();
    }

    let stage2_workers = max_workers
        .clamp(1, MAX_HASH_THREADS)
        .min(stage2_queue.len());
    let stage2_total = stage2_queue.len() as u64;
    let stage2_started = Instant::now();
    let stage2_index = AtomicUsize::new(0);
    let stage2_hashed = AtomicUsize::new(0);
    let stage2_results: Mutex<Vec<(DuplicateCandidate, [u8; 32])>> =
        Mutex::new(Vec::with_capacity(stage2_queue.len()));
    let progress_cb = Mutex::new(&mut on_progress);

    std::thread::scope(|scope| {
        for _ in 0..stage2_workers {
            scope.spawn(|| loop {
                if cancel_token.load(Ordering::Acquire) {
                    break;
                }
                let idx = stage2_index.fetch_add(1, Ordering::Relaxed);
                let Some(cand) = stage2_queue.get(idx) else {
                    break;
                };
                if is_reparse_or_cloud_placeholder(&cand.path) {
                    continue;
                }
                if let Some(partial) = compute_partial_blake3(&cand.path, cand.size_bytes) {
                    let count = stage2_hashed.fetch_add(1, Ordering::Relaxed) as u64 + 1;
                    let percent = ((count.saturating_mul(50)) / stage2_total.max(1)).min(50) as u8;
                    let elapsed = stage2_started.elapsed().as_secs_f64();
                    let eta = if count >= 4 && elapsed >= 0.5 {
                        let remaining = stage2_total.saturating_sub(count) as f64;
                        Some(((elapsed / count as f64) * remaining).ceil() as u64)
                    } else {
                        None
                    };
                    if let Ok(mut cb) = progress_cb.try_lock() {
                        cb(
                            &cand.path,
                            DuplicateProgress {
                                processed: count,
                                percent,
                                estimated_remaining_sec: eta,
                            },
                        );
                    }
                    if let Ok(mut guard) = stage2_results.lock() {
                        guard.push((cand.clone(), partial));
                    }
                }
            });
        }
    });

    if cancel_token.load(Ordering::Acquire) {
        return Vec::new();
    }

    let mut by_partial: HashMap<(u64, [u8; 32]), Vec<DuplicateCandidate>> = HashMap::new();
    for (cand, partial) in stage2_results.into_inner().unwrap_or_default() {
        by_partial
            .entry((cand.size_bytes, partial))
            .or_default()
            .push(cand);
    }

    // Collect only candidates that survived Stage 2 collisions.
    let mut stage3_queue: Vec<DuplicateCandidate> = Vec::new();
    for (_key, group) in by_partial {
        if group.len() >= 2 {
            stage3_queue.extend(group);
        }
    }

    if stage3_queue.is_empty() || cancel_token.load(Ordering::Acquire) {
        return Vec::new();
    }

    // Stage 3: Full streaming 128 KB BLAKE3 hashing with bounded concurrency.
    let worker_count = max_workers
        .clamp(1, MAX_HASH_THREADS)
        .min(stage3_queue.len());
    let stage3_total_bytes: u64 = stage3_queue.iter().map(|c| c.size_bytes).sum();
    let stage3_done_bytes = AtomicU64::new(0);
    let stage3_started = Instant::now();
    let next_index = AtomicUsize::new(0);
    let results: Mutex<Vec<(DuplicateCandidate, String)>> =
        Mutex::new(Vec::with_capacity(stage3_queue.len()));

    std::thread::scope(|scope| {
        for _ in 0..worker_count {
            scope.spawn(|| loop {
                if cancel_token.load(Ordering::Acquire) {
                    break;
                }
                let idx = next_index.fetch_add(1, Ordering::Relaxed);
                let Some(cand) = stage3_queue.get(idx) else {
                    break;
                };
                if is_reparse_or_cloud_placeholder(&cand.path) {
                    continue;
                }
                if let Some(full_hash) = compute_full_blake3(&cand.path, cancel_token) {
                    let count = stage2_hashed.fetch_add(1, Ordering::Relaxed) as u64 + 1;
                    let done_bytes = stage3_done_bytes
                        .fetch_add(cand.size_bytes, Ordering::Relaxed)
                        .saturating_add(cand.size_bytes);
                    let pct_part = ((u128::from(done_bytes) * 50)
                        / u128::from(stage3_total_bytes.max(1)))
                    .min(50) as u8;
                    let percent = 50 + pct_part;
                    let elapsed = stage3_started.elapsed().as_secs_f64();
                    let eta = if done_bytes > 0 && elapsed >= 0.5 {
                        let remaining = stage3_total_bytes.saturating_sub(done_bytes) as f64;
                        Some(((elapsed / done_bytes as f64) * remaining).ceil() as u64)
                    } else {
                        None
                    };
                    if let Ok(mut cb) = progress_cb.try_lock() {
                        cb(
                            &cand.path,
                            DuplicateProgress {
                                processed: count,
                                percent,
                                estimated_remaining_sec: eta,
                            },
                        );
                    }
                    if let Ok(mut guard) = results.lock() {
                        guard.push((cand.clone(), full_hash));
                    }
                }
            });
        }
    });

    if cancel_token.load(Ordering::Acquire) {
        return Vec::new();
    }

    let hashed_items = results.into_inner().unwrap_or_default();
    let mut by_full_hash: HashMap<(u64, String), Vec<DuplicateCandidate>> = HashMap::new();
    for (cand, hash_hex) in hashed_items {
        by_full_hash
            .entry((cand.size_bytes, hash_hex))
            .or_default()
            .push(cand);
    }

    // Build DuplicateGroup objects with deterministic original (`kept_item_id`) priority.
    let mut groups = Vec::new();
    for ((file_size_bytes, content_hash), mut members_raw) in by_full_hash {
        if members_raw.len() < 2 {
            continue;
        }
        members_raw.sort_by_key(|a| original_priority_key(a, env));

        let mut kept_item_id = String::new();
        let mut members = Vec::with_capacity(members_raw.len());

        for (idx, cand) in members_raw.into_iter().enumerate() {
            let role = if idx == 0 {
                DuplicateRole::Original
            } else {
                DuplicateRole::Extra
            };

            let mut input = ClassifyInput::file(&cand.path);
            input.is_cloud_synced = cand.is_cloud_synced;
            input.duplicate_role = role;
            let classified = classify_item(&input, env, app_index);

            let id = Uuid::new_v4().to_string();
            if idx == 0 {
                kept_item_id = id.clone();
            }

            let display_name = cand
                .path
                .file_name()
                .and_then(|n| n.to_str())
                .map(str::to_string)
                .unwrap_or_else(|| cand.path.to_string_lossy().into_owned());
            let parent_dir = cand
                .path
                .parent()
                .map(|p| p.to_string_lossy().into_owned())
                .unwrap_or_default();

            members.push(ScanItem {
                id,
                path: cand.path.to_string_lossy().into_owned(),
                display_name,
                parent_dir,
                is_directory: false,
                size_bytes: cand.size_bytes,
                modified_unix_sec: cand.modified_unix_sec,
                category: FindingCategory::Duplicate,
                safety_level: classified.safety_level,
                explanation: classified.explanation,
                // Duplicates are never auto-checked after scan (user reviews or uses batch select).
                default_checked: false,
                associated_process: classified.associated_process,
            });
        }

        let reclaimable_bytes = file_size_bytes.saturating_mul((members.len() - 1) as u64);
        groups.push(DuplicateGroup {
            group_id: Uuid::new_v4().to_string(),
            content_hash,
            file_size_bytes,
            reclaimable_bytes,
            kept_item_id,
            members,
        });
    }

    groups.sort_by_key(|a| std::cmp::Reverse(a.reclaimable_bytes));
    groups
}

/// Computes an 8 KB partial BLAKE3 hash (4 KB head + 4 KB tail + length) without reading the whole file.
pub fn compute_partial_blake3(path: &Path, size_bytes: u64) -> Option<[u8; 32]> {
    let mut file = File::open(path).ok()?;
    let mut hasher = blake3::Hasher::new();
    hasher.update(&size_bytes.to_le_bytes());

    if size_bytes <= (PARTIAL_WINDOW_BYTES * 2) as u64 {
        let mut buf = vec![0u8; size_bytes as usize];
        file.read_exact(&mut buf).ok()?;
        hasher.update(&buf);
    } else {
        let mut head = [0u8; PARTIAL_WINDOW_BYTES];
        file.read_exact(&mut head).ok()?;
        hasher.update(&head);

        file.seek(SeekFrom::End(-(PARTIAL_WINDOW_BYTES as i64)))
            .ok()?;
        let mut tail = [0u8; PARTIAL_WINDOW_BYTES];
        file.read_exact(&mut tail).ok()?;
        hasher.update(&tail);
    }

    Some(*hasher.finalize().as_bytes())
}

/// Computes the full streaming BLAKE3 hex digest using a 128 KB buffer, polling `cancel_token`
/// on every read chunk so cancellation stops immediately even on multi-GB files.
pub fn compute_full_blake3(path: &Path, cancel_token: &AtomicBool) -> Option<String> {
    let mut file = File::open(path).ok()?;
    let mut hasher = blake3::Hasher::new();
    let mut buffer = vec![0u8; FULL_STREAM_BUFFER_BYTES];

    loop {
        if cancel_token.load(Ordering::Relaxed) {
            return None;
        }
        let read_bytes = file.read(&mut buffer).ok()?;
        if read_bytes == 0 {
            break;
        }
        hasher.update(&buffer[..read_bytes]);
    }

    Some(hasher.finalize().to_hex().to_string())
}

/// Priority tuple for picking `kept_item_id` (smaller tuple = higher priority to keep):
/// 1. Outside Downloads & Temp (`0`) > Downloads (`1`) > Temp (`2`)
/// 2. Clean filename without copy suffix (`0`) > copy-named file (`1`)
/// 3. Earliest timestamp (`created` or fallback `modified`)
/// 4. Normalized path string as final deterministic tie-breaker
fn original_priority_key(cand: &DuplicateCandidate, env: &ClassificationEnv) -> (u8, u8, u64, String) {
    let location_rank = if is_path_under_root(&cand.path, &env.temp_dir) {
        2
    } else if is_inside_downloads(&cand.path, env) {
        1
    } else {
        0
    };

    let copy_rank = if has_copy_filename_pattern(&cand.path) {
        1
    } else {
        0
    };

    let earliest_ts = if cand.created_unix_sec > 0 {
        cand.created_unix_sec
    } else {
        cand.modified_unix_sec
    };

    (
        location_rank,
        copy_rank,
        earliest_ts,
        normalize_path_key(&cand.path),
    )
}

/// Detects common Windows copy filename suffixes like `file (1).pdf`, `file - Copy.jpg`,
/// `file - Salinan.docx`, or `Copy of file.txt`.
pub fn has_copy_filename_pattern(path: &Path) -> bool {
    let Some(stem) = path.file_stem().and_then(|s| s.to_str()) else {
        return false;
    };
    let lower = stem.trim().to_ascii_lowercase();

    if lower.ends_with(" - copy")
        || lower.ends_with(" - salinan")
        || lower.starts_with("copy of ")
        || lower.starts_with("salinan ")
    {
        return true;
    }

    // Check trailing ` (<digits>)` e.g. `report (1)` or `photo (23)`.
    if let Some(without_close) = lower.strip_suffix(')') {
        if let Some(open_idx) = without_close.rfind(" (") {
            let inside = &without_close[open_idx + 2..];
            if !inside.is_empty() && inside.chars().all(|c| c.is_ascii_digit()) {
                return true;
            }
        }
    }

    false
}
