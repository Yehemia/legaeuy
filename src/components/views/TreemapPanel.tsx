import { type KeyboardEvent, useMemo } from "react";

import { useI18n } from "../../i18n";
import type { FolderMapEntry, LanguageMode } from "../../ipc/types";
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

function buildTileAriaLabel(
  tile: TreemapTileRect,
  lang: LanguageMode,
  displayLabel: string,
): string {
  if (tile.isOthersBucket || !tile.entry) {
    const othersWord = lang === "id" ? "Lainnya" : "Others";
    return `${othersWord}, ${tile.othersCount} item, ${formatBytes(tile.sizeBytes, lang)}, ${formatTilePercent(tile.sharePercent)}`;
  }

  const safetyLabel = formatSafetyLabel(
    tile.entry.item.safetyLevel,
    tile.entry.item.explanation.ruleCode,
    lang,
  );
  return `${displayLabel}, ${formatBytes(tile.sizeBytes, lang)}, ${formatTilePercent(tile.sharePercent)}, ${safetyLabel}`;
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
  const { lang, t, localizeFolderNodeLabel } = useI18n();
  const isId = lang === "id";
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
      aria-label={t.folderMap.treemapTitle}
    >
      <div className="treemap-panel__header">
        <div className="treemap-panel__heading-group">
          <h2 className="section-heading treemap-panel__title">
            {t.folderMap.treemapTitle}
          </h2>
          <p className="treemap-panel__hint">{t.folderMap.treemapHint}</p>
        </div>
        <button
          type="button"
          className="btn btn-secondary btn-sm treemap-panel__toggle"
          aria-expanded={!isCollapsed}
          onClick={onToggleCollapse}
        >
          {isCollapsed ? t.folderMap.treemapShow : t.folderMap.treemapHide}
        </button>
      </div>

      {!isCollapsed ? (
        tiles.length === 0 ? (
          <p className="treemap-panel__empty">{t.folderMap.emptyFolder}</p>
        ) : (
          <>
            <div
              className="treemap-canvas"
              role="group"
              aria-label={t.folderMap.treemapTitle}
              style={{ position: "relative" }}
            >
              {tiles.map((tile) => {
                const isFocused =
                  !tile.isOthersBucket &&
                  tile.entry !== null &&
                  tile.entry.item.id === focusedItemId;
                const density = getTileDensity(tile);
                const displayLabel = tile.isOthersBucket
                  ? t.folderMap.treemapOthersLabel(tile.othersCount)
                  : localizeFolderNodeLabel(tile.label, {
                      isSyntheticSummary: tile.entry?.isSyntheticSummary,
                    });
                const ariaLabel = buildTileAriaLabel(tile, lang, displayLabel);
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
                      lang,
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
                                {displayLabel}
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
                              {formatBytes(tile.sizeBytes, lang)}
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
                                {t.folderMap.treemapOpenHint}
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
                                {displayLabel}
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
                            {formatBytes(tile.sizeBytes, lang)} ·{" "}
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
                              {displayLabel}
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
                              ? `${formatBytes(tile.sizeBytes, lang)} · ${formatTilePercent(tile.sharePercent)}`
                              : formatBytes(tile.sizeBytes, lang)}
                          </span>
                        </>
                      ) : null}
                    </button>
                  </div>
                );
              })}
            </div>

            <div className="treemap-legend" aria-label={t.folderMap.treemapTitle}>
              <span className="treemap-legend__item">
                <span className="treemap-tile__status treemap-tile__status--safe treemap-legend__pill">
                  <SafetyStatusIcon level="safeToDelete" size={11} />
                  <span>{t.folderMap.treemapLegendSafe}</span>
                </span>
              </span>
              <span className="treemap-legend__item">
                <span className="treemap-tile__status treemap-tile__status--check treemap-legend__pill">
                  <SafetyStatusIcon level="checkFirst" size={11} />
                  <span>{t.safety.labels.checkFirst}</span>
                </span>
              </span>
              <span className="treemap-legend__item">
                <span className="treemap-tile__status treemap-tile__status--contains-locked treemap-legend__pill">
                  <SafetyStatusIcon level="locked" size={11} />
                  <span>
                    {t.folderMap.treemapLegendContainsLocked} /{" "}
                    {t.folderMap.treemapLegendLocked}
                  </span>
                </span>
              </span>
              <span className="treemap-legend__note">
                {isId
                  ? "Warna kotak membedakan tiap folder."
                  : "Tile colors distinguish folders."}
              </span>
            </div>
          </>
        )
      ) : null}
    </section>
  );
}
