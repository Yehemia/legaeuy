use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};

use uuid::Uuid;

use crate::classifier::app_registry::{AppIndex, AppSource};
use crate::classifier::downloads_inspect::dir_contains_binary_extensions;
use crate::classifier::rules::{
    is_inside_per_user_programs, is_inside_program_files, is_msix_allowlisted_cache,
    match_system_lock, relative_segments_under, ClassificationEnv,
};
use crate::classifier::{classify_item, ClassifyInput};
use crate::models::{
    FindingCategory, FolderBreadcrumb, FolderChildrenPayload, FolderMapEntry, FolderNodeSummary,
    FolderTreeRootSummary, SafetyExplanation, SafetyLevel, ScanItem,
};
use crate::scanner::walker::{is_path_under_root, normalize_path_key, WalkEntry};

pub const ROOT_NODE_ID: &str = "root";
pub const QUICK_ROOT_LABEL: &str = "Area Scan Cepat";
pub const SYNTHETIC_WINDOWS_TILE_NAME: &str = "Area Sistem Windows & Terproteksi";
pub const RULE_TREE_CONTAINS_LOCKED: &str = "SR-TREE-CONTAINS-LOCKED";
pub const RULE_DEV_ARTIFACT: &str = "SR-DEV-ARTIFACT";
pub const RULE_DEV_GIT: &str = "SR-DEV-GIT";
pub const DEFAULT_FOLDER_CHILDREN_LIMIT: usize = 200;

/// Walked subtree attached under the virtual root during Quick Scan.
#[derive(Debug, Clone)]
pub struct FolderTreeSection {
    pub label: String,
    pub root_path: PathBuf,
    pub entries: Vec<WalkEntry>,
}

/// Pre-measured unexpanded directory summary (used for `Program Files` depth-1 and
/// locked `AppData\Local\Microsoft\Windows` / `Packages` summary nodes).
#[derive(Debug, Clone)]
pub struct ShallowDirSummary {
    pub path: PathBuf,
    pub display_name: Option<String>,
    pub size_bytes: u64,
    pub item_count: u64,
    pub modified_unix_sec: u64,
    pub is_cloud_synced: bool,
    pub is_self_locked: bool,
    pub self_locked_rule: Option<String>,
}

/// Resolved node returned to the backend cleanup validator (`cleaner/mod.rs`).
#[derive(Debug, Clone)]
pub struct ResolvedTreeItem {
    pub item: ScanItem,
    pub contains_locked_descendant: bool,
    pub is_synthetic_summary: bool,
}

#[derive(Debug, Clone)]
struct FolderNode {
    node_id: String,
    parent: Option<usize>,
    children: Vec<usize>,
    path: PathBuf,
    normalized_key: String,
    name: String,
    is_dir: bool,
    size_bytes: u64,
    item_count: u64,
    modified_unix_sec: u64,
    is_cloud_synced: bool,
    is_dev_artifact: bool,
    is_synthetic_summary: bool,
    is_virtual_root: bool,
    is_self_locked: bool,
    self_locked_rule: Option<String>,
    contains_locked_descendant: bool,
}

/// Arena-based folder tree supporting lazy paginated drill-down, bottom-up lock propagation,
/// and instant in-place pruning after deletion.
#[derive(Debug, Clone)]
pub struct FolderTreeStore {
    nodes: Vec<FolderNode>,
    id_to_index: HashMap<String, usize>,
    path_to_index: HashMap<String, usize>,
    root_index: usize,
    is_virtual_quick_root: bool,
}

impl FolderTreeStore {
    fn new_with_root(
        root_label: String,
        root_path: PathBuf,
        is_virtual_quick_root: bool,
    ) -> Self {
        let normalized_key = if is_virtual_quick_root {
            String::new()
        } else {
            normalize_path_key(&root_path)
        };
        let root_node = FolderNode {
            node_id: ROOT_NODE_ID.to_string(),
            parent: None,
            children: Vec::new(),
            path: root_path,
            normalized_key: normalized_key.clone(),
            name: root_label,
            is_dir: true,
            size_bytes: 0,
            item_count: 0,
            modified_unix_sec: 0,
            is_cloud_synced: false,
            is_dev_artifact: false,
            is_synthetic_summary: false,
            is_virtual_root: is_virtual_quick_root,
            is_self_locked: false,
            self_locked_rule: None,
            contains_locked_descendant: false,
        };
        let mut id_to_index = HashMap::new();
        id_to_index.insert(ROOT_NODE_ID.to_string(), 0);
        let mut path_to_index = HashMap::new();
        if !normalized_key.is_empty() {
            path_to_index.insert(normalized_key, 0);
        }
        Self {
            nodes: vec![root_node],
            id_to_index,
            path_to_index,
            root_index: 0,
            is_virtual_quick_root,
        }
    }

