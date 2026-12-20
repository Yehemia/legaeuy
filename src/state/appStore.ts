import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
} from "react";

import { legaeuyIpc } from "../ipc/client";
import {
  DEFAULT_USER_SETTINGS,
  type CleanupHistoryEntry,
  type CleanupProgressEvent,
  type DeleteBatchResult,
  type DeleteMode,
  type DriveInfo,
  type DuplicateGroup,
  type FindingCategory,
  type FolderChildrenPayload,
  type GetFolderChildrenRequest,
  type LanguageMode,
  type ScanErrorEvent,
  type ScanItem,
  type ScanMode,
  type ScanProgressEvent,
  type ScanResultPayload,
  type ThemeMode,
  type UserSettings,
} from "../ipc/types";

export type NavTab =
  | "overview"
  | "junk"
  | "duplicates"
  | "largeAndApps"
  | "folderMap"
  | "history"
  | "settings";

export type ScanStatus = "idle" | "scanning" | "results" | "error";

export type LegaEuyIpcApi = typeof legaeuyIpc;

export interface CategorySelectionTotal {
  count: number;
  bytes: number;
}

export interface ThreatenedDuplicateGroup {
  groupId: string;
  sampleName: string;
  memberCount: number;
}

export interface SelectionSummary {
  totalCount: number;
  totalBytes: number;
  byCategory: Record<FindingCategory, CategorySelectionTotal>;
  requiresAdmin: boolean;
  fullDeleteDuplicateGroupCount: number;
  threatenedDuplicateGroups: ThreatenedDuplicateGroup[];
  nestedCoveredItemIds: ReadonlySet<string>;
  selectedItems: ScanItem[];
}

export interface AppState {
  activeTab: NavTab;
  searchQuery: string;
  isInspectorOpen: boolean;
  isSidebarExpanded: boolean;
  isLoadingInitial: boolean;
  initialError: string | null;
  drives: DriveInfo[];
  settings: UserSettings;
  history: CleanupHistoryEntry[];
  scanStatus: ScanStatus;
  isCancellingScan: boolean;
  scanStartedAtMs: number | null;
  activeScanId: string | null;
  activeScanMode: ScanMode | null;
  activeScanTarget: string | null;
  scanProgress: ScanProgressEvent | null;
  scanError: ScanErrorEvent | null;
  scanResult: ScanResultPayload | null;
  folderMapItemsById: Record<string, ScanItem>;
  folderMapRevision: number;
  focusedItemId: string | null;
  selectedIds: string[];
  duplicateKeepOverrides: Record<string, string>;
  allowDeleteAllDuplicateGroupIds: string[];
  pendingCleanupMode: DeleteMode | null;
  isCleaning: boolean;
  cleanupProgress: CleanupProgressEvent | null;
  cleanupError: string | null;
  lastCleanupReport: DeleteBatchResult | null;
}

type AppAction =
  | { type: "SET_TAB"; tab: NavTab }
  | { type: "SET_SEARCH"; query: string }
  | { type: "SET_INSPECTOR_OPEN"; open: boolean }
  | { type: "TOGGLE_SIDEBAR_EXPANDED" }
  | {
      type: "INIT_LOADED";
      drives: DriveInfo[];
      settings: UserSettings;
      history: CleanupHistoryEntry[];
    }
  | { type: "INIT_FAILED"; message: string }
  | { type: "SET_DRIVES"; drives: DriveInfo[] }
  | { type: "SET_HISTORY"; history: CleanupHistoryEntry[] }
  | { type: "SET_SETTINGS"; settings: UserSettings }
  | { type: "EXCLUDE_PATH_FROM_ACTIVE_SCAN"; path: string }
  | {
      type: "SCAN_STARTED";
      scanId: string;
      mode: ScanMode;
      targetPath?: string;
      startedAtMs?: number;
    }
  | { type: "SCAN_PROGRESS"; payload: ScanProgressEvent }
  | { type: "SCAN_COMPLETED"; payload: ScanResultPayload }
  | { type: "SCAN_CANCEL_REQUESTED" }
  | { type: "SCAN_CANCELLED"; scanId: string }
  | { type: "SCAN_ERROR"; payload: ScanErrorEvent }
  | { type: "REGISTER_FOLDER_MAP_ITEMS"; items: ScanItem[] }
  | { type: "FOCUS_ITEM"; itemId: string | null }
  | { type: "TOGGLE_SELECT"; itemId: string }
  | { type: "SELECT_ITEMS_BY_IDS"; itemIds: string[] }
  | { type: "SELECT_ALL_SAFE_JUNK" }
  | { type: "CLEAR_CATEGORY_SELECTION"; category: FindingCategory }
  | { type: "SELECT_ALL_EXTRA_DUPLICATES" }
  | { type: "SET_DUPLICATE_KEPT"; groupId: string; keptItemId: string }
  | { type: "TOGGLE_ALLOW_DELETE_ALL_DUPLICATES"; groupId: string }
  | { type: "CONFIRM_ALLOW_DELETE_ALL_GROUPS"; groupIds: string[] }
  | { type: "SELECT_ALL_IN_DUPLICATE_GROUP"; groupId: string }
  | { type: "OPEN_CLEANUP_CONFIRM"; mode: DeleteMode | null }
  | { type: "CLEANUP_STARTED" }
  | { type: "CLEANUP_PROGRESS"; payload: CleanupProgressEvent }
  | {
      type: "CLEANUP_COMPLETED";
      result: DeleteBatchResult;
      attemptedIds: string[];
    }
  | { type: "CLEANUP_FAILED"; message: string }
  | { type: "DISMISS_CLEANUP_REPORT" };

export const INITIAL_APP_STATE: AppState = {
  activeTab: "overview",
  searchQuery: "",
  isInspectorOpen: false,
  isSidebarExpanded: false,
  isLoadingInitial: true,
  initialError: null,
  drives: [],
  settings: DEFAULT_USER_SETTINGS,
  history: [],
  scanStatus: "idle",
  isCancellingScan: false,
  scanStartedAtMs: null,
  activeScanId: null,
  activeScanMode: null,
  activeScanTarget: null,
  scanProgress: null,
  scanError: null,
  scanResult: null,
  folderMapItemsById: {},
  folderMapRevision: 0,
  focusedItemId: null,
  selectedIds: [],
  duplicateKeepOverrides: {},
  allowDeleteAllDuplicateGroupIds: [],
  pendingCleanupMode: null,
  isCleaning: false,
  cleanupProgress: null,
  cleanupError: null,
  lastCleanupReport: null,
};

