import { type KeyboardEvent, useMemo } from "react";

import type { FolderMapEntry } from "../../ipc/types";
import { formatBytes, formatSafetyLabel } from "../../utils/format";
import {
  computeSquarifiedTreemap,
  type TreemapTileRect,
} from "../../utils/treemap";
import {
  ChevronRightIcon,
  FileEntryIcon,
  FolderEntryIcon,
  SafetyStatusIcon,
} from "../icons/LegaEuyIcons";

export interface TreemapPanelProps {
  entries: FolderMapEntry[];
  focusedItemId: string | null;
  isCollapsed: boolean;
  onToggleCollapse: () => void;
  onFocusEntry: (entry: FolderMapEntry) => void;
  onDrillDown: (entry: FolderMapEntry) => void;
  onFocusOthers: () => void;
}

type TileDensity = "hero" | "medium" | "compact" | "tiny";

function formatTilePercent(sharePercent: number): string {
  if (!Number.isFinite(sharePercent) || sharePercent <= 0) {
    return "0%";
  }
  if (sharePercent < 1) {
    return `${sharePercent.toFixed(1)}%`;
  }
  return `${Math.round(sharePercent)}%`;
}

function getTileDensity(tile: TreemapTileRect): TileDensity {
  if (tile.width < 8 || tile.height < 18) {
    return "tiny";
  }
  if (tile.width >= 30 && tile.height >= 46) {
    return "hero";
  }
  if (tile.width >= 16 && tile.height >= 36) {
    return "medium";
  }
  return "compact";
}