    /// Builds a virtual Quick Scan tree covering user folders, AppData (with heavy locked
    /// `Microsoft\Windows` & `Packages` kept as summary nodes), and depth-1 `Program Files`.
    pub fn build_for_quick(
        sections: Vec<FolderTreeSection>,
        shallow_summaries: Vec<ShallowDirSummary>,
        env: &ClassificationEnv,
        app_index: &AppIndex,
        active_procs: &[PathBuf],
    ) -> Self {
        let mut store =
            Self::new_with_root(QUICK_ROOT_LABEL.to_string(), PathBuf::new(), true);

        let mut section_roots: Vec<(PathBuf, String, usize)> = Vec::new();
        for section in sections {
            let root_key = normalize_path_key(&section.root_path);
            if root_key.is_empty() {
                continue;
            }
            let sec_idx = store.get_or_insert_child_dir(
                store.root_index,
                &section.root_path,
                Some(section.label.clone()),
                0,
                false,
            );
            section_roots.push((section.root_path.clone(), root_key, sec_idx));
            for entry in section.entries {
                store.insert_walk_entry(sec_idx, &section.root_path, entry);
            }
        }

        // Sort section roots longest-first so nested roots attach to their closest section.
        section_roots.sort_by_key(|(_, key, _)| std::cmp::Reverse(key.len()));

        for summary in shallow_summaries {
            let attached = section_roots
                .iter()
                .find(|(sec_path, _, _)| is_path_under_root(&summary.path, sec_path))
                .map(|(sec_path, _, sec_idx)| (*sec_idx, sec_path.clone()));

            if let Some((sec_idx, sec_path)) = attached {
                store.insert_shallow_summary(sec_idx, &sec_path, summary);
            } else {
                // Attach under Program Files / Program Files (x86) section when relevant, else root.
                let pf_parent = [&env.program_files, &env.program_files_x86]
                    .into_iter()
                    .find(|pf| {
                        is_path_under_root(&summary.path, pf)
                            && normalize_path_key(&summary.path) != normalize_path_key(pf)
                    });
                if let Some(pf_root) = pf_parent {
                    let pf_label = pf_root
                        .file_name()
                        .and_then(|n| n.to_str())
                        .map(str::to_string)
                        .unwrap_or_else(|| pf_root.to_string_lossy().into_owned());
                    let pf_idx = store.get_or_insert_child_dir(
                        store.root_index,
                        pf_root,
                        Some(pf_label),
                        0,
                        false,
                    );
                    store.insert_shallow_summary(pf_idx, pf_root, summary);
                } else {
                    store.insert_direct_summary(store.root_index, summary);
                }
            }
        }

        store.finalize_locked_and_aggregates(env, app_index, active_procs);
        store
    }

    /// Builds a full folder tree rooted at `target_root` for `DeepDrive` or `CustomFolder`.
    /// When `drive_used_bytes` is `Some(used)` and `used > scanned_bytes`, appends one locked
    /// synthetic summary child named `Area Sistem Windows & Terproteksi`.
    pub fn build_for_target(
        target_root: &Path,
        entries: Vec<WalkEntry>,
        shallow_summaries: Vec<ShallowDirSummary>,
        drive_used_bytes: Option<u64>,
        env: &ClassificationEnv,
        app_index: &AppIndex,
        active_procs: &[PathBuf],
    ) -> Self {
        let root_label = display_name_for_path(target_root);
        let mut store = Self::new_with_root(root_label, target_root.to_path_buf(), false);

        for entry in entries {
            store.insert_walk_entry(store.root_index, target_root, entry);
        }

        for summary in shallow_summaries {
            if is_path_under_root(&summary.path, target_root) {
                store.insert_shallow_summary(store.root_index, target_root, summary);
            }
        }

        store.finalize_locked_and_aggregates(env, app_index, active_procs);

        if let Some(used_bytes) = drive_used_bytes {
            let scanned_bytes = store.nodes[store.root_index].size_bytes;
            let remaining = used_bytes.saturating_sub(scanned_bytes);
            if remaining > 0 {
                store.append_synthetic_windows_tile(target_root, remaining);
            }
        }

        store
    }

    /// Returns lightweight root metadata stored on `ScanResultPayload`.
    pub fn root_summary(&self) -> FolderTreeRootSummary {
        let root = &self.nodes[self.root_index];
        FolderTreeRootSummary {
            root_node_id: root.node_id.clone(),
            root_label: root.name.clone(),
            root_path: if root.is_virtual_root {
                String::new()
            } else {
                root.path.to_string_lossy().into_owned()
            },
            total_bytes: root.size_bytes,
            total_items: root.item_count,
            is_virtual_quick_root: self.is_virtual_quick_root,
        }
    }

    /// Returns paginated direct children of `node_id` sorted by `size_bytes` desc then name asc.
    pub fn get_children(
        &self,
        node_id: &str,
        offset: usize,
        limit: usize,
        env: &ClassificationEnv,
        app_index: &AppIndex,
        active_procs: &[PathBuf],
    ) -> Result<FolderChildrenPayload, String> {
        let &idx = self
            .id_to_index
            .get(node_id)
            .ok_or_else(|| "Folder tidak ditemukan dalam hasil pemindaian aktif.".to_string())?;
        let current = &self.nodes[idx];

        let mut sorted_children = current.children.clone();
        sorted_children.sort_by(|&a, &b| {
            self.nodes[b]
                .size_bytes
                .cmp(&self.nodes[a].size_bytes)
                .then_with(|| {
                    self.nodes[a]
                        .name
                        .to_ascii_lowercase()
                        .cmp(&self.nodes[b].name.to_ascii_lowercase())
                })
        });

        let total_children_count = sorted_children.len();
        let parent_size = current.size_bytes;
        let effective_limit = limit.max(1);

        let children = sorted_children
            .into_iter()
            .skip(offset)
            .take(effective_limit)
            .map(|child_idx| {
                let child = &self.nodes[child_idx];
                let share_percent = if parent_size == 0 {
                    0.0
                } else {
                    ((child.size_bytes as f64) / (parent_size as f64)) * 100.0
                };
                let item = self.build_scan_item_for_node(child, env, app_index, active_procs);
                FolderMapEntry {
                    item,
                    node_id: child.node_id.clone(),
                    has_children: !child.children.is_empty(),
                    item_count: child.item_count,
                    share_percent,
                    contains_locked_descendant: child.contains_locked_descendant,
                    is_dev_artifact: child.is_dev_artifact,
                    is_synthetic_summary: child.is_synthetic_summary,
                }
            })
            .collect();

        Ok(FolderChildrenPayload {
            current_node: FolderNodeSummary {
                node_id: current.node_id.clone(),
                name: current.name.clone(),
                path: if current.is_virtual_root {
                    String::new()
                } else {
                    current.path.to_string_lossy().into_owned()
                },
                size_bytes: current.size_bytes,
                item_count: current.item_count,
                is_virtual_root: current.is_virtual_root,
            },
            breadcrumbs: self.build_breadcrumbs(idx),
            children,
            total_children_count,
        })
    }

