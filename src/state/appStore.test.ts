import { describe, expect, it } from "vitest";

import type { ScanItem, ScanResultPayload } from "../ipc/types";
import {
  INITIAL_APP_STATE,
  appReducer,
  canSelectItem,
  computeSelectionSummary,
} from "./appStore";

function makeItem(overrides: Partial<ScanItem> & { id: string }): ScanItem {
  const { id, ...rest } = overrides;
  return {
    id,
    path: `C:\\Users\\Demo\\${id}`,
    displayName: id,
    parentDir: "C:\\Users\\Demo",
    isDirectory: false,
    sizeBytes: 1_000_000,
    modifiedUnixSec: 1_700_000_000,
    category: "junk",
    safetyLevel: "safeToDelete",
    explanation: {
      headline: "Aman dibersihkan",
      detail: "Detail penjelasan standar.",
      ruleCode: "SR-JNK-TEMP",
      isCloudSynced: false,
      requiresAdminToClean: false,
      canOpenUninstaller: false,
    },
    defaultChecked: false,
    ...rest,
  };
}

function makeSampleScanResult(): ScanResultPayload {
  const junkSafe = makeItem({
    id: "junk-chrome",
    path: "C:\\Users\\Demo\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache",
    displayName: "Cache Google Chrome",
    sizeBytes: 120_000_000,
    category: "junk",
    safetyLevel: "safeToDelete",
    defaultChecked: true,
    associatedProcess: "chrome.exe",
  });

  const junkTemp = makeItem({
    id: "junk-temp",
    path: "C:\\Users\\Demo\\AppData\\Local\\Temp\\old.tmp",
    displayName: "old.tmp",
    sizeBytes: 25_000_000,
    category: "junk",
    safetyLevel: "safeToDelete",
    defaultChecked: true,
  });

  const dupOrig = makeItem({
    id: "dup-1",
    path: "C:\\Users\\Demo\\Documents\\laporan.pdf",
    displayName: "laporan.pdf",
    sizeBytes: 40_000_000,
    category: "duplicate",
    safetyLevel: "safeToDelete",
    defaultChecked: false,
  });

  const dupCopy = makeItem({
    id: "dup-2",
    path: "C:\\Users\\Demo\\Downloads\\laporan (1).pdf",
    displayName: "laporan (1).pdf",
    sizeBytes: 40_000_000,
    category: "duplicate",
    safetyLevel: "safeToDelete",
    defaultChecked: false,
  });

  const activeApp = makeItem({
    id: "app-active",
    path: "C:\\Program Files\\Blender Foundation\\Blender",
    displayName: "Blender",
    isDirectory: true,
    sizeBytes: 900_000_000,
    category: "largeAndApps",
    safetyLevel: "locked",
    defaultChecked: false,
    explanation: {
      headline: "Aplikasi aktif terdaftar di Windows",
      detail: "Gunakan uninstaller resmi Windows agar aplikasi tidak rusak.",
      owningAppName: "Blender",
      owningPublisher: "Blender Foundation",
      ruleCode: "SR-APP-ACTIVE",
      isCloudSynced: false,
      requiresAdminToClean: true,
      canOpenUninstaller: true,
    },
  });

  const orphanFolder = makeItem({
    id: "app-orphan",
    path: "C:\\Program Files\\OldTool",
    displayName: "OldTool",
    isDirectory: true,
    sizeBytes: 310_000_000,
    category: "largeAndApps",
    safetyLevel: "checkFirst",
    defaultChecked: false,
    explanation: {
      headline: "Kemungkinan sisa aplikasi lama",
      detail: "Tidak ditemukan di daftar aplikasi aktif Windows.",
      ruleCode: "SR-ORP-PF",
      isCloudSynced: false,
      requiresAdminToClean: true,
      canOpenUninstaller: false,
    },
  });

  return {
    scanId: "scan-test-1",
    mode: "quick",
    durationMs: 420,
    junkItems: [junkSafe, junkTemp],
    duplicateGroups: [
      {
        groupId: "grp-1",
        contentHash: "abc123",
        fileSizeBytes: 40_000_000,
        reclaimableBytes: 40_000_000,
        keptItemId: "dup-1",
        members: [dupOrig, dupCopy],
      },
    ],
    largeAndAppItems: [activeApp, orphanFolder],
    totalSafeReclaimableBytes: 185_000_000,
  };
}