export function normalizeWindowsPathKey(rawPath: string): string {
  let normalized = rawPath.replace(/\//g, "\\");
  if (/^\\\\\?\\UNC\\/i.test(normalized)) {
    normalized = `\\\\${normalized.slice(8)}`;
  } else if (normalized.startsWith("\\\\?\\")) {
    normalized = normalized.slice(4);
  }
  while (normalized.length > 3 && normalized.endsWith("\\")) {
    normalized = normalized.slice(0, -1);
  }
  if (
    normalized.length > 1 &&
    normalized.endsWith("\\") &&
    !/^[A-Za-z]:\\$/.test(normalized)
  ) {
    normalized = normalized.replace(/\\+$/, "");
  }
  return normalized.toLowerCase();
}

export function isPathStrictlyUnderWindowsDir(
  childPath: string,
  dirPath: string,
): boolean {
  const childKey = normalizeWindowsPathKey(childPath);
  const dirKey = normalizeWindowsPathKey(dirPath);
  if (!childKey || !dirKey || childKey === dirKey) {
    return false;
  }
  const prefix = dirKey.endsWith("\\") ? dirKey : `${dirKey}\\`;
  return childKey.startsWith(prefix);
}

export function isPathSameOrUnderWindowsDir(
  childPath: string,
  dirPath: string,
): boolean {
  const childKey = normalizeWindowsPathKey(childPath);
  const dirKey = normalizeWindowsPathKey(dirPath);
  if (!childKey || !dirKey) {
    return false;
  }
  if (childKey === dirKey) {
    return true;
  }
  const prefix = dirKey.endsWith("\\") ? dirKey : `${dirKey}\\`;
  return childKey.startsWith(prefix);
}

export function collectAllScanItems(
  result: ScanResultPayload | null,
  folderMapItemsById?: Record<string, ScanItem>,
): Map<string, ScanItem> {
  const map = new Map<string, ScanItem>();
  if (folderMapItemsById) {
    for (const [id, item] of Object.entries(folderMapItemsById)) {
      map.set(id, item);
    }
  }
  if (!result) {
    return map;
  }
  for (const item of result.junkItems) {
    map.set(item.id, item);
  }
  for (const group of result.duplicateGroups) {
    for (const member of group.members) {
      map.set(member.id, member);
    }
  }
  for (const item of result.largeAndAppItems) {
    map.set(item.id, item);
  }
  return map;
}

export function getEffectiveKeptItemId(
  group: DuplicateGroup,
  overrides: Record<string, string>,
): string {
  const overrideId = overrides[group.groupId];
  if (overrideId && group.members.some((m) => m.id === overrideId)) {
    return overrideId;
  }
  return group.keptItemId;
}

export function findDuplicateGroupForItem(
  result: ScanResultPayload | null,
  itemId: string,
): DuplicateGroup | undefined {
  if (!result) {
    return undefined;
  }
  return result.duplicateGroups.find((group) =>
    group.members.some((member) => member.id === itemId),
  );
}

export function canSelectItem(state: AppState, itemId: string): boolean {
  const itemsById = collectAllScanItems(
    state.scanResult,
    state.folderMapItemsById,
  );
  const item = itemsById.get(itemId);
  if (!item || item.safetyLevel === "locked") {
    return false;
  }

  const group = findDuplicateGroupForItem(state.scanResult, itemId);
  if (!group) {
    return true;
  }

  if (state.allowDeleteAllDuplicateGroupIds.includes(group.groupId)) {
    return true;
  }

  const keptId = getEffectiveKeptItemId(group, state.duplicateKeepOverrides);
  if (itemId === keptId) {
    return false;
  }

  const selectedSet = new Set(state.selectedIds);
  const selectedMembersCount = group.members.filter(
    (member) => member.id !== itemId && selectedSet.has(member.id),
  ).length;

  return selectedMembersCount < group.members.length - 1;
}

export function computeSelectionSummary(state: AppState): SelectionSummary {
  const itemsById = collectAllScanItems(
    state.scanResult,
    state.folderMapItemsById,
  );
  const byCategory: Record<FindingCategory, CategorySelectionTotal> = {
    junk: { count: 0, bytes: 0 },
    duplicate: { count: 0, bytes: 0 },
    largeAndApps: { count: 0, bytes: 0 },
    folderMap: { count: 0, bytes: 0 },
  };

  const validSelected: ScanItem[] = [];
  let requiresAdmin = false;
  for (const id of state.selectedIds) {
    const item = itemsById.get(id);
    if (!item || item.safetyLevel === "locked") {
      continue;
    }
    validSelected.push(item);
    if (item.explanation.requiresAdminToClean) {
      requiresAdmin = true;
    }
  }

  const selectedDirItems = validSelected.filter((item) => item.isDirectory);
  const nestedCoveredItemIds = new Set<string>();
  const seenPrimaryPathKeys = new Set<string>();
  let totalCount = 0;
  let totalBytes = 0;
  const selectedItems: ScanItem[] = [];

  for (const item of validSelected) {
    const isCoveredByParent = selectedDirItems.some(
      (dir) =>
        dir.id !== item.id && isPathStrictlyUnderWindowsDir(item.path, dir.path),
    );
    const pathKey = normalizeWindowsPathKey(item.path);
    if (isCoveredByParent || seenPrimaryPathKeys.has(pathKey)) {
      nestedCoveredItemIds.add(item.id);
      continue;
    }
    seenPrimaryPathKeys.add(pathKey);
    totalCount += 1;
    totalBytes += item.sizeBytes;
    byCategory[item.category].count += 1;
    byCategory[item.category].bytes += item.sizeBytes;
    selectedItems.push(item);
  }

  const selectedIdSet = new Set(validSelected.map((i) => i.id));
  const selectedFileKeys = new Set(
    validSelected
      .filter((i) => !i.isDirectory)
      .map((i) => normalizeWindowsPathKey(i.path)),
  );
  const selectedDirPaths = selectedDirItems.map((i) => i.path);
  const allowedFullGroups = new Set(state.allowDeleteAllDuplicateGroupIds);

  let fullDeleteDuplicateGroupCount = 0;
  const threatenedDuplicateGroups: ThreatenedDuplicateGroup[] = [];

  if (state.scanResult) {
    for (const group of state.scanResult.duplicateGroups) {
      if (group.members.length === 0) {
        continue;
      }
      const allMembersHit = group.members.every((member) => {
        if (selectedIdSet.has(member.id)) {
          return true;
        }
        if (selectedFileKeys.has(normalizeWindowsPathKey(member.path))) {
          return true;
        }
        return selectedDirPaths.some((dirPath) =>
          isPathSameOrUnderWindowsDir(member.path, dirPath),
        );
      });

      if (allMembersHit) {
        fullDeleteDuplicateGroupCount += 1;
        if (!allowedFullGroups.has(group.groupId)) {
          threatenedDuplicateGroups.push({
            groupId: group.groupId,
            sampleName: group.members[0]?.displayName ?? group.groupId,
            memberCount: group.members.length,
          });
        }
      }
    }
  }

  return {
    totalCount,
    totalBytes,
    byCategory,
    requiresAdmin,
    fullDeleteDuplicateGroupCount,
    threatenedDuplicateGroups,
    nestedCoveredItemIds,
    selectedItems,
  };
}

function pruneScanResultAfterCleanup(
  result: ScanResultPayload | null,
  deletedIds: Set<string>,
  deletedFileKeys: Set<string>,
  deletedDirPaths: string[],
): ScanResultPayload | null {
  if (
    !result ||
    (deletedIds.size === 0 &&
      deletedFileKeys.size === 0 &&
      deletedDirPaths.length === 0)
  ) {
    return result;
  }

  const isDeletedItem = (item: ScanItem): boolean => {
    if (deletedIds.has(item.id)) {
      return true;
    }
    const key = normalizeWindowsPathKey(item.path);
    if (deletedFileKeys.has(key)) {
      return true;
    }
    return deletedDirPaths.some((dirPath) =>
      isPathSameOrUnderWindowsDir(item.path, dirPath),
    );
  };

  const junkItems = result.junkItems.filter((item) => !isDeletedItem(item));
  const largeAndAppItems = result.largeAndAppItems.filter(
    (item) => !isDeletedItem(item),
  );
  const duplicateGroups = result.duplicateGroups
    .map((group) => {
      const members = group.members.filter((m) => !isDeletedItem(m));
      const keptItemId = members.some((m) => m.id === group.keptItemId)
        ? group.keptItemId
        : (members[0]?.id ?? "");
      return {
        ...group,
        keptItemId,
        members,
        reclaimableBytes:
          members.length > 1 ? group.fileSizeBytes * (members.length - 1) : 0,
      };
    })
    .filter((group) => group.members.length > 1);

  const totalSafeReclaimableBytes =
    junkItems
      .filter((i) => i.safetyLevel === "safeToDelete")
      .reduce((acc, i) => acc + i.sizeBytes, 0) +
    largeAndAppItems
      .filter((i) => i.safetyLevel === "safeToDelete")
      .reduce((acc, i) => acc + i.sizeBytes, 0) +
    duplicateGroups.reduce(
      (acc, g) =>
        acc +
        g.members
          .filter(
            (m) => m.id !== g.keptItemId && m.safetyLevel === "safeToDelete",
          )
          .reduce((sum, m) => sum + m.sizeBytes, 0),
      0,
    );

  return {
    ...result,
    junkItems,
    duplicateGroups,
    largeAndAppItems,
    totalSafeReclaimableBytes,
  };
}

export function appReducer(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "SET_TAB":
      return { ...state, activeTab: action.tab };

    case "SET_SEARCH":
      return { ...state, searchQuery: action.query };

    case "SET_INSPECTOR_OPEN":
      return { ...state, isInspectorOpen: action.open };

    case "TOGGLE_SIDEBAR_EXPANDED":
      return { ...state, isSidebarExpanded: !state.isSidebarExpanded };

    case "INIT_LOADED":
      return {
        ...state,
        isLoadingInitial: false,
        initialError: null,
        drives: action.drives,
        settings: {
          ...DEFAULT_USER_SETTINGS,
          ...action.settings,
          language: action.settings.language === "id" ? "id" : "en",
          excludedPaths: action.settings.excludedPaths ?? [],
        },
        history: action.history,
      };

    case "INIT_FAILED":
      return {
        ...state,
        isLoadingInitial: false,
        initialError: action.message,
      };

    case "SET_DRIVES":
      return { ...state, drives: action.drives };

    case "SET_HISTORY":
      return { ...state, history: action.history };

    case "SET_SETTINGS":
      return {
        ...state,
        settings: {
          ...DEFAULT_USER_SETTINGS,
          ...action.settings,
          language: action.settings.language === "id" ? "id" : "en",
          excludedPaths: action.settings.excludedPaths ?? [],
        },
      };

    case "SCAN_STARTED":
      return {
        ...state,
        scanStatus: "scanning",
        isCancellingScan: false,
        scanStartedAtMs: action.startedAtMs ?? Date.now(),
        activeScanId: action.scanId,
        activeScanMode: action.mode,
        activeScanTarget: action.targetPath ?? null,
        scanProgress: null,
        scanError: null,
        cleanupError: null,
        pendingCleanupMode: null,
      };

    case "SCAN_PROGRESS":
      if (
        state.scanStatus !== "scanning" ||
        state.isCancellingScan ||
        !state.activeScanId ||
        action.payload.scanId !== state.activeScanId
      ) {
        return state;
      }
      return {
        ...state,
        scanProgress: action.payload,
      };

    case "SCAN_COMPLETED": {
      if (state.activeScanId && action.payload.scanId !== state.activeScanId) {
        return state;
      }

      // FR-13: Only SafeToDelete Junk items with defaultChecked=true start checked.
      const initialSelected = action.payload.junkItems
        .filter(
          (item) => item.defaultChecked && item.safetyLevel === "safeToDelete",
        )
        .map((item) => item.id);

      const firstItem =
        action.payload.junkItems[0] ??
        action.payload.largeAndAppItems[0] ??
        action.payload.duplicateGroups[0]?.members[0] ??
        null;

      return {
        ...state,
        scanStatus: "results",
        isCancellingScan: false,
        scanStartedAtMs: null,
        activeScanId: action.payload.scanId,
        scanProgress: null,
        scanError: null,
        scanResult: action.payload,
        folderMapItemsById: {},
        selectedIds: initialSelected,
        duplicateKeepOverrides: {},
        allowDeleteAllDuplicateGroupIds: [],
        focusedItemId: firstItem?.id ?? null,
      };
    }

    case "SCAN_CANCEL_REQUESTED":
      if (state.scanStatus !== "scanning") {
        return state;
      }
      return {
        ...state,
        isCancellingScan: true,
      };

    case "SCAN_CANCELLED":
      if (
        state.activeScanId &&
        action.scanId &&
        action.scanId !== state.activeScanId
      ) {
        return state;
      }
      return {
        ...state,
        scanStatus: state.scanResult ? "results" : "idle",
        isCancellingScan: false,
        scanStartedAtMs: null,
        activeScanId: state.scanResult?.scanId ?? null,
        scanProgress: null,
      };

    case "SCAN_ERROR":
      if (state.activeScanId && action.payload.scanId !== state.activeScanId) {
        return state;
      }
      return {
        ...state,
        scanStatus: "error",
        isCancellingScan: false,
        scanStartedAtMs: null,
        scanProgress: null,
        scanError: action.payload,
      };

    case "REGISTER_FOLDER_MAP_ITEMS": {
      if (action.items.length === 0) {
        return state;
      }
      const nextMap = { ...state.folderMapItemsById };
      for (const item of action.items) {
        nextMap[item.id] = item;
      }
      return {
        ...state,
        folderMapItemsById: nextMap,
      };
    }

    case "FOCUS_ITEM":
      return {
        ...state,
        focusedItemId: action.itemId,
      };

    case "TOGGLE_SELECT": {
      const alreadySelected = state.selectedIds.includes(action.itemId);
      if (alreadySelected) {
        return {
          ...state,
          selectedIds: state.selectedIds.filter((id) => id !== action.itemId),
        };
      }
      if (!canSelectItem(state, action.itemId)) {
        return state;
      }
      return {
        ...state,
        selectedIds: [...state.selectedIds, action.itemId],
      };
    }

    case "SELECT_ITEMS_BY_IDS": {
      if (!state.scanResult || action.itemIds.length === 0) {
        return state;
      }
      const next = new Set(state.selectedIds);
      for (const id of action.itemIds) {
        if (!next.has(id) && canSelectItem(state, id)) {
          next.add(id);
        }
      }
      return { ...state, selectedIds: Array.from(next) };
    }

    case "SELECT_ALL_SAFE_JUNK": {
      if (!state.scanResult) {
        return state;
      }
      const next = new Set(state.selectedIds);
      for (const item of state.scanResult.junkItems) {
        if (item.safetyLevel === "safeToDelete" && item.defaultChecked) {
          next.add(item.id);
        }
      }
      return { ...state, selectedIds: Array.from(next) };
    }

    case "CLEAR_CATEGORY_SELECTION": {
      const itemsById = collectAllScanItems(
        state.scanResult,
        state.folderMapItemsById,
      );
      return {
        ...state,
        selectedIds: state.selectedIds.filter((id) => {
          const item = itemsById.get(id);
          return item && item.category !== action.category;
        }),
      };
    }

    case "SELECT_ALL_EXTRA_DUPLICATES": {
      if (!state.scanResult) {
        return state;
      }
      const next = new Set(state.selectedIds);
      for (const group of state.scanResult.duplicateGroups) {
        const keptId = getEffectiveKeptItemId(
          group,
          state.duplicateKeepOverrides,
        );
        next.delete(keptId);
        for (const member of group.members) {
          if (member.id !== keptId && member.safetyLevel !== "locked") {
            next.add(member.id);
          }
        }
      }
      return { ...state, selectedIds: Array.from(next) };
    }

    case "SET_DUPLICATE_KEPT": {
      if (!state.scanResult) {
        return state;
      }
      const group = state.scanResult.duplicateGroups.find(
        (g) => g.groupId === action.groupId,
      );
      if (!group || !group.members.some((m) => m.id === action.keptItemId)) {
        return state;
      }
      return {
        ...state,
        duplicateKeepOverrides: {
          ...state.duplicateKeepOverrides,
          [action.groupId]: action.keptItemId,
        },
        selectedIds: state.selectedIds.filter((id) => id !== action.keptItemId),
      };
    }

    case "TOGGLE_ALLOW_DELETE_ALL_DUPLICATES": {
      if (!state.scanResult) {
        return state;
      }
      const group = state.scanResult.duplicateGroups.find(
        (g) => g.groupId === action.groupId,
      );
      if (!group) {
        return state;
      }
      const currentlyAllowed = state.allowDeleteAllDuplicateGroupIds.includes(
        action.groupId,
      );
      if (currentlyAllowed) {
        const keptId = getEffectiveKeptItemId(
          group,
          state.duplicateKeepOverrides,
        );
        return {
          ...state,
          allowDeleteAllDuplicateGroupIds:
            state.allowDeleteAllDuplicateGroupIds.filter(
              (id) => id !== action.groupId,
            ),
          selectedIds: state.selectedIds.filter((id) => id !== keptId),
        };
      }
      return {
        ...state,
        allowDeleteAllDuplicateGroupIds: [
          ...state.allowDeleteAllDuplicateGroupIds,
          action.groupId,
        ],
      };
    }

    case "CONFIRM_ALLOW_DELETE_ALL_GROUPS": {
      if (!state.scanResult || action.groupIds.length === 0) {
        return state;
      }
      const validGroupIds = new Set(
        state.scanResult.duplicateGroups.map((g) => g.groupId),
      );
      const nextAllowed = new Set(state.allowDeleteAllDuplicateGroupIds);
      for (const gid of action.groupIds) {
        if (validGroupIds.has(gid)) {
          nextAllowed.add(gid);
        }
      }
      return {
        ...state,
        allowDeleteAllDuplicateGroupIds: Array.from(nextAllowed),
      };
    }

    case "SELECT_ALL_IN_DUPLICATE_GROUP": {
      if (!state.scanResult) {
        return state;
      }
      const group = state.scanResult.duplicateGroups.find(
        (g) => g.groupId === action.groupId,
      );
      if (!group) {
        return state;
      }
      const nextAllowed = state.allowDeleteAllDuplicateGroupIds.includes(
        action.groupId,
      )
        ? state.allowDeleteAllDuplicateGroupIds
        : [...state.allowDeleteAllDuplicateGroupIds, action.groupId];
      const nextSelected = new Set(state.selectedIds);
      for (const member of group.members) {
        if (member.safetyLevel !== "locked") {
          nextSelected.add(member.id);
        }
      }
      return {
        ...state,
        allowDeleteAllDuplicateGroupIds: nextAllowed,
        selectedIds: Array.from(nextSelected),
      };
    }

    case "OPEN_CLEANUP_CONFIRM":
      return {
        ...state,
        pendingCleanupMode: action.mode,
        cleanupError: null,
      };

    case "CLEANUP_STARTED":
      return {
        ...state,
        isCleaning: true,
        cleanupProgress: null,
        cleanupError: null,
      };

    case "CLEANUP_PROGRESS":
      return {
        ...state,
        cleanupProgress: action.payload,
      };

    case "CLEANUP_COMPLETED": {
      const skippedPathKeys = new Set(
        action.result.skippedItems.map((s) => normalizeWindowsPathKey(s.path)),
      );
      const itemsById = collectAllScanItems(
        state.scanResult,
        state.folderMapItemsById,
      );
      const deletedIds = new Set<string>();
      const deletedFileKeys = new Set<string>();
      const deletedDirPaths: string[] = [];

      if (action.result.succeededCount > 0) {
        const skippedDirPaths: string[] = [];
        for (const id of action.attemptedIds) {
          const item = itemsById.get(id);
          if (!item || !item.isDirectory) {
            continue;
          }
          if (skippedPathKeys.has(normalizeWindowsPathKey(item.path))) {
            skippedDirPaths.push(item.path);
          }
        }

        for (const id of action.attemptedIds) {
          const item = itemsById.get(id);
          if (!item) {
            continue;
          }
          const key = normalizeWindowsPathKey(item.path);
          const isCoveredBySkippedParent = skippedDirPaths.some((dirPath) =>
            isPathSameOrUnderWindowsDir(item.path, dirPath),
          );
          if (skippedPathKeys.has(key) || isCoveredBySkippedParent) {
            continue;
          }
          deletedIds.add(id);
          if (item.isDirectory) {
            deletedDirPaths.push(item.path);
          } else {
            deletedFileKeys.add(key);
          }
        }
      }

      const nextScanResult = pruneScanResultAfterCleanup(
        state.scanResult,
        deletedIds,
        deletedFileKeys,
        deletedDirPaths,
      );
      const nextFolderMapItemsById: Record<string, ScanItem> = {};
      for (const [id, item] of Object.entries(state.folderMapItemsById)) {
        if (deletedIds.has(id)) {
          continue;
        }
        const key = normalizeWindowsPathKey(item.path);
        if (
          deletedFileKeys.has(key) ||
          deletedDirPaths.some((dirPath) =>
            isPathSameOrUnderWindowsDir(item.path, dirPath),
          )
        ) {
          continue;
        }
        nextFolderMapItemsById[id] = item;
      }

      const remainingIds = collectAllScanItems(
        nextScanResult,
        nextFolderMapItemsById,
      );
      const nextFocusedId =
        state.focusedItemId && remainingIds.has(state.focusedItemId)
          ? state.focusedItemId
          : null;

      const remainingGroupIds = new Set(
        (nextScanResult?.duplicateGroups ?? []).map((g) => g.groupId),
      );

      return {
        ...state,
        isCleaning: false,
        pendingCleanupMode: null,
        cleanupProgress: null,
        cleanupError: null,
        lastCleanupReport: action.result,
        scanResult: nextScanResult,
        folderMapItemsById: nextFolderMapItemsById,
        folderMapRevision:
          action.result.succeededCount > 0
            ? state.folderMapRevision + 1
            : state.folderMapRevision,
        selectedIds: state.selectedIds.filter(
          (id) => !deletedIds.has(id) && remainingIds.has(id),
        ),
        allowDeleteAllDuplicateGroupIds:
          state.allowDeleteAllDuplicateGroupIds.filter((gid) =>
            remainingGroupIds.has(gid),
          ),
        focusedItemId: nextFocusedId,
      };
    }

    case "CLEANUP_FAILED":
      return {
        ...state,
        isCleaning: false,
        cleanupProgress: null,
        cleanupError: action.message,
      };

    case "DISMISS_CLEANUP_REPORT":
      return {
        ...state,
        lastCleanupReport: null,
      };

    case "EXCLUDE_PATH_FROM_ACTIVE_SCAN": {
      const targetKey = normalizeWindowsPathKey(action.path);
      if (!targetKey) {
        return state;
      }
      const excludedIds = new Set<string>();
      const allItems = collectAllScanItems(
        state.scanResult,
        state.folderMapItemsById,
      );
      for (const [id, item] of allItems.entries()) {
        if (isPathSameOrUnderWindowsDir(item.path, action.path)) {
          excludedIds.add(id);
        }
      }

      const nextScanResult = pruneScanResultAfterCleanup(
        state.scanResult,
        excludedIds,
        new Set<string>(),
        [action.path],
      );
      const nextFolderMapItemsById: Record<string, ScanItem> = {};
      for (const [id, item] of Object.entries(state.folderMapItemsById)) {
        if (isPathSameOrUnderWindowsDir(item.path, action.path)) {
          continue;
        }
        nextFolderMapItemsById[id] = item;
      }

      const remainingIds = collectAllScanItems(
        nextScanResult,
        nextFolderMapItemsById,
      );
      const nextFocusedId =
        state.focusedItemId && remainingIds.has(state.focusedItemId)
          ? state.focusedItemId
          : null;
      const remainingGroupIds = new Set(
        (nextScanResult?.duplicateGroups ?? []).map((g) => g.groupId),
      );

      return {
        ...state,
        scanResult: nextScanResult,
        folderMapItemsById: nextFolderMapItemsById,
        folderMapRevision: state.scanResult
          ? state.folderMapRevision + 1
          : state.folderMapRevision,
        selectedIds: state.selectedIds.filter(
          (id) => !excludedIds.has(id) && remainingIds.has(id),
        ),
        allowDeleteAllDuplicateGroupIds:
          state.allowDeleteAllDuplicateGroupIds.filter((gid) =>
            remainingGroupIds.has(gid),
          ),
        focusedItemId: nextFocusedId,
      };
    }

    default:
      return state;
  }
}

