import { describe, expect, it } from "vitest";

import type { FolderMapEntry, SafetyLevel } from "../ipc/types";
import { computeSquarifiedTreemap, type TreemapTileRect } from "./treemap";

function makeEntry(
  id: string,
  sizeBytes: number,
  safetyLevel: SafetyLevel = "checkFirst",
  hasChildren = true,
): FolderMapEntry {
  return {
    item: {
      id,
      path: `C:\\Test\\${id}`,
      displayName: id,
      parentDir: "C:\\Test",
      isDirectory: hasChildren,
      sizeBytes,
      modifiedUnixSec: 1_700_000_000,
      category: "folderMap",
      safetyLevel,
      explanation: {
        headline: "Folder uji",
        detail: "Detail folder uji",
        ruleCode: "SR-MAP-FOLDER",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
      defaultChecked: false,
    },
    nodeId: `node-${id}`,
    hasChildren,
    itemCount: 1,
    sharePercent: 0,
    containsLockedDescendant: false,
    isDevArtifact: false,
    isSyntheticSummary: false,
  };
}

function assertNonOverlappingAndBounded(tiles: TreemapTileRect[]) {
  const EPS = 1e-6;
  for (const tile of tiles) {
    expect(Number.isFinite(tile.x)).toBe(true);
    expect(Number.isFinite(tile.y)).toBe(true);
    expect(Number.isFinite(tile.width)).toBe(true);
    expect(Number.isFinite(tile.height)).toBe(true);
    expect(Number.isFinite(tile.sharePercent)).toBe(true);

    expect(tile.width).toBeGreaterThan(0);
    expect(tile.height).toBeGreaterThan(0);
    expect(tile.x).toBeGreaterThanOrEqual(-EPS);
    expect(tile.y).toBeGreaterThanOrEqual(-EPS);
    expect(tile.x + tile.width).toBeLessThanOrEqual(100.01);
    expect(tile.y + tile.height).toBeLessThanOrEqual(100.01);
  }

  for (let i = 0; i < tiles.length; i += 1) {
    for (let j = i + 1; j < tiles.length; j += 1) {
      const a = tiles[i];
      const b = tiles[j];
      const overlapX =
        Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
      const overlapY =
        Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
      expect(overlapX > EPS && overlapY > EPS).toBe(false);
    }
  }
}

describe("computeSquarifiedTreemap", () => {
  it("returns_empty_for_no_positive_entries", () => {
    expect(computeSquarifiedTreemap([])).toEqual([]);
    expect(
      computeSquarifiedTreemap([
        makeEntry("zero", 0),
        makeEntry("neg", -512),
      ]),
    ).toEqual([]);
  });

  it("caps_visible_tiles_to_12_plus_others_bucket", () => {
    const entries = Array.from({ length: 20 }, (_, idx) =>
      makeEntry(`folder-${idx + 1}`, (idx + 1) * 1024),
    );

    const tiles = computeSquarifiedTreemap(entries);
    expect(tiles).toHaveLength(13);

    const primaryTiles = tiles.filter((t) => !t.isOthersBucket);
    const othersTiles = tiles.filter((t) => t.isOthersBucket);

    expect(primaryTiles).toHaveLength(12);
    expect(othersTiles).toHaveLength(1);

    // Primary tiles are sorted descending by sizeBytes (folder-20 down to folder-9)
    for (let i = 1; i < primaryTiles.length; i += 1) {
      expect(primaryTiles[i - 1].sizeBytes).toBeGreaterThanOrEqual(
        primaryTiles[i].sizeBytes,
      );
    }
    expect(primaryTiles[0].label).toBe("folder-20");
    expect(primaryTiles[11].label).toBe("folder-9");

    const others = othersTiles[0];
    expect(others.entry).toBeNull();
    expect(others.key).toBe("__others__");
    expect(others.label).toBe("Lainnya (8 item)");
    expect(others.othersCount).toBe(8);
    // Sum of folder-1..folder-8 = (1+2+3+4+5+6+7+8) * 1024 = 36 * 1024
    expect(others.sizeBytes).toBe(36 * 1024);

    const totalArea = tiles.reduce((sum, t) => sum + t.width * t.height, 0);
    expect(totalArea).toBeCloseTo(10_000, 2);

    const totalShare = tiles.reduce((sum, t) => sum + t.sharePercent, 0);
    expect(totalShare).toBeCloseTo(100, 2);

    assertNonOverlappingAndBounded(tiles);
  });

  it("handles_extreme_skew_without_nan_or_out_of_bounds", () => {
    const entries = [
      makeEntry("huge", 10_000_000_000),
      ...Array.from({ length: 11 }, (_, idx) =>
        makeEntry(`tiny-${idx + 1}`, 1_024),
      ),
    ];

    const tiles = computeSquarifiedTreemap(entries);
    expect(tiles).toHaveLength(12);
    assertNonOverlappingAndBounded(tiles);
  });

  it("does_not_create_others_bucket_when_entries_fit_within_limit", () => {
    const entries = [
      makeEntry("a", 500),
      makeEntry("b", 300),
      makeEntry("c", 200),
    ];

    const tiles = computeSquarifiedTreemap(entries, 12);
    expect(tiles).toHaveLength(3);
    expect(tiles.every((t) => !t.isOthersBucket)).toBe(true);
    assertNonOverlappingAndBounded(tiles);
  });
});
