import type { FolderMapEntry } from "../ipc/types";

export interface TreemapTileRect {
  key: string;
  entry: FolderMapEntry | null;
  label: string;
  sizeBytes: number;
  sharePercent: number;
  isOthersBucket: boolean;
  othersCount: number;
  x: number;
  y: number;
  width: number;
  height: number;
  toneIndex: number;
}

interface LayoutRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

interface BucketItem {
  key: string;
  entry: FolderMapEntry | null;
  label: string;
  sizeBytes: number;
  sharePercent: number;
  area: number;
  isOthersBucket: boolean;
  othersCount: number;
  toneIndex: number;
}

const CANVAS_SPAN = 100;
const CANVAS_AREA = CANVAS_SPAN * CANVAS_SPAN;
const MIN_SPAN_EPS = 1e-7;

function worstAspectRatio(row: BucketItem[], shortSide: number): number {
  if (row.length === 0 || shortSide <= 0) {
    return Infinity;
  }

  let sumArea = 0;
  let maxArea = 0;
  let minArea = Infinity;

  for (const item of row) {
    sumArea += item.area;
    if (item.area > maxArea) {
      maxArea = item.area;
    }
    if (item.area < minArea) {
      minArea = item.area;
    }
  }

  if (sumArea <= 0 || minArea <= 0) {
    return Infinity;
  }

  const w2 = shortSide * shortSide;
  const s2 = sumArea * sumArea;
  return Math.max((w2 * maxArea) / s2, s2 / (w2 * minArea));
}

function clampStripSpan(
  rawSpan: number,
  availableSpan: number,
  remainingCount: number,
): number {
  if (remainingCount <= 0) {
    return availableSpan;
  }
  const minRemain = Math.min(availableSpan * 0.5, MIN_SPAN_EPS * remainingCount);
  const maxSpan = Math.max(0, availableSpan - minRemain);
  const minSpan = Math.min(MIN_SPAN_EPS, maxSpan);
  return Math.min(Math.max(minSpan, rawSpan), maxSpan);
}

function computeRowItemSpan(
  itemArea: number,
  rowArea: number,
  stripLength: number,
  availableLength: number,
  remainingInRow: number,
): number {
  if (remainingInRow === 0) {
    return availableLength;
  }
  const rawSpan =
    rowArea > 0
      ? (itemArea / rowArea) * stripLength
      : availableLength / (remainingInRow + 1);
  const minRemain = Math.min(availableLength * 0.5, MIN_SPAN_EPS * remainingInRow);
  const maxSpan = Math.max(0, availableLength - minRemain);
  const minSpan = Math.min(MIN_SPAN_EPS, maxSpan);
  return Math.min(Math.max(minSpan, rawSpan), maxSpan);
}

function toTileRect(
  item: BucketItem,
  x: number,
  y: number,
  width: number,
  height: number,
): TreemapTileRect {
  return {
    key: item.key,
    entry: item.entry,
    label: item.label,
    sizeBytes: item.sizeBytes,
    sharePercent: item.sharePercent,
    isOthersBucket: item.isOthersBucket,
    othersCount: item.othersCount,
    x,
    y,
    width,
    height,
    toneIndex: item.toneIndex,
  };
}