export interface AppStoreContextValue {
  state: AppState;
  selectedIdSet: ReadonlySet<string>;
  focusedItem: ScanItem | null;
  selectionSummary: SelectionSummary;
  setActiveTab: (tab: NavTab) => void;
  setSearchQuery: (query: string) => void;
  setInspectorOpen: (open: boolean) => void;
  toggleSidebarExpanded: () => void;
  registerFolderMapItems: (items: ScanItem[]) => void;
  focusItem: (itemId: string | null) => void;
  toggleSelectItem: (itemId: string) => void;
  selectItemsByIds: (itemIds: string[]) => void;
  isItemSelectable: (itemId: string) => boolean;
  selectAllSafeJunk: () => void;
  clearCategorySelection: (category: FindingCategory) => void;
  selectAllExtraDuplicates: () => void;
  setDuplicateKeptItem: (groupId: string, keptItemId: string) => void;
  toggleAllowDeleteAllDuplicates: (groupId: string) => void;
  selectAllInDuplicateGroup: (groupId: string) => void;
  startScan: (mode: ScanMode, targetPath?: string) => Promise<void>;
  cancelActiveScan: () => Promise<void>;
  openCleanupConfirm: (mode: DeleteMode | null) => void;
  executeSelectedCleanup: (
    mode: DeleteMode,
    extraAllowDeleteAllGroupIds?: string[],
  ) => Promise<void>;
  dismissCleanupReport: () => void;
  openItemInExplorer: (path: string) => Promise<void>;
  openItemUninstaller: (appName?: string) => Promise<void>;
  updateTheme: (theme: ThemeMode) => Promise<void>;
  updateLanguage: (language: LanguageMode) => Promise<void>;
  saveSettings: (nextSettings: UserSettings) => Promise<void>;
  addExcludedPath: (path: string) => Promise<void>;
  removeExcludedPath: (path: string) => Promise<void>;
  clearHistory: () => Promise<void>;
  refreshDrivesAndHistory: () => Promise<void>;
  getFolderChildren: (
    request: GetFolderChildrenRequest,
  ) => Promise<FolderChildrenPayload>;
}