    /// Resolves any node by `item_id` (`node_id`) for backend cleanup validation (Task 4).
    pub fn resolve_item_by_id(
        &self,
        item_id: &str,
        env: &ClassificationEnv,
        app_index: &AppIndex,
        active_procs: &[PathBuf],
    ) -> Option<ResolvedTreeItem> {
        let &idx = self.id_to_index.get(item_id)?;
        let node = &self.nodes[idx];
        if idx == self.root_index || node.is_virtual_root {
            return None;
        }
        Some(ResolvedTreeItem {
            item: self.build_scan_item_for_node(node, env, app_index, active_procs),
            contains_locked_descendant: node.contains_locked_descendant,
            is_synthetic_summary: node.is_synthetic_summary,
        })
    }

    /// Removes deleted nodes from the tree and subtracts their `size_bytes` and `item_count`
    /// from all ancestor directories in place.
    pub fn prune_deleted_paths(&mut self, deleted_paths: &[PathBuf]) {
        if deleted_paths.is_empty() {
            return;
        }

        let mut target_indices: HashSet<usize> = HashSet::new();
        for path in deleted_paths {
            let key = normalize_path_key(path);
            if let Some(&idx) = self.path_to_index.get(&key) {
                let node = &self.nodes[idx];
                if idx != self.root_index && !node.is_virtual_root && !node.is_synthetic_summary {
                    target_indices.insert(idx);
                }
            }
        }
        if target_indices.is_empty() {
            return;
        }

        // Only detach top-most nodes in the batch so deleting parent + child never double-deducts.
        let top_level: Vec<usize> = target_indices
            .iter()
            .copied()
            .filter(|&idx| {
                let mut cur = self.nodes[idx].parent;
                while let Some(parent_idx) = cur {
                    if target_indices.contains(&parent_idx) {
                        return false;
                    }
                    cur = self.nodes[parent_idx].parent;
                }
                true
            })
            .collect();

        let mut affected_parents: HashSet<usize> = HashSet::new();
        for idx in top_level {
            let removed_bytes = self.nodes[idx].size_bytes;
            let removed_items = self.nodes[idx].item_count;
            let maybe_parent = self.nodes[idx].parent;

            if let Some(parent_idx) = maybe_parent {
                self.nodes[parent_idx].children.retain(|&c| c != idx);
                affected_parents.insert(parent_idx);
            }

            let mut cur = maybe_parent;
            while let Some(ancestor_idx) = cur {
                self.nodes[ancestor_idx].size_bytes =
                    self.nodes[ancestor_idx].size_bytes.saturating_sub(removed_bytes);
                self.nodes[ancestor_idx].item_count =
                    self.nodes[ancestor_idx].item_count.saturating_sub(removed_items);
                cur = self.nodes[ancestor_idx].parent;
            }

            self.nodes[idx].parent = None;
            let mut stack = vec![idx];
            while let Some(rem_idx) = stack.pop() {
                let node_id = self.nodes[rem_idx].node_id.clone();
                let norm_key = self.nodes[rem_idx].normalized_key.clone();
                self.id_to_index.remove(&node_id);
                if !norm_key.is_empty() && self.path_to_index.get(&norm_key) == Some(&rem_idx) {
                    self.path_to_index.remove(&norm_key);
                }
                let children = std::mem::take(&mut self.nodes[rem_idx].children);
                stack.extend(children);
            }
        }

        // Refresh `contains_locked_descendant` upward from affected parents.
        for start in affected_parents {
            let mut cur = Some(start);
            while let Some(ancestor_idx) = cur {
                let any_locked = self.nodes[ancestor_idx]
                    .children
                    .iter()
                    .any(|&c| self.nodes[c].is_self_locked || self.nodes[c].contains_locked_descendant);
                self.nodes[ancestor_idx].contains_locked_descendant = any_locked;
                cur = self.nodes[ancestor_idx].parent;
            }
        }
    }

    fn insert_walk_entry(&mut self, section_idx: usize, section_root: &Path, entry: WalkEntry) {
        if !is_path_under_root(&entry.path, section_root) {
            return;
        }
        let entry_key = normalize_path_key(&entry.path);
        let section_key = normalize_path_key(section_root);
        if entry_key == section_key {
            let node = &mut self.nodes[section_idx];
            node.modified_unix_sec = entry.modified_unix_sec.max(0) as u64;
            node.is_cloud_synced |= entry.is_cloud_synced;
            return;
        }

        let Some(parent_path) = entry.path.parent() else {
            return;
        };
        let parent_idx = self.ensure_dir_chain(section_idx, section_root, parent_path);
        let modified_u64 = entry.modified_unix_sec.max(0) as u64;

        if entry.is_dir {
            let dir_idx = self.get_or_insert_child_dir(
                parent_idx,
                &entry.path,
                None,
                modified_u64,
                entry.is_cloud_synced,
            );
            if entry.is_dev_artifact {
                let node = &mut self.nodes[dir_idx];
                node.is_dev_artifact = true;
                node.size_bytes = entry.physical_size;
                node.item_count = entry.dev_artifact_item_count;
            }
        } else {
            if self.path_to_index.contains_key(&entry_key) {
                return;
            }
            let node_id = Uuid::new_v4().to_string();
            let name = display_name_for_path(&entry.path);
            let idx = self.nodes.len();
            self.nodes.push(FolderNode {
                node_id: node_id.clone(),
                parent: Some(parent_idx),
                children: Vec::new(),
                path: entry.path,
                normalized_key: entry_key.clone(),
                name,
                is_dir: false,
                size_bytes: entry.physical_size,
                item_count: 1,
                modified_unix_sec: modified_u64,
                is_cloud_synced: entry.is_cloud_synced,
                is_dev_artifact: false,
                is_synthetic_summary: false,
                is_virtual_root: false,
                is_self_locked: false,
                self_locked_rule: None,
                contains_locked_descendant: false,
            });
            self.nodes[parent_idx].children.push(idx);
            self.id_to_index.insert(node_id, idx);
            self.path_to_index.insert(entry_key, idx);
        }
    }

