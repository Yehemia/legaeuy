import { type KeyboardEvent, useMemo } from "react";

import type { FolderMapEntry } from "../../ipc/types";
import { formatBytes, formatSafetyLabel } from "../../utils/format";
import { computeSquarifiedTreemap, type TreemapTileRect } from "../../utils/treemap";

export interface TreemapPanelProps {
  entries: FolderMapEntry[];
  focusedItemId: string | null;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onFocusEntry: (entry: FolderMapEntry) => void;
  onDrillDown: (entry: FolderMapEntry) => void;
  onFocusOthers: () => void;
}

function formatTilePercent(sharePercent: number): string {
  if (!Number.isFinite(sharePercent) || sharePercent <= 0) {
    return "0%";
  }
  if (sharePercent < 1) {
    return `${sharePercent.toFixed(1)}%`;
  }
  return `${Math.round(sharePercent)}%`;
}

function buildTileAriaLabel(tile: TreemapTileRect): string {
  if (tile.isOthersBucket || !tile.entry) {
    return `Lainnya, ${tile.othersCount} item, ${formatBytes(tile.sizeBytes)}`;
  }

  const safetyLabel = formatSafetyLabel(
    tile.entry.item.safetyLevel,
    tile.entry.item.explanation.ruleCode,
  );
  return `${tile.label}, ${formatBytes(tile.sizeBytes)}, ${formatTilePercent(tile.sharePercent)}, ${safetyLabel}`;
}

export function TreemapPanel({
  entries,
  focusedItemId,
  isCollapsed,
  onToggleCollapse,
  onFocusEntry,
  onDrillDown,
  onFocusOthers,
}: TreemapPanelProps) {
  const tiles = useMemo(() => computeSquarifiedTreemap(entries), [entries]);

  const handleTileClick = (tile: TreemapTileRect) => {
    if (tile.isOthersBucket || !tile.entry) {
      onFocusOthers();
      return;
    }
    onFocusEntry(tile.entry);
  };

  const handleTileDoubleClick = (tile: TreemapTileRect) => {
    if (tile.entry?.hasChildren) {
      onDrillDown(tile.entry);
    }
  };

  const handleTileKeyDown = (
    event: KeyboardEvent<HTMLButtonElement>,
    tile: TreemapTileRect,
  ) => {
    if (event.key === "Enter" && tile.entry?.hasChildren) {
      event.preventDefault();
      onDrillDown(tile.entry);
    }
  };

  return (
    <section
      className="surface-card treemap-panel"
      aria-label="Peta Visual Folder"
    >
      <div className="treemap-panel__header">
        <h2 className="section-heading treemap-panel__title">
          Peta Visual Folder
        </h2>
        <button
          type="button"
          className="btn btn-secondary treemap-panel__toggle"
          aria-expanded={!isCollapsed}
          onClick={onToggleCollapse}
        >
          {isCollapsed ? "Tampilkan Peta" : "Sembunyikan Peta"}
        </button>
      </div>

      {!isCollapsed ? (
        tiles.length === 0 ? (
          <p className="treemap-panel__empty">
            Belum ada item berukuran positif untuk ditampilkan di peta visual.
          </p>
        ) : (
          <div
            className="treemap-canvas"
            role="group"
            aria-label="Proporsi ukuran folder dan berkas"
            style={{ position: "relative" }}
          >
            {tiles.map((tile) => {
              const isFocused =
                !tile.isOthersBucket &&
                tile.entry !== null &&
                tile.entry.item.id === focusedItemId;
              const showLabel = tile.width >= 8 && tile.height >= 18;
              const showSecondary = !(tile.width < 14 || tile.height < 28);
              const ariaLabel = buildTileAriaLabel(tile);

              const safetyModifier =
                tile.entry?.item.safetyLevel === "locked"
                  ? "treemap-tile--locked"
                  : tile.entry?.item.safetyLevel === "safeToDelete"
                    ? "treemap-tile--safe"
                    : tile.entry?.item.safetyLevel === "checkFirst"
                      ? "treemap-tile--check"
                      : "";

              const className = [
                "treemap-tile",
                tile.isOthersBucket
                  ? "treemap-tile--others"
                  : `treemap-tile--tone-${tile.toneIndex}`,
                safetyModifier,
                tile.entry?.containsLockedDescendant
                  ? "treemap-tile--contains-locked"
                  : "",
                tile.entry?.hasChildren ? "treemap-tile--drillable" : "",
                isFocused ? "treemap-tile--focused" : "",
              ]
                .filter(Boolean)
                .join(" ");

              return (
                <button
                  key={tile.key}
                  type="button"
                  className={className}
                  aria-label={ariaLabel}
                  aria-pressed={isFocused}
                  title={ariaLabel}
                  style={{
                    position: "absolute",
                    left: `${tile.x}%`,
                    top: `${tile.y}%`,
                    width: `${tile.width}%`,
                    height: `${tile.height}%`,
                  }}
                  onClick={() => handleTileClick(tile)}
                  onDoubleClick={() => handleTileDoubleClick(tile)}
                  onKeyDown={(event) => handleTileKeyDown(event, tile)}
                >
                  {showLabel ? (
                    <span className="treemap-tile__label">{tile.label}</span>
                  ) : null}
                  {showSecondary ? (
                    <span className="treemap-tile__meta num-tabular">
                      {formatBytes(tile.sizeBytes)} (
                      {formatTilePercent(tile.sharePercent)})
                    </span>
                  ) : null}
                  {showSecondary && tile.entry ? (
                    <span className="treemap-tile__badge">
                      {formatSafetyLabel(
                        tile.entry.item.safetyLevel,
                        tile.entry.item.explanation.ruleCode,
                      )}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        )
      ) : null}
    </section>
  );
}