const AppStoreContext = createContext<AppStoreContextValue | null>(null);

function isTauriRuntimeAvailable(): boolean {
  return (
    typeof window !== "undefined" &&
    Boolean((window as unknown as Record<string, unknown>).__TAURI_INTERNALS__)
  );
}

export interface AppStoreProviderProps {
  children: React.ReactNode;
  ipc?: LegaEuyIpcApi;
  initialState?: Partial<AppState>;
}

export function AppStoreProvider({
  children,
  ipc,
  initialState,
}: AppStoreProviderProps) {
  const api = ipc ?? legaeuyIpc;
  const hasCustomIpc = Boolean(ipc);

  const [state, dispatch] = useReducer(appReducer, {
    ...INITIAL_APP_STATE,
    ...initialState,
  });

  // Sync data-theme and lang attributes to document root
  useEffect(() => {
    document.documentElement.dataset.theme = state.settings.theme;
    document.documentElement.lang =
      state.settings.language === "id" ? "id" : "en";
  }, [state.settings.language, state.settings.theme]);

  const refreshDrivesAndHistory = useCallback(async () => {
    if (!hasCustomIpc && !isTauriRuntimeAvailable()) {
      dispatch({
        type: "INIT_LOADED",
        drives: [],
        settings: DEFAULT_USER_SETTINGS,
        history: [],
      });
      return;
    }

    try {
      const [drives, settings, history] = await Promise.all([
        api.getDrivesOverview(),
        api.getSettings(),
        api.getCleanupHistory(),
      ]);
      dispatch({ type: "INIT_LOADED", drives, settings, history });
    } catch (error) {
      dispatch({
        type: "INIT_FAILED",
        message:
          error instanceof Error
            ? error.message
            : "Failed to load initial storage summary.",
      });
    }
  }, [api, hasCustomIpc]);

  // Initial load & Tauri IPC event listeners
  useEffect(() => {
    void refreshDrivesAndHistory();

    if (!hasCustomIpc && !isTauriRuntimeAvailable()) {
      return undefined;
    }

    let disposed = false;
    const unlisteners: Array<() => void> = [];

    Promise.all([
      api.onScanProgress((payload) => {
        dispatch({ type: "SCAN_PROGRESS", payload });
      }),
      api.onScanCompleted((payload) => {
        dispatch({ type: "SCAN_COMPLETED", payload });
      }),
      api.onScanCancelled((payload) => {
        dispatch({ type: "SCAN_CANCELLED", scanId: payload.scanId });
      }),
      api.onScanError((payload) => {
        dispatch({ type: "SCAN_ERROR", payload });
      }),
      api.onCleanupProgress((payload) => {
        dispatch({ type: "CLEANUP_PROGRESS", payload });
      }),
    ])
      .then((fns) => {
        if (disposed) {
          fns.forEach((fn) => fn());
        } else {
          unlisteners.push(...fns);
        }
      })
      .catch(() => {
        // Ignore listener setup errors outside Tauri runtime
      });

    return () => {
      disposed = true;
      unlisteners.forEach((fn) => fn());
    };
  }, [api, hasCustomIpc, refreshDrivesAndHistory]);

  const setActiveTab = useCallback((tab: NavTab) => {
    dispatch({ type: "SET_TAB", tab });
  }, []);

  const setSearchQuery = useCallback((query: string) => {
    dispatch({ type: "SET_SEARCH", query });
  }, []);

  const setInspectorOpen = useCallback((open: boolean) => {
    dispatch({ type: "SET_INSPECTOR_OPEN", open });
  }, []);

  const toggleSidebarExpanded = useCallback(() => {
    dispatch({ type: "TOGGLE_SIDEBAR_EXPANDED" });
  }, []);

  const registerFolderMapItems = useCallback((items: ScanItem[]) => {
    dispatch({ type: "REGISTER_FOLDER_MAP_ITEMS", items });
  }, []);

  const focusItem = useCallback((itemId: string | null) => {
    dispatch({ type: "FOCUS_ITEM", itemId });
  }, []);

  const toggleSelectItem = useCallback((itemId: string) => {
    dispatch({ type: "TOGGLE_SELECT", itemId });
  }, []);

  const selectItemsByIds = useCallback((itemIds: string[]) => {
    dispatch({ type: "SELECT_ITEMS_BY_IDS", itemIds });
  }, []);

  const isItemSelectable = useCallback(
    (itemId: string) => canSelectItem(state, itemId),
    [state],
  );

  const selectAllSafeJunk = useCallback(() => {
    dispatch({ type: "SELECT_ALL_SAFE_JUNK" });
  }, []);

  const clearCategorySelection = useCallback((category: FindingCategory) => {
    dispatch({ type: "CLEAR_CATEGORY_SELECTION", category });
  }, []);

  const selectAllExtraDuplicates = useCallback(() => {
    dispatch({ type: "SELECT_ALL_EXTRA_DUPLICATES" });
  }, []);

  const setDuplicateKeptItem = useCallback(
    (groupId: string, keptItemId: string) => {
      dispatch({ type: "SET_DUPLICATE_KEPT", groupId, keptItemId });
    },
    [],
  );

  const toggleAllowDeleteAllDuplicates = useCallback((groupId: string) => {
    dispatch({ type: "TOGGLE_ALLOW_DELETE_ALL_DUPLICATES", groupId });
  }, []);

  const selectAllInDuplicateGroup = useCallback((groupId: string) => {
    dispatch({ type: "SELECT_ALL_IN_DUPLICATE_GROUP", groupId });
  }, []);

  const startScan = useCallback(
    async (mode: ScanMode, targetPath?: string) => {
      if (!hasCustomIpc && !isTauriRuntimeAvailable()) {
        dispatch({
          type: "SCAN_ERROR",
          payload: {
            scanId: "offline-preview",
            targetPath: targetPath ?? "Scan Cepat",
            message:
              "Mesin pemindai hanya aktif saat LegaEuy dijalankan sebagai aplikasi desktop Windows.",
          },
        });
        return;
      }

      try {
        const response = await api.startScan({
          mode,
          targetPath,
          minLargeFileBytes: state.settings.minLargeFileBytes,
          minDuplicateBytes: state.settings.minDuplicateBytes,
        });
        dispatch({
          type: "SCAN_STARTED",
          scanId: response.scanId,
          mode,
          targetPath,
        });
      } catch (error) {
        dispatch({
          type: "SCAN_ERROR",
          payload: {
            scanId: state.activeScanId ?? "start-error",
            targetPath: targetPath ?? "Scan Cepat",
            message:
              error instanceof Error
                ? error.message
                : "Failed to start storage scan.",
          },
        });
      }
    },
    [
      api,
      hasCustomIpc,
      state.activeScanId,
      state.settings.minDuplicateBytes,
      state.settings.minLargeFileBytes,
    ],
  );

  const cancelActiveScan = useCallback(async () => {
    if (state.scanStatus !== "scanning") {
      return;
    }
    const targetScanId = state.activeScanId ?? "";
    dispatch({ type: "SCAN_CANCEL_REQUESTED" });
    try {
      await api.cancelScan(targetScanId);
    } catch {
      // Backend already finished or could not match ID: settle UI cleanly right away
      dispatch({ type: "SCAN_CANCELLED", scanId: targetScanId });
    }
  }, [api, state.activeScanId, state.scanStatus]);

  const openCleanupConfirm = useCallback((mode: DeleteMode | null) => {
    dispatch({ type: "OPEN_CLEANUP_CONFIRM", mode });
  }, []);

  const executeSelectedCleanup = useCallback(
    async (mode: DeleteMode, extraAllowDeleteAllGroupIds?: string[]) => {
      const scanId = state.scanResult?.scanId;
      if (!scanId || state.selectedIds.length === 0) {
        return;
      }

      const attemptedIds = [...state.selectedIds];
      const mergedAllowDeleteAll = Array.from(
        new Set([
          ...state.allowDeleteAllDuplicateGroupIds,
          ...(extraAllowDeleteAllGroupIds ?? []),
        ]),
      );
      dispatch({ type: "CLEANUP_STARTED" });

      try {
        const result = await api.executeCleanup({
          scanId,
          mode,
          selectedItemIds: attemptedIds,
          duplicateKeepOverrides:
            Object.keys(state.duplicateKeepOverrides).length > 0
              ? state.duplicateKeepOverrides
              : undefined,
          allowDeleteAllDuplicateGroupIds:
            mergedAllowDeleteAll.length > 0 ? mergedAllowDeleteAll : undefined,
        });
        dispatch({ type: "CLEANUP_COMPLETED", result, attemptedIds });

        // Refresh drives and cleanup history quietly after cleanup
        const [drives, history] = await Promise.all([
          api.getDrivesOverview(),
          api.getCleanupHistory(),
        ]);
        dispatch({ type: "SET_DRIVES", drives });
        dispatch({ type: "SET_HISTORY", history });
      } catch (error) {
        dispatch({
          type: "CLEANUP_FAILED",
          message:
            error instanceof Error
              ? error.message
              : "Failed to clean up selected files.",
        });
      }
    },
    [
      api,
      state.allowDeleteAllDuplicateGroupIds,
      state.duplicateKeepOverrides,
      state.scanResult?.scanId,
      state.selectedIds,
    ],
  );

  const dismissCleanupReport = useCallback(() => {
    dispatch({ type: "DISMISS_CLEANUP_REPORT" });
  }, []);

  const openItemInExplorer = useCallback(
    async (path: string) => {
      if (!hasCustomIpc && !isTauriRuntimeAvailable()) {
        return;
      }
      await api.openInExplorer(path);
    },
    [api, hasCustomIpc],
  );

  const openItemUninstaller = useCallback(
    async (appName?: string) => {
      if (!hasCustomIpc && !isTauriRuntimeAvailable()) {
        return;
      }
      await api.openWindowsUninstall(appName);
    },
    [api, hasCustomIpc],
  );

  const saveSettings = useCallback(
    async (nextSettings: UserSettings) => {
      dispatch({ type: "SET_SETTINGS", settings: nextSettings });
      if (!hasCustomIpc && !isTauriRuntimeAvailable()) {
        return;
      }
      const saved = await api.updateSettings(nextSettings);
      dispatch({ type: "SET_SETTINGS", settings: saved });
    },
    [api, hasCustomIpc],
  );

  const updateTheme = useCallback(
    async (theme: ThemeMode) => {
      await saveSettings({ ...state.settings, theme });
    },
    [saveSettings, state.settings],
  );

  const updateLanguage = useCallback(
    async (language: LanguageMode) => {
      await saveSettings({ ...state.settings, language });
    },
    [saveSettings, state.settings],
  );

  const addExcludedPath = useCallback(
    async (rawPath: string) => {
      const trimmed = rawPath.trim();
      if (!trimmed) {
        return;
      }
      const key = normalizeWindowsPathKey(trimmed);
      const currentPaths = state.settings.excludedPaths ?? [];
      if (currentPaths.some((p) => normalizeWindowsPathKey(p) === key)) {
        dispatch({ type: "EXCLUDE_PATH_FROM_ACTIVE_SCAN", path: trimmed });
        return;
      }
      const nextSettings: UserSettings = {
        ...state.settings,
        excludedPaths: [...currentPaths, trimmed],
      };
      if (!hasCustomIpc && !isTauriRuntimeAvailable()) {
        dispatch({ type: "SET_SETTINGS", settings: nextSettings });
        dispatch({ type: "EXCLUDE_PATH_FROM_ACTIVE_SCAN", path: trimmed });
        return;
      }
      const saved = await api.updateSettings(nextSettings);
      dispatch({ type: "SET_SETTINGS", settings: saved });
      dispatch({ type: "EXCLUDE_PATH_FROM_ACTIVE_SCAN", path: trimmed });
    },
    [api, hasCustomIpc, state.settings],
  );

  const removeExcludedPath = useCallback(
    async (rawPath: string) => {
      const targetKey = normalizeWindowsPathKey(rawPath);
      const nextExcluded = (state.settings.excludedPaths ?? []).filter(
        (p) => normalizeWindowsPathKey(p) !== targetKey,
      );
      const nextSettings: UserSettings = {
        ...state.settings,
        excludedPaths: nextExcluded,
      };
      if (!hasCustomIpc && !isTauriRuntimeAvailable()) {
        dispatch({ type: "SET_SETTINGS", settings: nextSettings });
        return;
      }
      const saved = await api.updateSettings(nextSettings);
      dispatch({ type: "SET_SETTINGS", settings: saved });
    },
    [api, hasCustomIpc, state.settings],
  );

  const clearHistory = useCallback(async () => {
    if (!hasCustomIpc && !isTauriRuntimeAvailable()) {
      dispatch({ type: "SET_HISTORY", history: [] });
      return;
    }
    await api.clearCleanupHistory();
    dispatch({ type: "SET_HISTORY", history: [] });
  }, [api, hasCustomIpc]);

  const getFolderChildren = useCallback(
    (request: GetFolderChildrenRequest) => api.getFolderChildren(request),
    [api],
  );

  const focusedItem = useMemo(() => {
    if (!state.focusedItemId) {
      return null;
    }
    return (
      collectAllScanItems(state.scanResult, state.folderMapItemsById).get(
        state.focusedItemId,
      ) ?? null
    );
  }, [state.focusedItemId, state.folderMapItemsById, state.scanResult]);

  const selectedIdSet = useMemo<ReadonlySet<string>>(
    () => new Set(state.selectedIds),
    [state.selectedIds],
  );

  const selectionSummary = useMemo(
    () => computeSelectionSummary(state),
    [state],
  );

  const value = useMemo<AppStoreContextValue>(
    () => ({
      state,
      selectedIdSet,
      focusedItem,
      selectionSummary,
      setActiveTab,
      setSearchQuery,
      setInspectorOpen,
      toggleSidebarExpanded,
      registerFolderMapItems,
      focusItem,
      toggleSelectItem,
      selectItemsByIds,
      isItemSelectable,
      selectAllSafeJunk,
      clearCategorySelection,
      selectAllExtraDuplicates,
      setDuplicateKeptItem,
      toggleAllowDeleteAllDuplicates,
      selectAllInDuplicateGroup,
      startScan,
      cancelActiveScan,
      openCleanupConfirm,
      executeSelectedCleanup,
      dismissCleanupReport,
      openItemInExplorer,
      openItemUninstaller,
      updateTheme,
      updateLanguage,
      saveSettings,
      addExcludedPath,
      removeExcludedPath,
      clearHistory,
      refreshDrivesAndHistory,
      getFolderChildren,
    }),
    [
      state,
      selectedIdSet,
      focusedItem,
      selectionSummary,
      setActiveTab,
      setSearchQuery,
      setInspectorOpen,
      toggleSidebarExpanded,
      registerFolderMapItems,
      focusItem,
      toggleSelectItem,
      selectItemsByIds,
      isItemSelectable,
      selectAllSafeJunk,
      clearCategorySelection,
      selectAllExtraDuplicates,
      setDuplicateKeptItem,
      toggleAllowDeleteAllDuplicates,
      selectAllInDuplicateGroup,
      startScan,
      cancelActiveScan,
      openCleanupConfirm,
      executeSelectedCleanup,
      dismissCleanupReport,
      openItemInExplorer,
      openItemUninstaller,
      updateTheme,
      updateLanguage,
      saveSettings,
      addExcludedPath,
      removeExcludedPath,
      clearHistory,
      refreshDrivesAndHistory,
      getFolderChildren,
    ],
  );

  return React.createElement(AppStoreContext.Provider, { value }, children);
}

export function useOptionalAppStore(): AppStoreContextValue | null {
  return useContext(AppStoreContext);
}

export function useAppStore(): AppStoreContextValue {
  const ctx = useContext(AppStoreContext);
  if (!ctx) {
    throw new Error("useAppStore must be used inside AppStoreProvider");
  }
  return ctx;
}