    fn insert_shallow_summary(
        &mut self,
        section_idx: usize,
        section_root: &Path,
        summary: ShallowDirSummary,
    ) {
        if normalize_path_key(&summary.path) == normalize_path_key(section_root) {
            let node = &mut self.nodes[section_idx];
            node.size_bytes = summary.size_bytes;
            node.item_count = summary.item_count;
            node.modified_unix_sec = summary.modified_unix_sec;
            node.is_cloud_synced |= summary.is_cloud_synced;
            if summary.is_self_locked {
                node.is_self_locked = true;
                node.self_locked_rule = summary.self_locked_rule;
            }
            return;
        }
        let Some(parent_path) = summary.path.parent() else {
            return;
        };
        let parent_idx = self.ensure_dir_chain(section_idx, section_root, parent_path);
        self.insert_direct_summary(parent_idx, summary);
    }

    fn insert_direct_summary(&mut self, parent_idx: usize, summary: ShallowDirSummary) {
        let idx = self.get_or_insert_child_dir(
            parent_idx,
            &summary.path,
            summary.display_name,
            summary.modified_unix_sec,
            summary.is_cloud_synced,
        );
        let node = &mut self.nodes[idx];
        node.size_bytes = summary.size_bytes;
        node.item_count = summary.item_count;
        if summary.is_self_locked {
            node.is_self_locked = true;
            node.self_locked_rule = summary.self_locked_rule;
        }
    }

    fn ensure_dir_chain(&mut self, section_idx: usize, section_root: &Path, dir_path: &Path) -> usize {
        if !is_path_under_root(dir_path, section_root) {
            return section_idx;
        }
        let dir_key = normalize_path_key(dir_path);
        if let Some(&existing) = self.path_to_index.get(&dir_key) {
            return existing;
        }

        let Some(rel_segments) = relative_segments_under(dir_path, section_root) else {
            return section_idx;
        };

        // Preserve original directory casing by reconstructing path segments from `dir_path`.
        let mut chain: Vec<PathBuf> = Vec::new();
        let mut cursor = dir_path;
        for _ in 0..rel_segments.len() {
            chain.push(cursor.to_path_buf());
            if let Some(p) = cursor.parent() {
                cursor = p;
            } else {
                break;
            }
        }
        chain.reverse();

        let mut current_idx = section_idx;
        for segment_path in chain {
            current_idx = self.get_or_insert_child_dir(current_idx, &segment_path, None, 0, false);
        }
        current_idx
    }

    fn get_or_insert_child_dir(
        &mut self,
        parent_idx: usize,
        path: &Path,
        name_override: Option<String>,
        modified_unix_sec: u64,
        is_cloud_synced: bool,
    ) -> usize {
        let key = normalize_path_key(path);
        if let Some(&existing) = self.path_to_index.get(&key) {
            let node = &mut self.nodes[existing];
            if modified_unix_sec > 0 {
                node.modified_unix_sec = modified_unix_sec;
            }
            node.is_cloud_synced |= is_cloud_synced;
            if let Some(label) = name_override {
                node.name = label;
            }
            return existing;
        }

        let node_id = Uuid::new_v4().to_string();
        let name = name_override.unwrap_or_else(|| display_name_for_path(path));
        let idx = self.nodes.len();
        self.nodes.push(FolderNode {
            node_id: node_id.clone(),
            parent: Some(parent_idx),
            children: Vec::new(),
            path: path.to_path_buf(),
            normalized_key: key.clone(),
            name,
            is_dir: true,
            size_bytes: 0,
            item_count: 0,
            modified_unix_sec,
            is_cloud_synced,
            is_dev_artifact: false,
            is_synthetic_summary: false,
            is_virtual_root: false,
            is_self_locked: false,
            self_locked_rule: None,
            contains_locked_descendant: false,
        });
        self.nodes[parent_idx].children.push(idx);
        self.id_to_index.insert(node_id, idx);
        self.path_to_index.insert(key, idx);
        idx
    }

    fn append_synthetic_windows_tile(&mut self, target_root: &Path, remaining_bytes: u64) {
        let node_id = Uuid::new_v4().to_string();
        let synthetic_path = target_root.join("[Area Sistem Windows & Terproteksi]");
        let idx = self.nodes.len();
        self.nodes.push(FolderNode {
            node_id: node_id.clone(),
            parent: Some(self.root_index),
            children: Vec::new(),
            path: synthetic_path,
            normalized_key: String::new(),
            name: SYNTHETIC_WINDOWS_TILE_NAME.to_string(),
            is_dir: true,
            size_bytes: remaining_bytes,
            item_count: 0,
            modified_unix_sec: 0,
            is_cloud_synced: false,
            is_dev_artifact: false,
            is_synthetic_summary: true,
            is_virtual_root: false,
            is_self_locked: true,
            self_locked_rule: Some("SR-SYS-WIN".to_string()),
            contains_locked_descendant: true,
        });
        self.nodes[self.root_index].children.push(idx);
        self.nodes[self.root_index].size_bytes = self.nodes[self.root_index]
            .size_bytes
            .saturating_add(remaining_bytes);
        self.nodes[self.root_index].contains_locked_descendant = true;
        self.id_to_index.insert(node_id, idx);
    }