describe("appStore reducer and safety invariants", () => {
  it("auto-selects only defaultChecked SafeToDelete junk items on scan completion (FR-13)", () => {
    const started = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_STARTED",
      scanId: "scan-test-1",
      mode: "quick",
    });

    const completed = appReducer(started, {
      type: "SCAN_COMPLETED",
      payload: makeSampleScanResult(),
    });

    expect(completed.scanStatus).toBe("results");
    expect(completed.selectedIds).toEqual(["junk-chrome", "junk-temp"]);
    expect(completed.focusedItemId).toBe("junk-chrome");
  });

  it("refuses selecting locked items (active apps or Windows system)", () => {
    const completed = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: makeSampleScanResult(),
    });

    expect(canSelectItem(completed, "app-active")).toBe(false);
    const afterAttempt = appReducer(completed, {
      type: "TOGGLE_SELECT",
      itemId: "app-active",
    });
    expect(afterAttempt.selectedIds).not.toContain("app-active");
  });

  it("prevents selecting the kept original or 100% of a duplicate group (FR-07)", () => {
    let state = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: makeSampleScanResult(),
    });

    // Cannot select the designated kept original dup-1
    expect(canSelectItem(state, "dup-1")).toBe(false);
    expect(canSelectItem(state, "dup-2")).toBe(true);

    // Select all extra duplicates picks dup-2 only
    state = appReducer(state, { type: "SELECT_ALL_EXTRA_DUPLICATES" });
    expect(state.selectedIds).toContain("dup-2");
    expect(state.selectedIds).not.toContain("dup-1");

    // Trying to select dup-1 must still be blocked
    const blocked = appReducer(state, {
      type: "TOGGLE_SELECT",
      itemId: "dup-1",
    });
    expect(blocked.selectedIds).not.toContain("dup-1");

    // Swapping kept copy to dup-2 automatically unchecks dup-2 and allows dup-1
    state = appReducer(state, {
      type: "SET_DUPLICATE_KEPT",
      groupId: "grp-1",
      keptItemId: "dup-2",
    });
    expect(state.selectedIds).not.toContain("dup-2");
    expect(canSelectItem(state, "dup-2")).toBe(false);
    expect(canSelectItem(state, "dup-1")).toBe(true);

    // Explicitly unlocking the original allows selecting 100% of the group
    state = appReducer(state, {
      type: "TOGGLE_ALLOW_DELETE_ALL_DUPLICATES",
      groupId: "grp-1",
    });
    expect(canSelectItem(state, "dup-2")).toBe(true);

    state = appReducer(state, {
      type: "SELECT_ALL_IN_DUPLICATE_GROUP",
      groupId: "grp-1",
    });
    expect(state.selectedIds).toContain("dup-1");
    expect(state.selectedIds).toContain("dup-2");
    expect(computeSelectionSummary(state).fullDeleteDuplicateGroupCount).toBe(1);

    // Re-locking immediately unchecks the kept original copy
    state = appReducer(state, {
      type: "TOGGLE_ALLOW_DELETE_ALL_DUPLICATES",
      groupId: "grp-1",
    });
    expect(state.selectedIds).not.toContain("dup-2");
    expect(computeSelectionSummary(state).fullDeleteDuplicateGroupCount).toBe(0);
  });

  it("computes cross-category totals and requiresAdmin flag accurately", () => {
    let state = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: makeSampleScanResult(),
    });
    state = appReducer(state, { type: "TOGGLE_SELECT", itemId: "dup-2" });
    state = appReducer(state, { type: "TOGGLE_SELECT", itemId: "app-orphan" });

    const summary = computeSelectionSummary(state);
    expect(summary.totalCount).toBe(4);
    expect(summary.byCategory.junk).toEqual({ count: 2, bytes: 145_000_000 });
    expect(summary.byCategory.duplicate).toEqual({
      count: 1,
      bytes: 40_000_000,
    });
    expect(summary.byCategory.largeAndApps).toEqual({
      count: 1,
      bytes: 310_000_000,
    });
    expect(summary.totalBytes).toBe(495_000_000);
    expect(summary.requiresAdmin).toBe(true);
  });

  it("prunes deleted items while preserving skipped items after cleanup", () => {
    const initial = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: makeSampleScanResult(),
    });

    const cleaned = appReducer(initial, {
      type: "CLEANUP_COMPLETED",
      attemptedIds: ["junk-chrome", "junk-temp"],
      result: {
        mode: "recycleBin",
        succeededCount: 1,
        reclaimedBytes: 25_000_000,
        timestampUnixSec: 1_700_000_500,
        skippedItems: [
          {
            path: "C:\\Users\\Demo\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache",
            displayName: "Cache Google Chrome",
            sizeBytes: 120_000_000,
            reasonCode: "browserRunning",
            userMessage:
              "Cache Google Chrome dilewati karena peramban masih terbuka.",
          },
        ],
      },
    });

    expect(cleaned.scanResult?.junkItems.map((i) => i.id)).toEqual([
      "junk-chrome",
    ]);
    expect(cleaned.selectedIds).toEqual(["junk-chrome"]);
    expect(cleaned.lastCleanupReport?.reclaimedBytes).toBe(25_000_000);
  });

  it("ignores stale scan progress events during and after scan cancellation", () => {
    const started = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_STARTED",
      scanId: "scan-cancel-1",
      mode: "customFolder",
      targetPath: "C:\\Users\\Demo",
    });

    const activeProgress = appReducer(started, {
      type: "SCAN_PROGRESS",
      payload: {
        scanId: "scan-cancel-1",
        phase: "scanning_files",
        currentPath: "C:\\Users\\Demo\\a.bin",
        scannedFilesCount: 500,
        discoveredBytes: 50_000_000,
      },
    });
    expect(activeProgress.scanProgress?.scannedFilesCount).toBe(500);

    // User clicks Batalkan Scan -> enters cancelling state and ignores trailing progress
    const cancelling = appReducer(activeProgress, {
      type: "SCAN_CANCEL_REQUESTED",
    });
    expect(cancelling.isCancellingScan).toBe(true);

    const ignoredWhileCancelling = appReducer(cancelling, {
      type: "SCAN_PROGRESS",
      payload: {
        scanId: "scan-cancel-1",
        phase: "scanning_files",
        currentPath: "C:\\Users\\Demo\\b.bin",
        scannedFilesCount: 600,
        discoveredBytes: 60_000_000,
      },
    });
    expect(ignoredWhileCancelling.scanProgress?.scannedFilesCount).toBe(500);

    // Backend emits scan://cancelled -> returns to idle with activeScanId cleared
    const cancelled = appReducer(ignoredWhileCancelling, {
      type: "SCAN_CANCELLED",
      scanId: "scan-cancel-1",
    });
    expect(cancelled.scanStatus).toBe("idle");
    expect(cancelled.isCancellingScan).toBe(false);
    expect(cancelled.activeScanId).toBeNull();

    // Trailing scan://progress after cancellation must NEVER resurrect scanning state
    const afterStaleProgress = appReducer(cancelled, {
      type: "SCAN_PROGRESS",
      payload: {
        scanId: "scan-cancel-1",
        phase: "scanning_files",
        currentPath: "C:\\Users\\Demo\\late.bin",
        scannedFilesCount: 700,
        discoveredBytes: 70_000_000,
      },
    });
    expect(afterStaleProgress.scanStatus).toBe("idle");
    expect(afterStaleProgress.activeScanId).toBeNull();
  });
});
