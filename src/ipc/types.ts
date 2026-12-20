export type ScanMode = "quick" | "deepDrive" | "customFolder";

export type SafetyLevel = "safeToDelete" | "checkFirst" | "locked";

export type FindingCategory = "junk" | "duplicate" | "largeAndApps" | "folderMap";

export type DeleteMode = "recycleBin" | "permanent";

export type ThemeMode = "darkLiquidGlass" | "cleanAiryLight";

export type LanguageMode = "en" | "id";

export type SkipReasonCode =
  | "browserRunning"
  | "fileInUse"
  | "uacCancelled"
  | "permissionDenied"
  | "notFound"
  | "excludedByUser";

export interface DriveInfo {
  mountPoint: string;
  label: string;
  totalBytes: number;
  availableBytes: number;
  usedBytes: number;
  fileSystem: string;
  isRemovable: boolean;
}

export interface SafetyExplanation {
  headline: string;
  detail: string;
  owningAppName?: string;
  owningPublisher?: string;
  ruleCode: string;
  isCloudSynced: boolean;
  requiresAdminToClean: boolean;
  canOpenUninstaller: boolean;
}

export interface ScanItem {
  id: string;
  path: string;
  displayName: string;
  parentDir: string;
  isDirectory: boolean;
  sizeBytes: number;
  modifiedUnixSec: number;
  category: FindingCategory;
  safetyLevel: SafetyLevel;
  explanation: SafetyExplanation;
  defaultChecked: boolean;
  associatedProcess?: string;
}

export interface DuplicateGroup {
  groupId: string;
  contentHash: string;
  fileSizeBytes: number;
  reclaimableBytes: number;
  keptItemId: string;
  members: ScanItem[];
}

export interface FolderTreeRootSummary {
  rootNodeId: string;
  rootLabel: string;
  rootPath: string;
  totalBytes: number;
  totalItems: number;
  isVirtualQuickRoot: boolean;
}

export interface FolderNodeSummary {
  nodeId: string;
  name: string;
  path: string;
  sizeBytes: number;
  itemCount: number;
  isVirtualRoot: boolean;
}

export interface FolderBreadcrumb {
  nodeId: string;
  label: string;
  path: string;
}

export interface FolderMapEntry {
  item: ScanItem;
  nodeId: string;
  hasChildren: boolean;
  itemCount: number;
  sharePercent: number;
  containsLockedDescendant: boolean;
  isDevArtifact: boolean;
  isSyntheticSummary: boolean;
}

export interface GetFolderChildrenRequest {
  scanId: string;
  nodeId: string;
  offset?: number;
  limit?: number;
}

export interface FolderChildrenPayload {
  currentNode: FolderNodeSummary;
  breadcrumbs: FolderBreadcrumb[];
  children: FolderMapEntry[];
  totalChildrenCount: number;
}

export interface ScanResultPayload {
  scanId: string;
  mode: ScanMode;
  durationMs: number;
  junkItems: ScanItem[];
  duplicateGroups: DuplicateGroup[];
  largeAndAppItems: ScanItem[];
  totalSafeReclaimableBytes: number;
  folderMapRoot?: FolderTreeRootSummary | null;
}

export interface StartScanRequest {
  mode: ScanMode;
  targetPath?: string;
  minLargeFileBytes: number;
  minDuplicateBytes: number;
}

export interface StartScanResponse {
  scanId: string;
}

export interface DeleteRequest {
  scanId: string;
  mode: DeleteMode;
  selectedItemIds: string[];
  duplicateKeepOverrides?: Record<string, string>;
  allowDeleteAllDuplicateGroupIds?: string[];
}

export interface SkippedCleanupItem {
  path: string;
  displayName: string;
  sizeBytes: number;
  reasonCode: SkipReasonCode;
  userMessage: string;
}

export interface HistoryCategoryBreakdown {
  junkBytes: number;
  junkCount: number;
  duplicateBytes: number;
  duplicateCount: number;
  largeAndAppsBytes: number;
  largeAndAppsCount: number;
  folderMapBytes: number;
  folderMapCount: number;
}

export interface DeleteBatchResult {
  mode: DeleteMode;
  succeededCount: number;
  reclaimedBytes: number;
  skippedItems: SkippedCleanupItem[];
  timestampUnixSec: number;
  categoryBreakdown?: HistoryCategoryBreakdown;
}

export interface UserSettings {
  theme: ThemeMode;
  language: LanguageMode;
  minLargeFileBytes: number;
  minDuplicateBytes: number;
  excludedPaths: string[];
}

export interface CleanupHistoryEntry {
  id: string;
  timestampUnixSec: number;
  mode: DeleteMode;
  succeededCount: number;
  reclaimedBytes: number;
  skippedCount: number;
  categoryBreakdown?: HistoryCategoryBreakdown;
}

export interface ScanProgressEvent {
  scanId: string;
  phase: string;
  currentPath: string;
  scannedFilesCount: number;
  discoveredBytes: number;
  elapsedMs?: number;
  estimatedRemainingSec?: number;
  phaseProgressPercent?: number;
}

export interface ScanCancelledEvent {
  scanId: string;
}

export interface ScanErrorEvent {
  scanId: string;
  targetPath: string;
  message: string;
}

export interface CleanupProgressEvent {
  processedCount: number;
  totalCount: number;
  currentItemName: string;
}

export const DEFAULT_USER_SETTINGS: UserSettings = {
  theme: "darkLiquidGlass",
  language: "en",
  minLargeFileBytes: 104_857_600,
  minDuplicateBytes: 65_536,
  excludedPaths: [],
};