function layoutRow(
  row: BucketItem[],
  rect: LayoutRect,
  remainingCount: number,
  output: TreemapTileRect[],
): LayoutRect {
  const rowArea = row.reduce((sum, item) => sum + item.area, 0);
  const horizontalSplit = rect.width >= rect.height;

  if (horizontalSplit) {
    const rawW = rect.height > 0 ? rowArea / rect.height : 0;
    const stripW = clampStripSpan(rawW, rect.width, remainingCount);
    const endY = rect.y + rect.height;
    let curY = rect.y;

    for (let k = 0; k < row.length; k += 1) {
      const item = row[k];
      const availH = Math.max(0, endY - curY);
      const itemH = computeRowItemSpan(
        item.area,
        rowArea,
        rect.height,
        availH,
        row.length - 1 - k,
      );
      output.push(toTileRect(item, rect.x, curY, stripW, itemH));
      curY += itemH;
    }

    return {
      x: rect.x + stripW,
      y: rect.y,
      width: Math.max(0, rect.width - stripW),
      height: rect.height,
    };
  }

  const rawH = rect.width > 0 ? rowArea / rect.width : 0;
  const stripH = clampStripSpan(rawH, rect.height, remainingCount);
  const endX = rect.x + rect.width;
  let curX = rect.x;

  for (let k = 0; k < row.length; k += 1) {
    const item = row[k];
    const availW = Math.max(0, endX - curX);
    const itemW = computeRowItemSpan(
      item.area,
      rowArea,
      rect.width,
      availW,
      row.length - 1 - k,
    );
    output.push(toTileRect(item, curX, rect.y, itemW, stripH));
    curX += itemW;
  }

  return {
    x: rect.x,
    y: rect.y + stripH,
    width: rect.width,
    height: Math.max(0, rect.height - stripH),
  };
}

/**
 * Computes a Bruls-Huizing-van Wijk squarified treemap layout in [0, 100] x [0, 100] percentage coordinates.
 * Caps primary tiles to `maxPrimaryTiles` and aggregates remaining entries into one synthetic "Lainnya" bucket.
 */
export function computeSquarifiedTreemap(
  entries: FolderMapEntry[],
  maxPrimaryTiles = 12,
): TreemapTileRect[] {
  const positiveEntries = entries.filter(
    (entry) => Number.isFinite(entry.item.sizeBytes) && entry.item.sizeBytes > 0,
  );
  if (positiveEntries.length === 0) {
    return [];
  }

  const sorted = [...positiveEntries].sort(
    (a, b) => b.item.sizeBytes - a.item.sizeBytes,
  );

  const cap = Number.isFinite(maxPrimaryTiles)
    ? Math.max(0, Math.floor(maxPrimaryTiles))
    : 12;
  const primary = sorted.slice(0, cap);
  const remaining = sorted.slice(cap);

  const totalBytes = sorted.reduce((sum, e) => sum + e.item.sizeBytes, 0);
  if (!Number.isFinite(totalBytes) || totalBytes <= 0) {
    return [];
  }

  const buckets: BucketItem[] = primary.map((entry, idx) => {
    const sizeBytes = entry.item.sizeBytes;
    const ratio = sizeBytes / totalBytes;
    return {
      key: entry.nodeId || entry.item.id,
      entry,
      label: entry.item.displayName,
      sizeBytes,
      sharePercent: ratio * 100,
      area: ratio * CANVAS_AREA,
      isOthersBucket: false,
      othersCount: 0,
      toneIndex: idx % 10,
    };
  });

  if (remaining.length > 0) {
    const othersBytes = remaining.reduce((sum, e) => sum + e.item.sizeBytes, 0);
    const ratio = othersBytes / totalBytes;
    buckets.push({
      key: "__others__",
      entry: null,
      label: `Lainnya (${remaining.length} item)`,
      sizeBytes: othersBytes,
      sharePercent: ratio * 100,
      area: ratio * CANVAS_AREA,
      isOthersBucket: true,
      othersCount: remaining.length,
      toneIndex: primary.length % 10,
    });
  }

  const result: TreemapTileRect[] = [];
  let rect: LayoutRect = { x: 0, y: 0, width: CANVAS_SPAN, height: CANVAS_SPAN };
  let row: BucketItem[] = [];
  let index = 0;

  while (index < buckets.length) {
    const candidate = buckets[index];
    const shortSide = Math.min(rect.width, rect.height);

    if (row.length === 0) {
      row.push(candidate);
      index += 1;
      continue;
    }

    const currentWorst = worstAspectRatio(row, shortSide);
    const nextRow = [...row, candidate];
    const nextWorst = worstAspectRatio(nextRow, shortSide);

    if (nextWorst <= currentWorst) {
      row = nextRow;
      index += 1;
    } else {
      rect = layoutRow(row, rect, buckets.length - index, result);
      row = [];
    }
  }

  if (row.length > 0) {
    layoutRow(row, rect, 0, result);
  }

  return result;
}
