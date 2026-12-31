import {
  type KeyboardEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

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
  FolderMapIcon,
  SafetyDrawerIcon,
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
  onInspectEntry?: (entry: FolderMapEntry) => void;
}

type TileDensity = "hero" | "medium" | "compact" | "micro" | "tiny";

interface CanvasDimensions {
  width: number;
  height: number;
}

const DEFAULT_CANVAS_SIZE: CanvasDimensions = { width: 1100, height: 284 };
const SLOT_PADDING_TOTAL_PX = 6;

function formatTilePercent(sharePercent: number): string {
  if (!Number.isFinite(sharePercent) || sharePercent <= 0) {
    return "0%";
  }
  if (sharePercent < 1) {
    return `${sharePercent.toFixed(1)}%`;
  }
  return `${Math.round(sharePercent)}%`;
}

function getTileMetrics(
  tile: TreemapTileRect,
  canvas: CanvasDimensions,
): { density: TileDensity; pxW: number; pxH: number } {
  const pxW = (tile.width / 100) * canvas.width - SLOT_PADDING_TOTAL_PX;
  const pxH = (tile.height / 100) * canvas.height - SLOT_PADDING_TOTAL_PX;

  if (pxW < 84 || pxH < 26) {
    return { density: "tiny", pxW, pxH };
  }
  if (pxW >= 300 && pxH >= 152) {
    return { density: "hero", pxW, pxH };
  }
  if (pxW >= 180 && pxH >= 96) {
    return { density: "medium", pxW, pxH };
  }
  if (pxW >= 104 && pxH >= 52) {
    return { density: "compact", pxW, pxH };
  }
  return { density: "micro", pxW, pxH };
}

function isContainsLockedFolder(entry: FolderMapEntry | null): boolean {
  if (!entry) {
    return false;
  }
  return (
    entry.item.explanation.ruleCode === "SR-TREE-CONTAINS-LOCKED" ||
    (entry.containsLockedDescendant === true &&
      entry.item.safetyLevel === "locked" &&
      !entry.item.explanation.ruleCode.startsWith("SR-SYS-") &&
      !entry.item.explanation.ruleCode.startsWith("SR-APP-"))
  );
}