    fn finalize_locked_and_aggregates(
        &mut self,
        env: &ClassificationEnv,
        app_index: &AppIndex,
        active_procs: &[PathBuf],
    ) {
        let order = self.iterative_preorder();
        let mut has_binary_subtree = vec![false; self.nodes.len()];

        // First pass (bottom-up): sizes, counts, and binary-extension presence.
        for &idx in order.iter().rev() {
            let is_dir = self.nodes[idx].is_dir;
            let has_children = !self.nodes[idx].children.is_empty();
            if !is_dir {
                has_binary_subtree[idx] = is_binary_file_path(&self.nodes[idx].path);
                continue;
            }
            if has_children {
                let mut total_bytes = 0u64;
                let mut total_items = 0u64;
                let mut any_binary = false;
                for &c in &self.nodes[idx].children {
                    total_bytes = total_bytes.saturating_add(self.nodes[c].size_bytes);
                    total_items = total_items.saturating_add(self.nodes[c].item_count);
                    any_binary |= has_binary_subtree[c];
                }
                self.nodes[idx].size_bytes = total_bytes;
                self.nodes[idx].item_count = total_items;
                has_binary_subtree[idx] = any_binary;
            }
        }

        // Second pass: determine `is_self_locked` per node.
        for (node, has_bin_in_subtree) in
            self.nodes.iter_mut().zip(has_binary_subtree.iter().copied())
        {
            if node.is_virtual_root {
                continue;
            }
            if node.is_synthetic_summary {
                node.is_self_locked = true;
                node.self_locked_rule = Some("SR-SYS-WIN".to_string());
                continue;
            }
            if node.is_self_locked {
                continue;
            }

            let path = &node.path;
            if let Some(sys_rule) = match_system_lock(path, env) {
                node.is_self_locked = true;
                node.self_locked_rule = Some(sys_rule.to_string());
                continue;
            }

            if let Some(app_match) = app_index.find_owner_for_path(path) {
                let is_msix_cache = app_match.source == AppSource::MsixPackage
                    && is_msix_allowlisted_cache(path, env);
                if !is_msix_cache {
                    let rule = match app_match.source {
                        AppSource::Win32Registry => "SR-APP-WIN32",
                        AppSource::MsixPackage => "SR-APP-MSIX",
                    };
                    node.is_self_locked = true;
                    node.self_locked_rule = Some(rule.to_string());
                    continue;
                }
            }

            if node.is_dir
                && (is_inside_program_files(path, env) || is_inside_per_user_programs(path, env))
            {
                let has_running = active_procs
                    .iter()
                    .any(|proc_path| is_path_under_root(proc_path, path));
                let has_binary = if !node.children.is_empty() {
                    has_bin_in_subtree
                } else if !node.is_dev_artifact {
                    dir_contains_binary_extensions(path, &["exe", "sys", "com"], 5)
                } else {
                    false
                };
                if has_running || has_binary {
                    node.is_self_locked = true;
                    node.self_locked_rule = Some("SR-APP-EXE-PF".to_string());
                }
            }
        }

        // Third pass (bottom-up): propagate `contains_locked_descendant` to ancestors.
        for &idx in order.iter().rev() {
            if self.nodes[idx].children.is_empty() {
                continue;
            }
            let any_locked = self.nodes[idx]
                .children
                .iter()
                .any(|&c| self.nodes[c].is_self_locked || self.nodes[c].contains_locked_descendant);
            self.nodes[idx].contains_locked_descendant = any_locked;
        }
    }

    fn iterative_preorder(&self) -> Vec<usize> {
        let mut order = Vec::with_capacity(self.nodes.len());
        let mut stack = vec![self.root_index];
        while let Some(idx) = stack.pop() {
            order.push(idx);
            for &child in &self.nodes[idx].children {
                stack.push(child);
            }
        }
        order
    }

    fn build_breadcrumbs(&self, target_idx: usize) -> Vec<FolderBreadcrumb> {
        let mut chain = Vec::new();
        let mut cur = Some(target_idx);
        while let Some(idx) = cur {
            let node = &self.nodes[idx];
            chain.push(FolderBreadcrumb {
                node_id: node.node_id.clone(),
                label: node.name.clone(),
                path: if node.is_virtual_root {
                    String::new()
                } else {
                    node.path.to_string_lossy().into_owned()
                },
            });
            cur = node.parent;
        }
        chain.reverse();
        chain
    }

