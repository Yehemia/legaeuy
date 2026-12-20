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

  it("selectAllSafeJunk only checks safeToDelete items with defaultChecked true", () => {
    const devCache = makeItem({
      id: "junk-dev-npm",
      path: "C:\\Users\\Demo\\AppData\\Local\\npm-cache\\_cacache",
      displayName: "_cacache",
      sizeBytes: 400_000_000,
      category: "junk",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
      explanation: {
        headline: "Cache paket npm",
        detail: "Akan diunduh ulang saat proyek dibangun kembali.",
        ruleCode: "SR-JNK-DEV-NPM",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    });
    const base = makeSampleScanResult();
    const scanResult: ScanResultPayload = {
      ...base,
      junkItems: [...base.junkItems, devCache],
    };

    let state = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: scanResult,
    });
    // Clear selection first, then trigger SELECT_ALL_SAFE_JUNK
    state = appReducer(state, {
      type: "CLEAR_CATEGORY_SELECTION",
      category: "junk",
    });
    expect(state.selectedIds).toEqual([]);

    state = appReducer(state, { type: "SELECT_ALL_SAFE_JUNK" });
    expect(state.selectedIds).toContain("junk-chrome");
    expect(state.selectedIds).toContain("junk-temp");
    expect(state.selectedIds).not.toContain("junk-dev-npm");
  });

  it("tracks folderMap selections and avoids double-counting nested parent + child items", () => {
    const parentDir = makeItem({
      id: "fm-proj",
      path: "C:\\Users\\Demo\\Projects\\MyApp",
      displayName: "MyApp",
      parentDir: "C:\\Users\\Demo\\Projects",
      isDirectory: true,
      sizeBytes: 500_000_000,
      category: "folderMap",
      safetyLevel: "checkFirst",
      explanation: {
        headline: "Folder proyek",
        detail: "Folder induk proyek.",
        ruleCode: "SR-FM-FOLDER",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    });
    const childDist = makeItem({
      id: "fm-dist",
      path: "C:\\Users\\Demo\\Projects\\MyApp\\dist",
      displayName: "dist",
      parentDir: "C:\\Users\\Demo\\Projects\\MyApp",
      isDirectory: true,
      sizeBytes: 120_000_000,
      category: "folderMap",
      safetyLevel: "checkFirst",
      explanation: {
        headline: "Artifact build",
        detail: "Hasil build proyek.",
        ruleCode: "SR-FM-DEV-ARTIFACT",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    });
    const siblingDir = makeItem({
      id: "fm-sibling",
      path: "C:\\Users\\Demo\\Projects\\MyApp2",
      displayName: "MyApp2",
      parentDir: "C:\\Users\\Demo\\Projects",
      isDirectory: true,
      sizeBytes: 90_000_000,
      category: "folderMap",
      safetyLevel: "checkFirst",
      explanation: {
        headline: "Folder saudara",
        detail: "Bukan anak dari MyApp.",
        ruleCode: "SR-FM-FOLDER",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    });

    let state = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: makeSampleScanResult(),
    });
    state = appReducer(state, {
      type: "CLEAR_CATEGORY_SELECTION",
      category: "junk",
    });
    state = appReducer(state, {
      type: "REGISTER_FOLDER_MAP_ITEMS",
      items: [parentDir, childDist, siblingDir],
    });
    state = appReducer(state, { type: "TOGGLE_SELECT", itemId: "fm-proj" });
    state = appReducer(state, { type: "TOGGLE_SELECT", itemId: "fm-dist" });
    state = appReducer(state, { type: "TOGGLE_SELECT", itemId: "fm-sibling" });

    const summary = computeSelectionSummary(state);
    expect(summary.nestedCoveredItemIds.has("fm-dist")).toBe(true);
    expect(summary.nestedCoveredItemIds.has("fm-sibling")).toBe(false);
    expect(summary.nestedCoveredItemIds.has("fm-proj")).toBe(false);
    expect(summary.byCategory.folderMap).toEqual({
      count: 2,
      bytes: 590_000_000,
    });
    expect(summary.totalCount).toBe(2);
    expect(summary.totalBytes).toBe(590_000_000);
  });

  it("detects threatenedDuplicateGroups when a selected parent folder covers 100% of a group (Decision 2B)", () => {
    const parentHoldingBoth = makeItem({
      id: "fm-demo",
      path: "C:\\Users\\Demo",
      displayName: "Demo",
      parentDir: "C:\\Users",
      isDirectory: true,
      sizeBytes: 900_000_000,
      category: "folderMap",
      safetyLevel: "checkFirst",
    });
    const distOnly = makeItem({
      id: "fm-dist-only",
      path: "C:\\Users\\Demo\\dist",
      displayName: "dist",
      parentDir: "C:\\Users\\Demo",
      isDirectory: true,
      sizeBytes: 50_000_000,
      category: "folderMap",
      safetyLevel: "checkFirst",
    });

    let state = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: makeSampleScanResult(),
    });
    state = appReducer(state, {
      type: "CLEAR_CATEGORY_SELECTION",
      category: "junk",
    });
    state = appReducer(state, {
      type: "REGISTER_FOLDER_MAP_ITEMS",
      items: [parentHoldingBoth, distOnly],
    });

    // Selecting only dist/ does NOT threaten the duplicate group in Documents/ and Downloads/
    const distState = appReducer(state, {
      type: "TOGGLE_SELECT",
      itemId: "fm-dist-only",
    });
    expect(computeSelectionSummary(distState).threatenedDuplicateGroups).toEqual(
      [],
    );

    // Selecting C:\Users\Demo covers 100% of grp-1 (Documents\laporan.pdf and Downloads\laporan (1).pdf)
    const parentState = appReducer(state, {
      type: "TOGGLE_SELECT",
      itemId: "fm-demo",
    });
    expect(
      computeSelectionSummary(parentState).threatenedDuplicateGroups,
    ).toEqual([
      {
        groupId: "grp-1",
        sampleName: "laporan.pdf",
        memberCount: 2,
      },
    ]);

    // Once explicitly confirmed/allowed, grp-1 is no longer flagged as threatened
    const allowedState = appReducer(parentState, {
      type: "CONFIRM_ALLOW_DELETE_ALL_GROUPS",
      groupIds: ["grp-1"],
    });
    expect(
      computeSelectionSummary(allowedState).threatenedDuplicateGroups,
    ).toEqual([]);
  });

  it("increments folderMapRevision after cleanup succeeds and clears folderMapItemsById on new scan", () => {
    const fmItem = makeItem({
      id: "fm-old",
      path: "C:\\Users\\Demo\\OldFolder",
      displayName: "OldFolder",
      isDirectory: true,
      sizeBytes: 10_000_000,
      category: "folderMap",
      safetyLevel: "checkFirst",
    });

    let state = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: makeSampleScanResult(),
    });
    expect(state.folderMapRevision).toBe(0);

    state = appReducer(state, {
      type: "REGISTER_FOLDER_MAP_ITEMS",
      items: [fmItem],
    });
    state = appReducer(state, { type: "TOGGLE_SELECT", itemId: "fm-old" });
    expect(state.folderMapItemsById["fm-old"]).toBeDefined();

    // Failed/skipped cleanup with 0 succeeded does NOT bump revision
    const zeroCleaned = appReducer(state, {
      type: "CLEANUP_COMPLETED",
      attemptedIds: ["fm-old"],
      result: {
        mode: "recycleBin",
        succeededCount: 0,
        reclaimedBytes: 0,
        timestampUnixSec: 1_700_000_600,
        skippedItems: [
          {
            path: fmItem.path,
            displayName: fmItem.displayName,
            sizeBytes: fmItem.sizeBytes,
            reasonCode: "fileInUse",
            userMessage: "Sedang dipakai.",
          },
        ],
      },
    });
    expect(zeroCleaned.folderMapRevision).toBe(0);

    // Cleanup with succeededCount > 0 bumps revision and prunes deleted item
    const cleaned = appReducer(state, {
      type: "CLEANUP_COMPLETED",
      attemptedIds: ["fm-old"],
      result: {
        mode: "recycleBin",
        succeededCount: 1,
        reclaimedBytes: 10_000_000,
        timestampUnixSec: 1_700_000_700,
        skippedItems: [],
      },
    });
    expect(cleaned.folderMapRevision).toBe(1);
    expect(cleaned.folderMapItemsById["fm-old"]).toBeUndefined();
    expect(cleaned.selectedIds).not.toContain("fm-old");

    // Re-register and run a new scan -> folderMapItemsById resets
    const withMore = appReducer(cleaned, {
      type: "REGISTER_FOLDER_MAP_ITEMS",
      items: [fmItem],
    });
    const startedNext = appReducer(withMore, {
      type: "SCAN_STARTED",
      scanId: "scan-test-2",
      mode: "quick",
    });
    const nextScan = appReducer(startedNext, {
      type: "SCAN_COMPLETED",
      payload: {
        ...makeSampleScanResult(),
        scanId: "scan-test-2",
      },
    });
    expect(nextScan.folderMapItemsById).toEqual({});
  });

  it("keeps nested children when their parent directory is skipped during cleanup", () => {
    const parentDir = makeItem({
      id: "fm-parent",
      path: "C:\\Users\\Demo\\Projects\\MyApp",
      displayName: "MyApp",
      parentDir: "C:\\Users\\Demo\\Projects",
      isDirectory: true,
      sizeBytes: 500_000_000,
      category: "folderMap",
      safetyLevel: "checkFirst",
    });
    const childDist = makeItem({
      id: "fm-child-dist",
      path: "C:\\Users\\Demo\\Projects\\MyApp\\dist",
      displayName: "dist",
      parentDir: "C:\\Users\\Demo\\Projects\\MyApp",
      isDirectory: true,
      sizeBytes: 120_000_000,
      category: "folderMap",
      safetyLevel: "checkFirst",
    });
    const childFile = makeItem({
      id: "junk-child-file",
      path: "C:\\Users\\Demo\\Projects\\MyApp\\dist\\temp.log",
      displayName: "temp.log",
      parentDir: "C:\\Users\\Demo\\Projects\\MyApp\\dist",
      isDirectory: false,
      sizeBytes: 2_000_000,
      category: "junk",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
    });
    const siblingTemp = makeItem({
      id: "junk-sibling",
      path: "C:\\Users\\Demo\\AppData\\Local\\Temp\\done.tmp",
      displayName: "done.tmp",
      parentDir: "C:\\Users\\Demo\\AppData\\Local\\Temp",
      isDirectory: false,
      sizeBytes: 5_000_000,
      category: "junk",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
    });

    const base = makeSampleScanResult();
    let state = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: {
        ...base,
        junkItems: [...base.junkItems, childFile, siblingTemp],
      },
    });
    state = appReducer(state, {
      type: "CLEAR_CATEGORY_SELECTION",
      category: "junk",
    });
    state = appReducer(state, {
      type: "REGISTER_FOLDER_MAP_ITEMS",
      items: [parentDir, childDist],
    });
    state = appReducer(state, { type: "TOGGLE_SELECT", itemId: "fm-parent" });
    state = appReducer(state, {
      type: "TOGGLE_SELECT",
      itemId: "fm-child-dist",
    });
    state = appReducer(state, {
      type: "TOGGLE_SELECT",
      itemId: "junk-child-file",
    });
    state = appReducer(state, {
      type: "TOGGLE_SELECT",
      itemId: "junk-sibling",
    });

    // Partial failure: parent skipped (fileInUse), sibling succeeded
    const partial = appReducer(state, {
      type: "CLEANUP_COMPLETED",
      attemptedIds: [
        "fm-parent",
        "fm-child-dist",
        "junk-child-file",
        "junk-sibling",
      ],
      result: {
        mode: "recycleBin",
        succeededCount: 1,
        reclaimedBytes: 5_000_000,
        timestampUnixSec: 1_700_000_800,
        skippedItems: [
          {
            path: parentDir.path,
            displayName: parentDir.displayName,
            sizeBytes: parentDir.sizeBytes,
            reasonCode: "fileInUse",
            userMessage: "Folder sedang dipakai aplikasi lain.",
          },
        ],
      },
    });

    expect(partial.folderMapItemsById["fm-parent"]).toBeDefined();
    expect(partial.folderMapItemsById["fm-child-dist"]).toBeDefined();
    expect(
      partial.scanResult?.junkItems.some((i) => i.id === "junk-child-file"),
    ).toBe(true);
    expect(
      partial.scanResult?.junkItems.some((i) => i.id === "junk-sibling"),
    ).toBe(false);
    expect(partial.selectedIds).toContain("fm-parent");
    expect(partial.selectedIds).toContain("fm-child-dist");
    expect(partial.selectedIds).toContain("junk-child-file");
    expect(partial.selectedIds).not.toContain("junk-sibling");
    expect(partial.folderMapRevision).toBe(1);

    // Total failure (succeededCount === 0): nothing pruned, revision unchanged
    const zeroResult = appReducer(state, {
      type: "CLEANUP_COMPLETED",
      attemptedIds: ["fm-parent", "fm-child-dist", "junk-child-file"],
      result: {
        mode: "recycleBin",
        succeededCount: 0,
        reclaimedBytes: 0,
        timestampUnixSec: 1_700_000_900,
        skippedItems: [
          {
            path: parentDir.path,
            displayName: parentDir.displayName,
            sizeBytes: parentDir.sizeBytes,
            reasonCode: "uacCancelled",
            userMessage: "Dibatalkan pengguna.",
          },
        ],
      },
    });

    expect(zeroResult.folderMapItemsById["fm-parent"]).toBeDefined();
    expect(zeroResult.folderMapItemsById["fm-child-dist"]).toBeDefined();
    expect(
      zeroResult.scanResult?.junkItems.some((i) => i.id === "junk-child-file"),
    ).toBe(true);
    expect(zeroResult.selectedIds).toContain("fm-parent");
    expect(zeroResult.selectedIds).toContain("fm-child-dist");
    expect(zeroResult.selectedIds).toContain("junk-child-file");
    expect(zeroResult.folderMapRevision).toBe(0);
  });

  it("prunes unselected cross-tab descendants and recomputes totalSafeReclaimableBytes when deleting a folderMap directory", () => {
    const parentDir = makeItem({
      id: "fm-old-project",
      path: "C:\\Users\\Demo\\OldProject",
      displayName: "OldProject",
      parentDir: "C:\\Users\\Demo",
      isDirectory: true,
      sizeBytes: 300_000_000,
      category: "folderMap",
      safetyLevel: "checkFirst",
    });
    const descendantJunk = makeItem({
      id: "junk-in-old",
      path: "C:\\Users\\Demo\\OldProject\\cache\\temp.tmp",
      displayName: "temp.tmp",
      parentDir: "C:\\Users\\Demo\\OldProject\\cache",
      isDirectory: false,
      sizeBytes: 15_000_000,
      category: "junk",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
    });
    const survivingJunk = makeItem({
      id: "junk-survive",
      path: "C:\\Users\\Demo\\AppData\\Local\\Temp\\keep.tmp",
      displayName: "keep.tmp",
      parentDir: "C:\\Users\\Demo\\AppData\\Local\\Temp",
      isDirectory: false,
      sizeBytes: 5_000_000,
      category: "junk",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
    });
    const descendantLarge = makeItem({
      id: "large-in-old",
      path: "C:\\Users\\Demo\\OldProject\\build\\archive.zip",
      displayName: "archive.zip",
      parentDir: "C:\\Users\\Demo\\OldProject\\build",
      isDirectory: false,
      sizeBytes: 120_000_000,
      category: "largeAndApps",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
    });
    const survivingLarge = makeItem({
      id: "large-survive",
      path: "C:\\Users\\Demo\\Videos\\clip.mp4",
      displayName: "clip.mp4",
      parentDir: "C:\\Users\\Demo\\Videos",
      isDirectory: false,
      sizeBytes: 40_000_000,
      category: "largeAndApps",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
    });
    const dupInOld = makeItem({
      id: "dup-in-old",
      path: "C:\\Users\\Demo\\OldProject\\assets\\logo.png",
      displayName: "logo.png",
      parentDir: "C:\\Users\\Demo\\OldProject\\assets",
      isDirectory: false,
      sizeBytes: 10_000_000,
      category: "duplicate",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
    });
    const dupOutside = makeItem({
      id: "dup-outside",
      path: "C:\\Users\\Demo\\Pictures\\logo.png",
      displayName: "logo.png",
      parentDir: "C:\\Users\\Demo\\Pictures",
      isDirectory: false,
      sizeBytes: 10_000_000,
      category: "duplicate",
      safetyLevel: "checkFirst",
      defaultChecked: false,
    });
    // Group with 3 members where 1 copy is inside OldProject and 2 survive outside.
    const dup3InOld = makeItem({
      id: "dup3-in-old",
      path: "C:\\Users\\Demo\\OldProject\\docs\\spec.pdf",
      displayName: "spec.pdf",
      parentDir: "C:\\Users\\Demo\\OldProject\\docs",
      isDirectory: false,
      sizeBytes: 8_000_000,
      category: "duplicate",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
    });
    const dup3Orig = makeItem({
      id: "dup3-orig",
      path: "C:\\Users\\Demo\\Documents\\spec.pdf",
      displayName: "spec.pdf",
      parentDir: "C:\\Users\\Demo\\Documents",
      isDirectory: false,
      sizeBytes: 8_000_000,
      category: "duplicate",
      safetyLevel: "checkFirst",
      defaultChecked: false,
    });
    const dup3Extra = makeItem({
      id: "dup3-extra",
      path: "C:\\Users\\Demo\\Downloads\\spec (1).pdf",
      displayName: "spec (1).pdf",
      parentDir: "C:\\Users\\Demo\\Downloads",
      isDirectory: false,
      sizeBytes: 8_000_000,
      category: "duplicate",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
    });

    const scanResult: ScanResultPayload = {
      scanId: "scan-ghost-prune",
      mode: "customFolder",
      durationMs: 100,
      junkItems: [descendantJunk, survivingJunk],
      largeAndAppItems: [descendantLarge, survivingLarge],
      duplicateGroups: [
        {
          groupId: "grp-2",
          contentHash: "hash-2",
          fileSizeBytes: 10_000_000,
          reclaimableBytes: 10_000_000,
          keptItemId: "dup-outside",
          members: [dupOutside, dupInOld],
        },
        {
          groupId: "grp-3",
          contentHash: "hash-3",
          fileSizeBytes: 8_000_000,
          reclaimableBytes: 16_000_000,
          keptItemId: "dup3-orig",
          members: [dup3Orig, dup3InOld, dup3Extra],
        },
      ],
      totalSafeReclaimableBytes: 206_000_000,
    };

    let state = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: scanResult,
    });
    state = appReducer(state, {
      type: "REGISTER_FOLDER_MAP_ITEMS",
      items: [parentDir],
    });
    state = appReducer(state, {
      type: "TOGGLE_SELECT",
      itemId: "fm-old-project",
    });
    state = appReducer(state, {
      type: "FOCUS_ITEM",
      itemId: "junk-in-old",
    });

    const cleaned = appReducer(state, {
      type: "CLEANUP_COMPLETED",
      attemptedIds: ["fm-old-project"],
      result: {
        mode: "recycleBin",
        succeededCount: 1,
        reclaimedBytes: 300_000_000,
        timestampUnixSec: 1_700_001_000,
        skippedItems: [],
      },
    });

    // All unselected descendants under OldProject are pruned across tabs.
    expect(cleaned.scanResult?.junkItems.map((i) => i.id)).toEqual([
      "junk-survive",
    ]);
    expect(cleaned.scanResult?.largeAndAppItems.map((i) => i.id)).toEqual([
      "large-survive",
    ]);
    expect(cleaned.scanResult?.duplicateGroups.map((g) => g.groupId)).toEqual([
      "grp-3",
    ]);
    expect(
      cleaned.scanResult?.duplicateGroups[0]?.members.map((m) => m.id),
    ).toEqual(["dup3-orig", "dup3-extra"]);
    expect(cleaned.scanResult?.duplicateGroups[0]?.reclaimableBytes).toBe(
      8_000_000,
    );
    // Focus pointing at pruned descendant is cleared cleanly.
    expect(cleaned.focusedItemId).toBeNull();
    // Safe reclaimable = survivingJunk (5M) + survivingLarge (40M) + dup3Extra (8M) = 53M.
    expect(cleaned.scanResult?.totalSafeReclaimableBytes).toBe(53_000_000);
  });

  it("prunes excluded paths and descendants across tabs without touching sibling prefixes", () => {
    const skripsiFile = makeItem({
      id: "large-skripsi",
      path: "C:\\Users\\Demo\\Skripsi\\draft.docx",
      displayName: "draft.docx",
      parentDir: "C:\\Users\\Demo\\Skripsi",
      isDirectory: false,
      sizeBytes: 15_000_000,
      category: "largeAndApps",
      safetyLevel: "checkFirst",
    });
    const siblingFile = makeItem({
      id: "large-sibling",
      path: "C:\\Users\\Demo\\SkripsiFinal\\final.docx",
      displayName: "final.docx",
      parentDir: "C:\\Users\\Demo\\SkripsiFinal",
      isDirectory: false,
      sizeBytes: 25_000_000,
      category: "largeAndApps",
      safetyLevel: "checkFirst",
    });
    const junkInSkripsi = makeItem({
      id: "junk-skripsi",
      path: "C:\\Users\\Demo\\Skripsi\\cache.tmp",
      displayName: "cache.tmp",
      parentDir: "C:\\Users\\Demo\\Skripsi",
      isDirectory: false,
      sizeBytes: 2_000_000,
      category: "junk",
      safetyLevel: "safeToDelete",
    });

    const scanResult: ScanResultPayload = {
      scanId: "scan-excl-ui",
      mode: "customFolder",
      durationMs: 12,
      junkItems: [junkInSkripsi],
      duplicateGroups: [],
      largeAndAppItems: [skripsiFile, siblingFile],
      totalSafeReclaimableBytes: 2_000_000,
    };

    let state = appReducer(INITIAL_APP_STATE, {
      type: "SCAN_COMPLETED",
      payload: scanResult,
    });
    state = appReducer(state, {
      type: "TOGGLE_SELECT",
      itemId: "junk-skripsi",
    });
    state = appReducer(state, {
      type: "FOCUS_ITEM",
      itemId: "large-skripsi",
    });

    const after = appReducer(state, {
      type: "EXCLUDE_PATH_FROM_ACTIVE_SCAN",
      path: "C:\\Users\\Demo\\Skripsi",
    });

    expect(after.scanResult?.junkItems).toHaveLength(0);
    expect(after.scanResult?.largeAndAppItems.map((i) => i.id)).toEqual([
      "large-sibling",
    ]);
    expect(after.selectedIds).toEqual([]);
    expect(after.focusedItemId).toBeNull();
    expect(after.folderMapRevision).toBe(1);
    expect(after.scanResult?.totalSafeReclaimableBytes).toBe(0);
  });
});