function getStatusClassName(
  entry: FolderMapEntry,
  containsLockedOnly: boolean,
): string {
  if (containsLockedOnly) {
    return "treemap-tile__status--contains-locked";
  }
  if (entry.item.safetyLevel === "locked") {
    return "treemap-tile__status--locked";
  }
  if (entry.item.safetyLevel === "safeToDelete") {
    return "treemap-tile__status--safe";
  }
  return "treemap-tile__status--check";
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
  onInspectEntry,
}: TreemapPanelProps) {
  const { lang, t, localizeFolderNodeLabel } = useI18n();
  const locale = lang === "id" ? "id-ID" : "en-US";
  const tiles = useMemo(() => computeSquarifiedTreemap(entries), [entries]);
  const canvasInnerRef = useRef<HTMLDivElement | null>(null);
  const [canvasSize, setCanvasSize] =
    useState<CanvasDimensions>(DEFAULT_CANVAS_SIZE);

  useEffect(() => {
    const node = canvasInnerRef.current;
    if (!node || isCollapsed) {
      return undefined;
    }

    const syncSize = () => {
      const nextW = node.clientWidth;
      const nextH = node.clientHeight;
      if (nextW > 0 && nextH > 0) {
        setCanvasSize((prev) =>
          prev.width === nextW && prev.height === nextH
            ? prev
            : { width: nextW, height: nextH },
        );
      }
    };

    syncSize();

    if (typeof ResizeObserver === "function") {
      const observer = new ResizeObserver(() => syncSize());
      observer.observe(node);
      return () => observer.disconnect();
    }

    window.addEventListener("resize", syncSize);
    return () => window.removeEventListener("resize", syncSize);
  }, [isCollapsed, tiles.length]);

  const focusedTile = useMemo(
    () =>
      focusedItemId
        ? tiles.find(
            (tile) =>
              !tile.isOthersBucket &&
              tile.entry !== null &&
              tile.entry.item.id === focusedItemId,
          ) ?? null
        : null,
    [focusedItemId, tiles],
  );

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

  const focusedEntry = focusedTile?.entry ?? null;
  const focusedDisplayName = focusedEntry
    ? localizeFolderNodeLabel(focusedEntry.item.displayName, {
        isSyntheticSummary: focusedEntry.isSyntheticSummary,
      })
    : "";
  const focusedContainsLockedOnly = isContainsLockedFolder(focusedEntry);
  const focusedSafetyLabel = focusedEntry
    ? formatSafetyLabel(
        focusedEntry.item.safetyLevel,
        focusedEntry.item.explanation.ruleCode,
        lang,
      )
    : "";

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
          <FolderMapIcon size={15} />
          <span>
            {isCollapsed ? t.folderMap.treemapShow : t.folderMap.treemapHide}
          </span>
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
            >
              <div className="treemap-canvas__inner" ref={canvasInnerRef}>
                {tiles.map((tile) => {
                  const isFocused =
                    !tile.isOthersBucket &&
                    tile.entry !== null &&
                    tile.entry.item.id === focusedItemId;
                  const { density, pxW } = getTileMetrics(tile, canvasSize);
                  const displayLabel = tile.isOthersBucket
                    ? t.folderMap.treemapOthersLabel(tile.othersCount)
                    : localizeFolderNodeLabel(tile.label, {
                        isSyntheticSummary: tile.entry?.isSyntheticSummary,
                      });
                  const ariaLabel = buildTileAriaLabel(
                    tile,
                    lang,
                    displayLabel,
                  );
                  const containsLockedOnly = isContainsLockedFolder(tile.entry);

                  const safetyModifier =
                    tile.entry?.item.safetyLevel === "locked" &&
                    !containsLockedOnly
                      ? "treemap-tile--locked"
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

                  const toneIndex = tile.toneIndex % 6;
                  const className = [
                    "treemap-tile",
                    `treemap-tile--${density}`,
                    tile.isOthersBucket
                      ? "treemap-tile--others"
                      : `treemap-tile--tone-${toneIndex}`,
                    safetyModifier,
                    containsLockedOnly ? "treemap-tile--contains-locked" : "",
                    tile.entry?.hasChildren ? "treemap-tile--drillable" : "",
                    isFocused ? "treemap-tile--focused" : "",
                  ]
                    .filter(Boolean)
                    .join(" ");

                  const isDir = tile.entry?.item.isDirectory ?? false;
                  const shareWidth = Math.min(
                    100,
                    Math.max(
                      2,
                      Number.isFinite(tile.sharePercent)
                        ? tile.sharePercent
                        : 0,
                    ),
                  );
                  const showItemCount =
                    tile.entry !== null &&
                    (tile.entry.hasChildren || tile.entry.itemCount > 1);
                  const showMediumFullBadge = pxW >= 235;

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
                        aria-pressed={
                          tile.isOthersBucket ? undefined : isFocused
                        }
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
                                  <span
                                    className="treemap-tile__icon-chip"
                                    aria-hidden="true"
                                  >
                                    {isDir ? (
                                      <FolderEntryIcon
                                        size={14}
                                        className="treemap-tile__icon"
                                      />
                                    ) : (
                                      <FileEntryIcon
                                        size={14}
                                        className="treemap-tile__icon"
                                      />
                                    )}
                                  </span>
                                ) : null}
                                <span className="treemap-tile__label">
                                  {displayLabel}
                                </span>
                              </span>
                              <span className="treemap-tile__top-right">
                                <span className="treemap-tile__pct-pill num-tabular">
                                  {formatTilePercent(tile.sharePercent)}
                                </span>
                                {tile.entry?.hasChildren ? (
                                  <ChevronRightIcon
                                    size={14}
                                    className="treemap-tile__chevron"
                                  />
                                ) : null}
                              </span>
                            </div>

                            <div className="treemap-tile__bottom">
                              <div className="treemap-tile__hero-metric">
                                <span className="treemap-tile__size-hero num-tabular">
                                  {formatBytes(tile.sizeBytes, lang)}
                                </span>
                                {showItemCount && tile.entry ? (
                                  <span className="treemap-tile__items-meta num-tabular">
                                    {t.folderMap.itemCountLabel(
                                      tile.entry.itemCount.toLocaleString(
                                        locale,
                                      ),
                                    )}
                                  </span>
                                ) : null}
                              </div>

                              <div
                                className="treemap-tile__bar-track"
                                aria-hidden="true"
                              >
                                <span
                                  className="treemap-tile__bar-fill"
                                  style={{ width: `${shareWidth}%` }}
                                />
                              </div>

                              <div className="treemap-tile__footer">
                                {tile.entry ? (
                                  <span
                                    className={`treemap-tile__status ${getStatusClassName(
                                      tile.entry,
                                      containsLockedOnly,
                                    )}`}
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

                            <div className="treemap-tile__medium-body">
                              <div
                                className="treemap-tile__bar-track treemap-tile__bar-track--sm"
                                aria-hidden="true"
                              >
                                <span
                                  className="treemap-tile__bar-fill"
                                  style={{ width: `${shareWidth}%` }}
                                />
                              </div>

                              <div className="treemap-tile__medium-footer">
                                <div className="treemap-tile__metric-inline num-tabular">
                                  <span className="treemap-tile__size-medium">
                                    {formatBytes(tile.sizeBytes, lang)}
                                  </span>
                                  <span className="treemap-tile__pct-inline">
                                    {formatTilePercent(tile.sharePercent)}
                                  </span>
                                </div>

                                {tile.entry ? (
                                  showMediumFullBadge ? (
                                    <span
                                      className={`treemap-tile__status ${getStatusClassName(
                                        tile.entry,
                                        containsLockedOnly,
                                      )}`}
                                    >
                                      <SafetyStatusIcon
                                        level={tile.entry.item.safetyLevel}
                                        size={11}
                                      />
                                      <span>{safetyLabel}</span>
                                    </span>
                                  ) : (
                                    <span
                                      className="treemap-tile__compact-icon"
                                      aria-hidden="true"
                                    >
                                      <SafetyStatusIcon
                                        level={tile.entry.item.safetyLevel}
                                        size={13}
                                      />
                                    </span>
                                  )
                                ) : null}
                              </div>
                            </div>
                          </>
                        ) : density === "compact" ? (
                          <>
                            <div className="treemap-tile__top">
                              <span className="treemap-tile__label">
                                {displayLabel}
                              </span>
                              {tile.entry && pxW >= 126 ? (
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
                            <div className="treemap-tile__compact-metric num-tabular">
                              <span className="treemap-tile__size-compact">
                                {formatBytes(tile.sizeBytes, lang)}
                              </span>
                              {pxW >= 145 ? (
                                <span className="treemap-tile__pct-inline">
                                  {formatTilePercent(tile.sharePercent)}
                                </span>
                              ) : null}
                            </div>
                          </>
                        ) : density === "micro" ? (
                          <div className="treemap-tile__micro-row">
                            <span className="treemap-tile__label">
                              {displayLabel}
                            </span>
                            {pxW >= 132 ? (
                              <span className="treemap-tile__micro-size num-tabular">
                                {formatBytes(tile.sizeBytes, lang)}
                              </span>
                            ) : null}
                          </div>
                        ) : null}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>

            {focusedTile && focusedEntry ? (
              <div
                className="treemap-selection-bar"
                role="region"
                aria-label={focusedDisplayName}
              >
                <div className="treemap-selection-bar__info">
                  <span
                    className="treemap-selection-bar__icon"
                    aria-hidden="true"
                  >
                    {focusedEntry.item.isDirectory ||
                    focusedEntry.hasChildren ? (
                      <FolderEntryIcon size={15} />
                    ) : (
                      <FileEntryIcon size={15} />
                    )}
                  </span>
                  <div className="treemap-selection-bar__text">
                    <span className="treemap-selection-bar__name">
                      {focusedDisplayName}
                    </span>
                    <span className="treemap-selection-bar__meta num-tabular">
                      {formatBytes(focusedTile.sizeBytes, lang)} ·{" "}
                      {formatTilePercent(focusedTile.sharePercent)}
                    </span>
                  </div>
                  <span
                    className={`treemap-tile__status ${getStatusClassName(
                      focusedEntry,
                      focusedContainsLockedOnly,
                    )}`}
                  >
                    <SafetyStatusIcon
                      level={focusedEntry.item.safetyLevel}
                      size={11}
                    />
                    <span>{focusedSafetyLabel}</span>
                  </span>
                </div>

                <div className="treemap-selection-bar__actions">
                  {focusedEntry.hasChildren ? (
                    <button
                      type="button"
                      className="btn btn-primary btn-sm"
                      onClick={() => onDrillDown(focusedEntry)}
                    >
                      <FolderEntryIcon size={14} />
                      <span>{t.folderMap.treemapOpenFolder}</span>
                    </button>
                  ) : null}
                  {onInspectEntry ? (
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => onInspectEntry(focusedEntry)}
                    >
                      <SafetyDrawerIcon size={14} />
                      <span>{t.folderMap.treemapInspectDetails}</span>
                    </button>
                  ) : null}
                </div>
              </div>
            ) : null}

            <div className="treemap-legend">
              <span className="treemap-legend__item treemap-legend__item--safe">
                <SafetyStatusIcon level="safeToDelete" size={13} />
                <span>{t.folderMap.treemapLegendSafe}</span>
              </span>
              <span className="treemap-legend__item treemap-legend__item--check">
                <SafetyStatusIcon level="checkFirst" size={13} />
                <span>{t.safety.labels.checkFirst}</span>
              </span>
              <span className="treemap-legend__item treemap-legend__item--locked">
                <SafetyStatusIcon level="locked" size={13} />
                <span>
                  {t.folderMap.treemapLegendContainsLocked} /{" "}
                  {t.folderMap.treemapLegendLocked}
                </span>
              </span>
              <span className="treemap-legend__note">
                {t.folderMap.treemapLegendNote}
              </span>
            </div>
          </>
        )
      ) : null}
    </section>
  );
}