    fn build_scan_item_for_node(
        &self,
        node: &FolderNode,
        env: &ClassificationEnv,
        app_index: &AppIndex,
        active_procs: &[PathBuf],
    ) -> ScanItem {
        let parent_dir = node
            .path
            .parent()
            .map(|p| p.to_string_lossy().into_owned())
            .unwrap_or_default();

        if node.is_synthetic_summary {
            return ScanItem {
                id: node.node_id.clone(),
                path: node.path.to_string_lossy().into_owned(),
                display_name: node.name.clone(),
                parent_dir,
                is_directory: true,
                size_bytes: node.size_bytes,
                modified_unix_sec: node.modified_unix_sec,
                category: FindingCategory::FolderMap,
                safety_level: SafetyLevel::Locked,
                explanation: SafetyExplanation {
                    headline: "Area sistem Windows & terproteksi.".to_string(),
                    detail: "Ruang ini dipakai oleh komponen inti Windows, folder sistem terproteksi, atau area yang dilewati pada pemindaian demi keamanan. Tidak dapat dihapus melalui LegaEuy.".to_string(),
                    owning_app_name: Some("Windows".to_string()),
                    owning_publisher: Some("Microsoft".to_string()),
                    rule_code: "SR-SYS-WIN".to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: false,
                },
                default_checked: false,
                associated_process: None,
            };
        }

        let mut input = if node.is_dir {
            ClassifyInput::dir(&node.path)
        } else {
            ClassifyInput::file(&node.path)
        };
        input.is_cloud_synced = node.is_cloud_synced;
        input.active_process_paths = active_procs;

        let mut classified = classify_item(&input, env, app_index);

        if node.is_self_locked && classified.safety_level != SafetyLevel::Locked {
            let rule_code = node
                .self_locked_rule
                .as_deref()
                .unwrap_or("SR-APP-EXE-PF");
            classified.safety_level = SafetyLevel::Locked;
            classified.default_checked = false;
            classified.explanation = match rule_code {
                "SR-SYS-MSFT" | "SR-SYS-WIN" | "SR-SYS-BOOT" | "SR-SYS-VOL" | "SR-SYS-MEM" => {
                    SafetyExplanation {
                        headline: "Komponen layanan dan profil inti Microsoft Windows.".to_string(),
                        detail: "Folder ini dipakai layanan bawaan Windows atau paket sistem Microsoft sehingga dikunci mutlak.".to_string(),
                        owning_app_name: Some("Windows".to_string()),
                        owning_publisher: Some("Microsoft".to_string()),
                        rule_code: rule_code.to_string(),
                        is_cloud_synced: false,
                        requires_admin_to_clean: false,
                        can_open_uninstaller: false,
                    }
                }
                "SR-APP-MSIX" => SafetyExplanation {
                    headline: "Folder paket aplikasi Microsoft Store (MSIX).".to_string(),
                    detail: "Folder ini memuat data aplikasi Microsoft Store yang terpasang. Gunakan Pengaturan Aplikasi Windows untuk menghapus aplikasi terkait dengan aman.".to_string(),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: "SR-APP-MSIX".to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: true,
                },
                _ => SafetyExplanation {
                    headline: "Folder program aktif terkunci.".to_string(),
                    detail: "Folder ini berisi berkas program (.exe, .sys, atau .com) atau proses aplikasi yang sedang berjalan. Penghapusan manual dikunci demi mencegah aplikasi rusak.".to_string(),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: rule_code.to_string(),
                    is_cloud_synced: false,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: true,
                },
            };
        } else if node.contains_locked_descendant && classified.safety_level != SafetyLevel::Locked {
            classified.safety_level = SafetyLevel::Locked;
            classified.default_checked = false;
            classified.explanation = SafetyExplanation {
                headline: "Folder ini memuat file sistem atau aplikasi aktif di dalamnya."
                    .to_string(),
                detail: "Penghapusan utuh dikunci agar aplikasi atau komponen Windows di dalamnya tidak rusak. Buka folder ini untuk meninjau sub-item yang aman dibersihkan secara terpisah.".to_string(),
                owning_app_name: None,
                owning_publisher: None,
                rule_code: RULE_TREE_CONTAINS_LOCKED.to_string(),
                is_cloud_synced: node.is_cloud_synced,
                requires_admin_to_clean: false,
                can_open_uninstaller: false,
            };
        } else if node.is_dev_artifact
            && classified.safety_level != SafetyLevel::Locked
            && !classified.explanation.rule_code.starts_with("SR-JNK-DEV-")
        {
            classified.safety_level = SafetyLevel::CheckFirst;
            if node.name.eq_ignore_ascii_case(".git") {
                classified.explanation = SafetyExplanation {
                    headline: "Folder riwayat Git (.git) dalam proyek.".to_string(),
                    detail: "Menyimpan seluruh riwayat commit dan cabang repositori Git ini. Pastikan kamu tidak lagi membutuhkan riwayat versi proyek sebelum menghapusnya.".to_string(),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: RULE_DEV_GIT.to_string(),
                    is_cloud_synced: node.is_cloud_synced,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: false,
                };
            } else {
                classified.explanation = SafetyExplanation {
                    headline: format!(
                        "Folder artefak pengembangan ({}) berisi {} berkas.",
                        node.name, node.item_count
                    ),
                    detail: "Ukuran total folder dihitung akurat tanpa memecah ribuan berkas kecilnya ke daftar duplikat. Umumnya dapat dibangun atau diunduh ulang, tetapi pastikan proyek terkait tidak sedang aktif sebelum menghapus.".to_string(),
                    owning_app_name: None,
                    owning_publisher: None,
                    rule_code: RULE_DEV_ARTIFACT.to_string(),
                    is_cloud_synced: node.is_cloud_synced,
                    requires_admin_to_clean: false,
                    can_open_uninstaller: false,
                };
            }
            classified.default_checked = false;
        }

        ScanItem {
            id: node.node_id.clone(),
            path: node.path.to_string_lossy().into_owned(),
            display_name: node.name.clone(),
            parent_dir,
            is_directory: node.is_dir,
            size_bytes: node.size_bytes,
            modified_unix_sec: node.modified_unix_sec,
            category: FindingCategory::FolderMap,
            safety_level: classified.safety_level,
            explanation: classified.explanation,
            default_checked: false,
            associated_process: classified.associated_process,
        }
    }
}

fn display_name_for_path(path: &Path) -> String {
    path.file_name()
        .and_then(|n| n.to_str())
        .filter(|s| !s.is_empty())
        .map(str::to_string)
        .unwrap_or_else(|| path.to_string_lossy().into_owned())
}

