use std::collections::HashMap;
use serde::{Deserialize, Serialize};

/// Default minimum size for Large Files filter (100 MB).
pub const DEFAULT_MIN_LARGE_FILE_BYTES: u64 = 104_857_600;

/// Default minimum size for Duplicate detection (64 KB).
pub const DEFAULT_MIN_DUPLICATE_BYTES: u64 = 65_536;

/// Maximum number of cleanup history entries kept on disk.
pub const MAX_HISTORY_ENTRIES: usize = 100;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ScanMode {
    Quick,
    DeepDrive,
    CustomFolder,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SafetyLevel {
    SafeToDelete,
    CheckFirst,
    Locked,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum FindingCategory {
    Junk,
    Duplicate,
    LargeAndApps,
    FolderMap,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum DeleteMode {
    RecycleBin,
    Permanent,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum ThemeMode {
    DarkLiquidGlass,
    CleanAiryLight,
}

#[derive(Debug, Clone, Copy, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum LanguageMode {
    #[default]
    En,
    Id,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum SkipReasonCode {
    BrowserRunning,
    FileInUse,
    UacCancelled,
    PermissionDenied,
    NotFound,
    ExcludedByUser,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DriveInfo {
    pub mount_point: String,
    pub label: String,
    pub total_bytes: u64,
    pub available_bytes: u64,
    pub used_bytes: u64,
    pub file_system: String,
    pub is_removable: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SafetyExplanation {
    pub headline: String,
    pub detail: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owning_app_name: Option<String>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub owning_publisher: Option<String>,
    pub rule_code: String,
    pub is_cloud_synced: bool,
    pub requires_admin_to_clean: bool,
    pub can_open_uninstaller: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanItem {
    pub id: String,
    pub path: String,
    pub display_name: String,
    pub parent_dir: String,
    pub is_directory: bool,
    pub size_bytes: u64,
    pub modified_unix_sec: u64,
    pub category: FindingCategory,
    pub safety_level: SafetyLevel,
    pub explanation: SafetyExplanation,
    pub default_checked: bool,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub associated_process: Option<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DuplicateGroup {
    pub group_id: String,
    pub content_hash: String,
    pub file_size_bytes: u64,
    pub reclaimable_bytes: u64,
    pub kept_item_id: String,
    pub members: Vec<ScanItem>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderTreeRootSummary {
    pub root_node_id: String,
    pub root_label: String,
    pub root_path: String,
    pub total_bytes: u64,
    pub total_items: u64,
    pub is_virtual_quick_root: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderNodeSummary {
    pub node_id: String,
    pub name: String,
    pub path: String,
    pub size_bytes: u64,
    pub item_count: u64,
    pub is_virtual_root: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderBreadcrumb {
    pub node_id: String,
    pub label: String,
    pub path: String,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderMapEntry {
    pub item: ScanItem,
    pub node_id: String,
    pub has_children: bool,
    pub item_count: u64,
    pub share_percent: f64,
    pub contains_locked_descendant: bool,
    pub is_dev_artifact: bool,
    pub is_synthetic_summary: bool,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GetFolderChildrenRequest {
    pub scan_id: String,
    pub node_id: String,
    #[serde(default)]
    pub offset: Option<usize>,
    #[serde(default)]
    pub limit: Option<usize>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct FolderChildrenPayload {
    pub current_node: FolderNodeSummary,
    pub breadcrumbs: Vec<FolderBreadcrumb>,
    pub children: Vec<FolderMapEntry>,
    pub total_children_count: usize,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResultPayload {
    pub scan_id: String,
    pub mode: ScanMode,
    pub duration_ms: u64,
    pub junk_items: Vec<ScanItem>,
    pub duplicate_groups: Vec<DuplicateGroup>,
    pub large_and_app_items: Vec<ScanItem>,
    pub total_safe_reclaimable_bytes: u64,
    #[serde(default)]
    pub folder_map_root: Option<FolderTreeRootSummary>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartScanRequest {
    pub mode: ScanMode,
    pub target_path: Option<String>,
    pub min_large_file_bytes: u64,
    pub min_duplicate_bytes: u64,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct StartScanResponse {
    pub scan_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteRequest {
    pub scan_id: String,
    pub mode: DeleteMode,
    pub selected_item_ids: Vec<String>,
    #[serde(default)]
    pub duplicate_keep_overrides: Option<HashMap<String, String>>,
    #[serde(default)]
    pub allow_delete_all_duplicate_group_ids: Vec<String>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SkippedCleanupItem {
    pub path: String,
    pub display_name: String,
    pub size_bytes: u64,
    pub reason_code: SkipReasonCode,
    pub user_message: String,
}

/// Compact per-category totals persisted inside `CleanupHistoryEntry` without storing file paths.
#[derive(Debug, Clone, Default, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HistoryCategoryBreakdown {
    pub junk_bytes: u64,
    pub junk_count: usize,
    pub duplicate_bytes: u64,
    pub duplicate_count: usize,
    pub large_and_apps_bytes: u64,
    pub large_and_apps_count: usize,
    pub folder_map_bytes: u64,
    pub folder_map_count: usize,
}

impl HistoryCategoryBreakdown {
    pub fn record(&mut self, category: FindingCategory, size_bytes: u64) {
        match category {
            FindingCategory::Junk => {
                self.junk_bytes = self.junk_bytes.saturating_add(size_bytes);
                self.junk_count = self.junk_count.saturating_add(1);
            }
            FindingCategory::Duplicate => {
                self.duplicate_bytes = self.duplicate_bytes.saturating_add(size_bytes);
                self.duplicate_count = self.duplicate_count.saturating_add(1);
            }
            FindingCategory::LargeAndApps => {
                self.large_and_apps_bytes = self.large_and_apps_bytes.saturating_add(size_bytes);
                self.large_and_apps_count = self.large_and_apps_count.saturating_add(1);
            }
            FindingCategory::FolderMap => {
                self.folder_map_bytes = self.folder_map_bytes.saturating_add(size_bytes);
                self.folder_map_count = self.folder_map_count.saturating_add(1);
            }
        }
    }

    pub fn is_empty(&self) -> bool {
        self.junk_count == 0
            && self.duplicate_count == 0
            && self.large_and_apps_count == 0
            && self.folder_map_count == 0
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DeleteBatchResult {
    pub mode: DeleteMode,
    pub succeeded_count: usize,
    pub reclaimed_bytes: u64,
    pub skipped_items: Vec<SkippedCleanupItem>,
    pub timestamp_unix_sec: u64,
    #[serde(default)]
    pub category_breakdown: HistoryCategoryBreakdown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UserSettings {
    pub theme: ThemeMode,
    #[serde(default)]
    pub language: LanguageMode,
    pub min_large_file_bytes: u64,
    pub min_duplicate_bytes: u64,
    #[serde(default)]
    pub excluded_paths: Vec<String>,
}

impl Default for UserSettings {
    fn default() -> Self {
        Self {
            theme: ThemeMode::DarkLiquidGlass,
            language: LanguageMode::En,
            min_large_file_bytes: DEFAULT_MIN_LARGE_FILE_BYTES,
            min_duplicate_bytes: DEFAULT_MIN_DUPLICATE_BYTES,
            excluded_paths: Vec::new(),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupHistoryEntry {
    pub id: String,
    pub timestamp_unix_sec: u64,
    pub mode: DeleteMode,
    pub succeeded_count: usize,
    pub reclaimed_bytes: u64,
    pub skipped_count: usize,
    #[serde(default)]
    pub category_breakdown: HistoryCategoryBreakdown,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanProgressEvent {
    pub scan_id: String,
    pub phase: String,
    pub current_path: String,
    pub scanned_files_count: u64,
    pub discovered_bytes: u64,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub elapsed_ms: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub estimated_remaining_sec: Option<u64>,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub phase_progress_percent: Option<u8>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanCancelledEvent {
    pub scan_id: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanErrorEvent {
    pub scan_id: String,
    pub target_path: String,
    pub message: String,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct CleanupProgressEvent {
    pub processed_count: usize,
    pub total_count: usize,
    pub current_item_name: String,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn user_settings_serializes_in_camel_case() {
        let settings = UserSettings::default();
        let json = serde_json::to_string(&settings).expect("serialize default settings");

        assert!(json.contains("\"theme\":\"darkLiquidGlass\""));
        assert!(json.contains("\"language\":\"en\""));
        assert!(json.contains("\"minLargeFileBytes\":104857600"));
        assert!(json.contains("\"minDuplicateBytes\":65536"));

        let decoded: UserSettings =
            serde_json::from_str(&json).expect("deserialize default settings");
        assert_eq!(decoded, settings);

        let indonesian = UserSettings {
            language: LanguageMode::Id,
            ..UserSettings::default()
        };
        let id_json = serde_json::to_string(&indonesian).expect("serialize id settings");
        assert!(id_json.contains("\"language\":\"id\""));
        let decoded_id: UserSettings =
            serde_json::from_str(&id_json).expect("deserialize id settings");
        assert_eq!(decoded_id.language, LanguageMode::Id);
    }

    #[test]
    fn scan_item_omits_none_optional_fields() {
        let item = ScanItem {
            id: "item-1".to_string(),
            path: "C:\\Users\\Test\\Downloads\\setup.exe".to_string(),
            display_name: "setup.exe".to_string(),
            parent_dir: "C:\\Users\\Test\\Downloads".to_string(),
            is_directory: false,
            size_bytes: 2048,
            modified_unix_sec: 1_700_000_000,
            category: FindingCategory::LargeAndApps,
            safety_level: SafetyLevel::CheckFirst,
            explanation: SafetyExplanation {
                headline: "Perlu dicek dulu.".to_string(),
                detail: "Belum ditemukan aplikasi terpasang yang cocok.".to_string(),
                owning_app_name: None,
                owning_publisher: None,
                rule_code: "SR-DL-INST-UNINSTALLED".to_string(),
                is_cloud_synced: false,
                requires_admin_to_clean: false,
                can_open_uninstaller: false,
            },
            default_checked: false,
            associated_process: None,
        };

        let json = serde_json::to_string(&item).expect("serialize scan item");
        assert!(json.contains("\"safetyLevel\":\"checkFirst\""));
        assert!(json.contains("\"category\":\"largeAndApps\""));
        assert!(!json.contains("owningAppName"));
        assert!(!json.contains("associatedProcess"));
    }

    #[test]
    fn legacy_settings_and_history_deserialize_with_defaults() {
        let legacy_settings = r#"{"theme":"darkLiquidGlass","minLargeFileBytes":104857600,"minDuplicateBytes":65536}"#;
        let settings: UserSettings =
            serde_json::from_str(legacy_settings).expect("deserialize legacy settings");
        assert!(settings.excluded_paths.is_empty());
        assert_eq!(settings.language, LanguageMode::En);

        let legacy_history = r#"{"id":"h-1","timestampUnixSec":1700000000,"mode":"recycleBin","succeededCount":3,"reclaimedBytes":4096,"skippedCount":1}"#;
        let entry: CleanupHistoryEntry =
            serde_json::from_str(legacy_history).expect("deserialize legacy history");
        assert_eq!(entry.category_breakdown, HistoryCategoryBreakdown::default());
        assert!(entry.category_breakdown.is_empty());

        let reason_json =
            serde_json::to_string(&SkipReasonCode::ExcludedByUser).expect("serialize reason");
        assert_eq!(reason_json, "\"excludedByUser\"");
    }
}