function buildTileAriaLabel(tile: TreemapTileRect): string {
  if (tile.isOthersBucket || !tile.entry) {
    return `Lainnya, ${tile.othersCount} item, ${formatBytes(tile.sizeBytes)}, ${formatTilePercent(tile.sharePercent)}`;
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
        <div className="treemap-panel__heading-group">
          <h2 className="section-heading treemap-panel__title">
            Peta Visual Folder
          </h2>
          <p className="treemap-panel__hint">
            Klik kotak untuk detail di panel kanan. Klik dua kali folder untuk
            membuka isinya.
          </p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm treemap-panel__toggle"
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
          <>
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
                const density = getTileDensity(tile);
                const ariaLabel = buildTileAriaLabel(tile);
                const isContainsLockedOnly =
                  tile.entry?.item.explanation.ruleCode ===
                    "SR-TREE-CONTAINS-LOCKED" ||
                  (tile.entry?.containsLockedDescendant === true &&
                    tile.entry?.item.safetyLevel === "locked" &&
                    !tile.entry.item.explanation.ruleCode.startsWith("SR-SYS-") &&
                    !tile.entry.item.explanation.ruleCode.startsWith("SR-APP-"));

                const safetyModifier =
                  tile.entry?.item.safetyLevel === "locked" &&
                  !isContainsLockedOnly
                    ? tile.toneIndex % 2 === 1
                      ? "treemap-tile--locked treemap-tile--locked-alt"
                      : "treemap-tile--locked"
                    : tile.entry?.item.safetyLevel === "safeToDelete"
                      ? "treemap-tile--safe"
                      : tile.entry?.item.safetyLevel === "checkFirst"
                        ? "treemap-tile--check"
                        : "";

                const safetyLabel = tile.entry
                  ? formatSafetyLabel(
                      tile.entry.item.safetyLevel,
                      tile.entry.item.explanation.ruleCode,
                    )
                  : "";

                const className = [
                  "treemap-tile",
                  `treemap-tile--${density}`,
                  tile.isOthersBucket
                    ? "treemap-tile--others"
                    : `treemap-tile--tone-${tile.toneIndex}`,
                  safetyModifier,
                  isContainsLockedOnly ? "treemap-tile--contains-locked" : "",
                  tile.entry?.hasChildren ? "treemap-tile--drillable" : "",
                  isFocused ? "treemap-tile--focused" : "",
                ]
                  .filter(Boolean)
                  .join(" ");

                const isDir = tile.entry?.item.isDirectory ?? false;

                return (
                  <div
                    key={tile.key}
                    className="treemap-slot"
                    style={{
                      position: "absolute",
                      left: `${tile.x}%`,
                      top: `${tile.y}%`,
                      width: `${tile.width}%`,
                      height: `${tile.height}%`,
                    }}
                  >
                    <button
                      type="button"
                      className={className}
                      aria-label={ariaLabel}
                      aria-pressed={tile.isOthersBucket ? undefined : isFocused}
                      title={ariaLabel}
                      onClick={() => handleTileClick(tile)}
                      onDoubleClick={() => handleTileDoubleClick(tile)}
                      onKeyDown={(event) => handleTileKeyDown(event, tile)}
                    >
                      {density === "hero" ? (
                        <>
                          <div className="treemap-tile__top">
                            <span className="treemap-tile__name-wrap">
                              {tile.entry ? (
                                isDir ? (
                                  <FolderEntryIcon
                                    size={15}
                                    className="treemap-tile__icon"
                                  />
                                ) : (
                                  <FileEntryIcon
                                    size={15}
                                    className="treemap-tile__icon"
                                  />
                                )
                              ) : null}
                              <span className="treemap-tile__label">
                                {tile.label}
                              </span>
                            </span>
                            {tile.entry?.hasChildren ? (
                              <ChevronRightIcon
                                size={14}
                                className="treemap-tile__chevron"
                              />
                            ) : null}
                          </div>

                          <div className="treemap-tile__hero-metric">
                            <span className="treemap-tile__size-hero num-tabular">
                              {formatBytes(tile.sizeBytes)}
                            </span>
                            <span className="treemap-tile__pct-pill num-tabular">
                              {formatTilePercent(tile.sharePercent)}
                            </span>
                          </div>

                          <div className="treemap-tile__footer">
                            {tile.entry ? (
                              <span
                                className={`treemap-tile__status ${
                                  isContainsLockedOnly
                                    ? "treemap-tile__status--contains-locked"
                                    : tile.entry.item.safetyLevel === "locked"
                                      ? "treemap-tile__status--locked"
                                      : tile.entry.item.safetyLevel ===
                                          "safeToDelete"
                                        ? "treemap-tile__status--safe"
                                        : "treemap-tile__status--check"
                                }`}
                              >
                                <SafetyStatusIcon
                                  level={tile.entry.item.safetyLevel}
                                  size={12}
                                />
                                <span>{safetyLabel}</span>
                              </span>
                            ) : null}
                            {tile.entry?.hasChildren ? (
                              <span className="treemap-tile__drill-cue">
                                Klik 2x buka
                              </span>
                            ) : null}
                          </div>
                        </>
                      ) : density === "medium" ? (
                        <>
                          <div className="treemap-tile__top">
                            <span className="treemap-tile__name-wrap">
                              {tile.entry ? (
                                isDir ? (
                                  <FolderEntryIcon
                                    size={13}
                                    className="treemap-tile__icon"
                                  />
                                ) : (
                                  <FileEntryIcon
                                    size={13}
                                    className="treemap-tile__icon"
                                  />
                                )
                              ) : null}
                              <span className="treemap-tile__label">
                                {tile.label}
                              </span>
                            </span>
                            {tile.entry?.hasChildren ? (
                              <ChevronRightIcon
                                size={12}
                                className="treemap-tile__chevron"
                              />
                            ) : null}
                          </div>
                          <span className="treemap-tile__meta num-tabular">
                            {formatBytes(tile.sizeBytes)} ·{" "}
                            {formatTilePercent(tile.sharePercent)}
                          </span>
                          {tile.entry ? (
                            <span
                              className={`treemap-tile__status ${
                                isContainsLockedOnly
                                  ? "treemap-tile__status--contains-locked"
                                  : tile.entry.item.safetyLevel === "locked"
                                    ? "treemap-tile__status--locked"
                                    : tile.entry.item.safetyLevel ===
                                        "safeToDelete"
                                      ? "treemap-tile__status--safe"
                                      : "treemap-tile__status--check"
                              }`}
                            >
                              <SafetyStatusIcon
                                level={tile.entry.item.safetyLevel}
                                size={11}
                              />
                              <span>{safetyLabel}</span>
                            </span>
                          ) : null}
                        </>
                      ) : density === "compact" ? (
                        <>
                          <div className="treemap-tile__top">
                            <span className="treemap-tile__label">
                              {tile.label}
                            </span>
                            {tile.entry && tile.width >= 14 ? (
                              <span
                                className="treemap-tile__compact-icon"
                                aria-hidden="true"
                              >
                                <SafetyStatusIcon
                                  level={tile.entry.item.safetyLevel}
                                  size={12}
                                />
                              </span>
                            ) : null}
                          </div>
                          <span className="treemap-tile__meta num-tabular">
                            {tile.width >= 16
                              ? `${formatBytes(tile.sizeBytes)} · ${formatTilePercent(tile.sharePercent)}`
                              : formatBytes(tile.sizeBytes)}
                          </span>
                        </>
                      ) : null}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="treemap-legend" aria-label="Keterangan status peta">
              <span className="treemap-legend__item">
                <span className="treemap-tile__status treemap-tile__status--safe treemap-legend__pill">
                  <SafetyStatusIcon level="safeToDelete" size={11} />
                  <span>Aman Dihapus</span>
                </span>
              </span>
              <span className="treemap-legend__item">
                <span className="treemap-tile__status treemap-tile__status--check treemap-legend__pill">
                  <SafetyStatusIcon level="checkFirst" size={11} />
                  <span>Cek Dulu</span>
                </span>
              </span>
              <span className="treemap-legend__item">
                <span className="treemap-tile__status treemap-tile__status--contains-locked treemap-legend__pill">
                  <SafetyStatusIcon level="locked" size={11} />
                  <span>Berisi Terkunci / Sistem</span>
                </span>
              </span>
              <span className="treemap-legend__note">
                Warna kotak membedakan tiap folder.
              </span>
            </div>
          </>
        )
      ) : null}
    </section>
  );
}