fn is_binary_file_path(path: &Path) -> bool {
    path.extension()
        .and_then(|e| e.to_str())
        .is_some_and(|ext| {
            ext.eq_ignore_ascii_case("exe")
                || ext.eq_ignore_ascii_case("sys")
                || ext.eq_ignore_ascii_case("com")
        })
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::fs;
    use std::sync::atomic::AtomicBool;

    use tempfile::TempDir;

    use crate::classifier::app_registry::{AppIndex, AppSource, InstalledApp};
    use crate::classifier::rules::ClassificationEnv;
    use crate::models::SafetyLevel;
    use crate::scanner::walker::{walk_safe_parallel, WalkOptions};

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
            cloud_roots: Vec::new(),
        };
        fs::create_dir_all(&env.windows_dir).expect("win");
        fs::create_dir_all(&env.program_files).expect("pf");
        fs::create_dir_all(&env.local_app_data).expect("lad");
        fs::create_dir_all(&env.roaming_app_data).expect("rad");
        fs::create_dir_all(&env.temp_dir).expect("temp");
        fs::create_dir_all(&env.downloads_dir).expect("dl");
        env
    }

    fn walk_all(root: &Path) -> Vec<crate::scanner::walker::WalkEntry> {
        let cancel = AtomicBool::new(false);
        let options = WalkOptions {
            cloud_roots: Vec::new(),
            emit_dirs: true,
            ..WalkOptions::default()
        };
        let collected = std::sync::Mutex::new(Vec::new());
        walk_safe_parallel(root, &options, 2, &cancel, |batch| {
            collected.lock().expect("lock").extend(batch);
        });
        collected.into_inner().expect("entries")
    }

    #[test]
    fn propagates_locked_descendant_to_ancestors() {
        let temp = TempDir::new().expect("temp");
        let env = mock_env(temp.path());
        let root = temp.path().join("scan_root");
        let dir_a = root.join("a");
        let dir_b = dir_a.join("b");
        fs::create_dir_all(&dir_b).expect("create a/b");
        fs::write(dir_b.join("app.bin"), vec![1u8; 300]).expect("write app.bin");

        let apps = AppIndex::from_entries(vec![InstalledApp {
            display_name: "LockedWin32App".to_string(),
            publisher: Some("Acme".to_string()),
            source: AppSource::Win32Registry,
            package_family_name: None,
            owned_dirs: vec![dir_b.clone()],
        }]);

        let entries = walk_all(&root);
        let tree = FolderTreeStore::build_for_target(
            &root,
            entries,
            Vec::new(),
            None,
            &env,
            &apps,
            &[],
        );

        let root_children = tree
            .get_children("root", 0, 50, &env, &apps, &[])
            .expect("root children");
        let node_a = root_children
            .children
            .iter()
            .find(|c| c.item.display_name == "a")
            .expect("dir a");
        assert!(node_a.contains_locked_descendant);
        assert_eq!(node_a.item.safety_level, SafetyLevel::Locked);
        assert_eq!(node_a.item.explanation.rule_code, "SR-TREE-CONTAINS-LOCKED");

        let a_children = tree
            .get_children(&node_a.node_id, 0, 50, &env, &apps, &[])
            .expect("a children");
        let node_b = a_children
            .children
            .iter()
            .find(|c| c.item.display_name == "b")
            .expect("dir b");
        assert_eq!(node_b.item.safety_level, SafetyLevel::Locked);
        assert_eq!(node_b.item.explanation.rule_code, "SR-APP-WIN32");
    }

    #[test]
    fn synthetic_windows_tile_uses_saturating_sub_and_hides_when_zero() {
        let temp = TempDir::new().expect("temp");
        let env = mock_env(temp.path());
        let apps = AppIndex::default();
        let root = temp.path().join("drive_root");
        fs::create_dir_all(&root).expect("root");
        fs::write(root.join("data.bin"), vec![1u8; 400]).expect("data");

        let entries = walk_all(&root);

        let tree_with_gap = FolderTreeStore::build_for_target(
            &root,
            entries.clone(),
            Vec::new(),
            Some(1000),
            &env,
            &apps,
            &[],
        );
        let children = tree_with_gap
            .get_children("root", 0, 50, &env, &apps, &[])
            .expect("children");
        let synth = children
            .children
            .iter()
            .find(|c| c.is_synthetic_summary)
            .expect("synthetic tile should exist");
        assert_eq!(synth.item.display_name, "Area Sistem Windows & Terproteksi");
        assert_eq!(synth.item.size_bytes, 600);
        assert_eq!(synth.item.safety_level, SafetyLevel::Locked);
        assert_eq!(tree_with_gap.root_summary().total_bytes, 1000);

        // When scanned >= drive_used_bytes, no synthetic tile should be emitted.
        for used in [400u64, 250u64] {
            let tree_full = FolderTreeStore::build_for_target(
                &root,
                entries.clone(),
                Vec::new(),
                Some(used),
                &env,
                &apps,
                &[],
            );
            let full_children = tree_full
                .get_children("root", 0, 50, &env, &apps, &[])
                .expect("full children");
            assert!(
                !full_children.children.iter().any(|c| c.is_synthetic_summary),
                "synthetic tile must be hidden when scanned >= used ({used})"
            );
            assert_eq!(tree_full.root_summary().total_bytes, 400);
        }
    }

    #[test]
    fn prune_deleted_paths_deducts_ancestor_sizes_and_counts() {
        let temp = TempDir::new().expect("temp");
        let env = mock_env(temp.path());
        let apps = AppIndex::default();
        let root = temp.path().join("prune_root");
        let dir_a = root.join("a");
        let child = dir_a.join("child");
        fs::create_dir_all(&child).expect("child");
        fs::write(child.join("payload.bin"), vec![1u8; 500]).expect("payload");
        fs::write(dir_a.join("keep.bin"), vec![2u8; 200]).expect("keep");

        let entries = walk_all(&root);
        let mut tree = FolderTreeStore::build_for_target(
            &root,
            entries,
            Vec::new(),
            None,
            &env,
            &apps,
            &[],
        );

        assert_eq!(tree.root_summary().total_bytes, 700);
        assert_eq!(tree.root_summary().total_items, 2);

        tree.prune_deleted_paths(std::slice::from_ref(&child));

        assert_eq!(tree.root_summary().total_bytes, 200);
        assert_eq!(tree.root_summary().total_items, 1);

        let root_children = tree
            .get_children("root", 0, 50, &env, &apps, &[])
            .expect("root children");
        let node_a = root_children
            .children
            .iter()
            .find(|c| c.item.display_name == "a")
            .expect("dir a");
        assert_eq!(node_a.item.size_bytes, 200);
        assert_eq!(node_a.item_count, 1);

        let a_children = tree
            .get_children(&node_a.node_id, 0, 50, &env, &apps, &[])
            .expect("a children");
        assert!(!a_children
            .children
            .iter()
            .any(|c| c.item.display_name == "child"));
    }

    #[test]
    fn quick_tree_propagates_per_user_program_lock_and_keeps_share_percent_finite() {
        let temp = TempDir::new().expect("temp");
        let env = mock_env(temp.path());
        let apps = AppIndex::default();

        let my_app = env.local_app_data.join("Programs").join("PortableTool");
        fs::create_dir_all(&my_app).expect("portable tool");
        fs::write(my_app.join("tool.exe"), vec![1u8; 256]).expect("tool exe");

        let empty_dir = env.downloads_dir.join("EmptyFolder");
        fs::create_dir_all(&empty_dir).expect("empty dir");

        let tree = FolderTreeStore::build_for_quick(
            vec![
                FolderTreeSection {
                    label: "AppData\\Local".to_string(),
                    root_path: env.local_app_data.clone(),
                    entries: walk_all(&env.local_app_data),
                },
                FolderTreeSection {
                    label: "Downloads".to_string(),
                    root_path: env.downloads_dir.clone(),
                    entries: walk_all(&env.downloads_dir),
                },
            ],
            Vec::new(),
            &env,
            &apps,
            &[],
        );

        let root_children = tree
            .get_children("root", 0, 50, &env, &apps, &[])
            .expect("root");
        let local_node = root_children
            .children
            .iter()
            .find(|c| c.item.display_name == "AppData\\Local")
            .expect("AppData\\Local");
        assert!(local_node.contains_locked_descendant);
        assert_eq!(local_node.item.safety_level, SafetyLevel::Locked);
        assert_eq!(local_node.item.explanation.rule_code, "SR-TREE-CONTAINS-LOCKED");

        let downloads_node = root_children
            .children
            .iter()
            .find(|c| c.item.display_name == "Downloads")
            .expect("Downloads");
        assert!(!downloads_node.share_percent.is_nan());
        let dl_children = tree
            .get_children(&downloads_node.node_id, 0, 50, &env, &apps, &[])
            .expect("dl children");
        let empty = dl_children
            .children
            .iter()
            .find(|c| c.item.display_name == "EmptyFolder")
            .expect("empty folder");
        assert_eq!(empty.share_percent, 0.0);
    }

    #[test]
    fn resolve_item_by_id_returns_matching_lock_metadata() {
        let temp = TempDir::new().expect("temp");
        let env = mock_env(temp.path());
        let apps = AppIndex::default();
        let root = temp.path().join("resolve_root");
        fs::create_dir_all(&root).expect("root");
        fs::write(root.join("big.bin"), vec![1u8; 512]).expect("big");

        let tree = FolderTreeStore::build_for_target(
            &root,
            walk_all(&root),
            Vec::new(),
            Some(1024),
            &env,
            &apps,
            &[],
        );
        let children = tree
            .get_children("root", 0, 50, &env, &apps, &[])
            .expect("children");
        let synth = children
            .children
            .iter()
            .find(|c| c.is_synthetic_summary)
            .expect("synth");
        let resolved = tree
            .resolve_item_by_id(&synth.node_id, &env, &apps, &[])
            .expect("resolved synthetic item");
        assert!(resolved.is_synthetic_summary);
        assert_eq!(resolved.item.safety_level, SafetyLevel::Locked);
        assert!(tree.resolve_item_by_id("root", &env, &apps, &[]).is_none());
    }

    #[test]
    fn dev_artifact_inside_temp_resolves_as_check_first() {
        let temp = TempDir::new().expect("temp");
        let env = mock_env(temp.path());
        let apps = AppIndex::default();

        let git_dir = env.temp_dir.join("repo").join(".git");
        let nm_dir = env.temp_dir.join("repo").join("node_modules");
        fs::create_dir_all(&git_dir).expect("git dir");
        fs::create_dir_all(&nm_dir).expect("node_modules dir");
        fs::write(git_dir.join("HEAD"), b"ref: refs/heads/main").expect("HEAD");
        fs::write(nm_dir.join("index.js"), b"module.exports = {}").expect("index.js");

        let cancel = AtomicBool::new(false);
        let options = WalkOptions {
            cloud_roots: Vec::new(),
            dev_artifact_dir_names: vec![".git".to_string(), "node_modules".to_string()],
            emit_dirs: true,
            ..WalkOptions::default()
        };
        let collected = std::sync::Mutex::new(Vec::new());
        walk_safe_parallel(&env.local_app_data, &options, 2, &cancel, |batch| {
            collected.lock().expect("lock").extend(batch);
        });
        let entries = collected.into_inner().expect("entries");

        let tree = FolderTreeStore::build_for_quick(
            vec![FolderTreeSection {
                label: "AppData\\Local".to_string(),
                root_path: env.local_app_data.clone(),
                entries,
            }],
            Vec::new(),
            &env,
            &apps,
            &[],
        );

        let root_children = tree
            .get_children("root", 0, 50, &env, &apps, &[])
            .expect("root children");
        let local = root_children
            .children
            .iter()
            .find(|c| c.item.display_name == "AppData\\Local")
            .expect("AppData\\Local");
        let local_children = tree
            .get_children(&local.node_id, 0, 50, &env, &apps, &[])
            .expect("local children");
        let temp_node = local_children
            .children
            .iter()
            .find(|c| c.item.display_name == "Temp")
            .expect("Temp");
        let temp_children = tree
            .get_children(&temp_node.node_id, 0, 50, &env, &apps, &[])
            .expect("temp children");
        let repo_node = temp_children
            .children
            .iter()
            .find(|c| c.item.display_name == "repo")
            .expect("repo");
        let repo_children = tree
            .get_children(&repo_node.node_id, 0, 50, &env, &apps, &[])
            .expect("repo children");

        for (dir_name, expected_rule) in [(".git", RULE_DEV_GIT), ("node_modules", RULE_DEV_ARTIFACT)]
        {
            let entry = repo_children
                .children
                .iter()
                .find(|c| c.item.display_name == dir_name)
                .unwrap_or_else(|| panic!("missing {dir_name}"));
            assert!(entry.is_dev_artifact);
            assert_eq!(entry.item.explanation.rule_code, expected_rule);
            assert_eq!(
                entry.item.safety_level,
                SafetyLevel::CheckFirst,
                "{dir_name} inside Temp must resolve as CheckFirst, not SafeToDelete"
            );
            assert!(!entry.item.default_checked);

            let resolved = tree
                .resolve_item_by_id(&entry.node_id, &env, &apps, &[])
                .expect("resolve dev artifact");
            assert_eq!(resolved.item.explanation.rule_code, expected_rule);
            assert_eq!(resolved.item.safety_level, SafetyLevel::CheckFirst);
            assert!(!resolved.item.default_checked);
        }
    }
}
