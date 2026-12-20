import {
  type KeyboardEvent as ReactKeyboardEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";

import type {
  FolderBreadcrumb,
  FolderMapEntry,
  FolderNodeSummary,
} from "../../ipc/types";
import {
  isPathStrictlyUnderWindowsDir,
  useAppStore,
} from "../../state/appStore";
import { formatBytes, matchesSearchQuery } from "../../utils/format";
import {
  ArrowUpIcon,
  ChevronRightIcon,
  FileEntryIcon,
  FolderEntryIcon,
} from "../icons/LegaEuyIcons";
import { SafetyBadge } from "../shared/SafetyBadge";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { TreemapPanel } from "./TreemapPanel";

type FolderSortMode = "sizeDesc" | "nameAsc";

const PAGE_LIMIT = 200;
const DISPLAY_ROW_STEP = 15;
const OTHERS_TARGET_INDEX = 12;

function getNarrowViewportInitial(): boolean {
  if (
    typeof window === "undefined" ||
    typeof window.matchMedia !== "function"
  ) {
    return false;
  }
  return window.matchMedia("(max-width: 719px)").matches;
}

function formatSharePercent(sharePercent: number): string {
  if (!Number.isFinite(sharePercent) || sharePercent <= 0) {
    return "0%";
  }
  if (sharePercent < 1) {
    return `${sharePercent.toFixed(1)}%`;
  }
  return `${Math.round(sharePercent)}%`;
}

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  const tag = target.tagName.toLowerCase();
  return (
    tag === "input" ||
    tag === "textarea" ||
    tag === "select" ||
    target.isContentEditable
  );
}

export interface FolderMapViewProps {
  onOpenTargetPicker?: () => void;
}

export function FolderMapView({ onOpenTargetPicker }: FolderMapViewProps) {
  const {
    state,
    selectedIdSet,
    selectionSummary,
    startScan,
    focusItem,
    toggleSelectItem,
    registerFolderMapItems,
    getFolderChildren,
  } = useAppStore();

  const scanId = state.scanResult?.scanId ?? null;
  const folderMapRoot = state.scanResult?.folderMapRoot ?? null;
  const rootNodeId = folderMapRoot?.rootNodeId ?? null;

  const [currentNodeId, setCurrentNodeId] = useState<string | null>(rootNodeId);
  const [currentNode, setCurrentNode] = useState<FolderNodeSummary | null>(
    null,
  );
  const [breadcrumbs, setBreadcrumbs] = useState<FolderBreadcrumb[]>([]);
  const [loadedChildren, setLoadedChildren] = useState<FolderMapEntry[]>([]);
  const [totalChildrenCount, setTotalChildrenCount] = useState(0);
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingMore, setIsLoadingMore] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<FolderSortMode>("sizeDesc");
  const [visibleRowLimit, setVisibleRowLimit] = useState<number>(DISPLAY_ROW_STEP);
  const [isTreemapCollapsed, setIsTreemapCollapsed] = useState<boolean>(
    getNarrowViewportInitial,
  );

  const requestSeqRef = useRef(0);
  const breadcrumbsRef = useRef<FolderBreadcrumb[]>([]);
  const lastRevisionRef = useRef(state.folderMapRevision);
  const lastScanRootKeyRef = useRef<string | null>(null);
  const rowButtonRefs = useRef<Map<string, HTMLButtonElement>>(new Map());
  const pendingFocusIndexRef = useRef<number | null>(null);

  useEffect(() => {
    breadcrumbsRef.current = breadcrumbs;
  }, [breadcrumbs]);

  // Auto-collapse treemap when crossing narrow viewport breakpoint (< 720px)
  useEffect(() => {
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function"
    ) {
      return undefined;
    }
    const mediaQuery = window.matchMedia("(max-width: 719px)");
    const handleChange = (event: MediaQueryListEvent) => {
      setIsTreemapCollapsed(event.matches);
    };

    if (typeof mediaQuery.addEventListener === "function") {
      mediaQuery.addEventListener("change", handleChange);
      return () => mediaQuery.removeEventListener("change", handleChange);
    }
    mediaQuery.addListener(handleChange);
    return () => mediaQuery.removeListener(handleChange);
  }, []);

  const loadFolderNode = useCallback(
    async (
      targetNodeId: string,
      options?: {
        offset?: number;
        append?: boolean;
        allowParentFallback?: boolean;
      },
    ) => {
      if (!scanId || !rootNodeId) {
        return;
      }

      const append = options?.append ?? false;
      const offset = options?.offset ?? 0;
      const allowParentFallback = options?.allowParentFallback ?? false;
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;

      if (append) {
        setIsLoadingMore(true);
      } else {
        setIsLoading(true);
        setIsLoadingMore(false);
        setErrorMessage(null);
        pendingFocusIndexRef.current = null;
      }

      try {
        const payload = await getFolderChildren({
          scanId,
          nodeId: targetNodeId,
          offset,
          limit: PAGE_LIMIT,
        });

        if (seq !== requestSeqRef.current) {
          return;
        }

        setCurrentNodeId(payload.currentNode.nodeId);
        setCurrentNode(payload.currentNode);
        setBreadcrumbs(payload.breadcrumbs);
        setTotalChildrenCount(payload.totalChildrenCount);
        setErrorMessage(null);
        setLoadedChildren((prev) =>
          append ? [...prev, ...payload.children] : payload.children,
        );
        if (append) {
          setVisibleRowLimit((prev) => prev + DISPLAY_ROW_STEP);
        } else {
          setVisibleRowLimit(DISPLAY_ROW_STEP);
        }
        registerFolderMapItems(payload.children.map((entry) => entry.item));
      } catch (error) {
        if (seq !== requestSeqRef.current) {
          return;
        }

        if (allowParentFallback && !append) {
          const fallbackIds = [
            ...breadcrumbsRef.current
              .map((crumb) => crumb.nodeId)
              .filter((id) => id !== targetNodeId)
              .reverse(),
            rootNodeId,
          ];
          const uniqueFallbackIds = Array.from(new Set(fallbackIds)).filter(
            (id) => id !== targetNodeId,
          );

          for (const fallbackId of uniqueFallbackIds) {
            try {
              const fallbackPayload = await getFolderChildren({
                scanId,
                nodeId: fallbackId,
                offset: 0,
                limit: PAGE_LIMIT,
              });
              if (seq !== requestSeqRef.current) {
                return;
              }
              setCurrentNodeId(fallbackPayload.currentNode.nodeId);
              setCurrentNode(fallbackPayload.currentNode);
              setBreadcrumbs(fallbackPayload.breadcrumbs);
              setTotalChildrenCount(fallbackPayload.totalChildrenCount);
              setLoadedChildren(fallbackPayload.children);
              setErrorMessage(null);
              registerFolderMapItems(
                fallbackPayload.children.map((entry) => entry.item),
              );
              return;
            } catch {
              if (seq !== requestSeqRef.current) {
                return;
              }
            }
          }
        }

        setErrorMessage(
          error instanceof Error
            ? error.message
            : "Gagal memuat daftar isi folder dari pemindai.",
        );
      } finally {
        if (seq === requestSeqRef.current) {
          if (append) {
            setIsLoadingMore(false);
          } else {
            setIsLoading(false);
            setIsLoadingMore(false);
          }
        }
      }
    },
    [getFolderChildren, registerFolderMapItems, rootNodeId, scanId],
  );

  // Initial load whenever scanId or rootNodeId changes
  useEffect(() => {
    if (!scanId || !rootNodeId) {
      lastScanRootKeyRef.current = null;
      return;
    }
    const scanRootKey = `${scanId}::${rootNodeId}`;
    if (lastScanRootKeyRef.current === scanRootKey) {
      return;
    }
    lastScanRootKeyRef.current = scanRootKey;
    lastRevisionRef.current = state.folderMapRevision;
    setCurrentNodeId(rootNodeId);
    setBreadcrumbs([]);
    setLoadedChildren([]);
    setTotalChildrenCount(0);
    setErrorMessage(null);
    void loadFolderNode(rootNodeId, { offset: 0, append: false });
  }, [loadFolderNode, rootNodeId, scanId, state.folderMapRevision]);

  // Reload active folder automatically after cleanup succeeds
  useEffect(() => {
    if (state.folderMapRevision === lastRevisionRef.current) {
      return;
    }
    lastRevisionRef.current = state.folderMapRevision;
    if (!scanId || !rootNodeId) {
      return;
    }
    const targetId = currentNodeId ?? rootNodeId;
    void loadFolderNode(targetId, {
      offset: 0,
      append: false,
      allowParentFallback: true,
    });
  }, [currentNodeId, loadFolderNode, rootNodeId, scanId, state.folderMapRevision]);

  const canGoUp = breadcrumbs.length > 1;

  const handleGoUp = useCallback(() => {
    if (breadcrumbs.length <= 1) {
      return;
    }
    const parentCrumb = breadcrumbs[breadcrumbs.length - 2];
    if (parentCrumb) {
      void loadFolderNode(parentCrumb.nodeId, { offset: 0, append: false });
    }
  }, [breadcrumbs, loadFolderNode]);

  // Backspace shortcut to go up one folder level (ignored when typing in inputs)
  useEffect(() => {
    if (!canGoUp) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        event.key !== "Backspace" ||
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isEditableElement(event.target)
      ) {
        return;
      }
      event.preventDefault();
      handleGoUp();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [canGoUp, handleGoUp]);

  const selectedDirItems = useMemo(
    () => selectionSummary.selectedItems.filter((item) => item.isDirectory),
    [selectionSummary.selectedItems],
  );

  const visibleEntries = useMemo(() => {
    const filtered = loadedChildren.filter((entry) =>
      matchesSearchQuery(entry.item, state.searchQuery),
    );
    if (sortMode === "nameAsc") {
      return [...filtered].sort((a, b) =>
        a.item.displayName.localeCompare(b.item.displayName, "id-ID"),
      );
    }
    return [...filtered].sort((a, b) => b.item.sizeBytes - a.item.sizeBytes);
  }, [loadedChildren, sortMode, state.searchQuery]);

  const isSearching = state.searchQuery.trim().length > 0;

  const displayedEntries = useMemo(
    () => (isSearching ? visibleEntries : visibleEntries.slice(0, visibleRowLimit)),
    [isSearching, visibleEntries, visibleRowLimit],
  );

  const hasHiddenLoadedRows =
    !isSearching && visibleEntries.length > visibleRowLimit;

  const focusLedgerEntryAtIndex = useCallback(
    (index: number): boolean => {
      const targetEntry = visibleEntries[index];
      if (!targetEntry) {
        return false;
      }
      if (!isSearching && index >= visibleRowLimit) {
        setVisibleRowLimit(index + 1);
      }
      focusItem(targetEntry.item.id);
      const rowButton = rowButtonRefs.current.get(targetEntry.item.id);
      if (rowButton) {
        rowButton.focus();
        if (typeof rowButton.scrollIntoView === "function") {
          rowButton.scrollIntoView({ block: "center" });
        }
      }
      return true;
    },
    [focusItem, isSearching, visibleEntries, visibleRowLimit],
  );

  useEffect(() => {
    if (
      pendingFocusIndexRef.current === null ||
      isLoadingMore ||
      sortMode !== "sizeDesc"
    ) {
      return;
    }
    const targetIdx = pendingFocusIndexRef.current;
    if (visibleEntries[targetIdx]) {
      pendingFocusIndexRef.current = null;
      focusLedgerEntryAtIndex(targetIdx);
    } else if (loadedChildren.length >= totalChildrenCount) {
      pendingFocusIndexRef.current = null;
    }
  }, [
    focusLedgerEntryAtIndex,
    isLoadingMore,
    loadedChildren.length,
    sortMode,
    totalChildrenCount,
    visibleEntries,
  ]);

  const handleLoadMore = useCallback(() => {
    if (!currentNodeId || isLoadingMore) {
      return;
    }
    if (loadedChildren.length >= totalChildrenCount) {
      return;
    }
    void loadFolderNode(currentNodeId, {
      offset: loadedChildren.length,
      append: true,
    });
  }, [
    currentNodeId,
    isLoadingMore,
    loadFolderNode,
    loadedChildren.length,
    totalChildrenCount,
  ]);

  const handleFocusOthers = useCallback(() => {
    if (sortMode !== "sizeDesc") {
      pendingFocusIndexRef.current = OTHERS_TARGET_INDEX;
      setSortMode("sizeDesc");
      if (
        loadedChildren.length <= OTHERS_TARGET_INDEX &&
        loadedChildren.length < totalChildrenCount
      ) {
        handleLoadMore();
      }
      return;
    }
    if (focusLedgerEntryAtIndex(OTHERS_TARGET_INDEX)) {
      return;
    }
    if (loadedChildren.length < totalChildrenCount) {
      pendingFocusIndexRef.current = OTHERS_TARGET_INDEX;
      handleLoadMore();
    }
  }, [
    focusLedgerEntryAtIndex,
    handleLoadMore,
    loadedChildren.length,
    sortMode,
    totalChildrenCount,
  ]);

  const handleDrillDown = useCallback(
    (entry: FolderMapEntry) => {
      if (!entry.hasChildren) {
        return;
      }
      void loadFolderNode(entry.nodeId, { offset: 0, append: false });
    },
    [loadFolderNode],
  );

  const handleRowKeyDown = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    entry: FolderMapEntry,
  ) => {
    if (event.key === "Enter" && entry.hasChildren) {
      event.preventDefault();
      handleDrillDown(entry);
    }
  };

  if (!state.scanResult) {
    if (state.scanStatus === "scanning") {
      return (
        <div className="workspace-stack">
          <ScanActivityPanel />
        </div>
      );
    }
    return (
      <section className="surface-card empty-state-card">
        <h2 className="empty-state-card__title">Belum ada peta folder aktif</h2>
        <p className="empty-state-card__body">
          Jalankan Scan Cepat untuk memetakan folder pengguna atau pilih drive
          penuh agar seluruh pemakaian ruang terlihat dalam satu peta visual.
        </p>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void startScan("quick")}
          >
            Jalankan Scan Cepat
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onOpenTargetPicker?.()}
          >
            Pilih Drive / Folder
          </button>
        </div>
      </section>
    );
  }

  if (!folderMapRoot) {
    return (
      <section className="surface-card empty-state-card">
        <h2 className="empty-state-card__title">
          Data peta folder tidak tersedia pada pemindaian ini
        </h2>
        <p className="empty-state-card__body">
          Jalankan pemindaian ulang untuk membangun pohon ukuran folder dan
          menjelajahi isi penyimpanan secara visual.
        </p>
        <div className="action-row">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void startScan("quick")}
          >
            Jalankan Scan Cepat
          </button>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onOpenTargetPicker?.()}
          >
            Pindai Drive Penuh
          </button>
        </div>
      </section>
    );
  }

  const totalSizeBytes = currentNode?.sizeBytes ?? folderMapRoot.totalBytes;
  const hasMorePages = loadedChildren.length < totalChildrenCount;
  const canCollapseRows =
    !isSearching &&
    visibleRowLimit > DISPLAY_ROW_STEP &&
    visibleEntries.length > DISPLAY_ROW_STEP;
  const showPaginationBar =
    hasHiddenLoadedRows || hasMorePages || canCollapseRows;

  return (
    <div className="ledger-view-layout folder-map-view">
      <section className="surface-card folder-map-toolbar">
        <div className="folder-map-toolbar__nav-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm folder-map-up-btn"
            disabled={!canGoUp || isLoading}
            onClick={handleGoUp}
          >
            <ArrowUpIcon size={14} />
            <span>Naik 1 Level</span>
          </button>

          <nav
            className="well-box folder-map-breadcrumbs"
            aria-label="Navigasi lokasi folder"
          >
            <ol className="folder-map-breadcrumbs__list">
              {breadcrumbs.length === 0 ? (
                <li className="folder-map-breadcrumbs__item">
                  <span
                    className="folder-map-breadcrumbs__current"
                    aria-current="page"
                  >
                    {folderMapRoot.rootLabel}
                  </span>
                </li>
              ) : (
                breadcrumbs.map((crumb, index) => {
                  const isCurrent = index === breadcrumbs.length - 1;
                  return (
                    <li
                      key={crumb.nodeId}
                      className="folder-map-breadcrumbs__item"
                    >
                      {index > 0 ? (
                        <ChevronRightIcon
                          size={12}
                          className="folder-map-breadcrumbs__sep"
                        />
                      ) : null}
                      {isCurrent ? (
                        <span
                          className="folder-map-breadcrumbs__current"
                          aria-current="page"
                          title={crumb.path}
                        >
                          {crumb.label}
                        </span>
                      ) : (
                        <button
                          type="button"
                          className="folder-map-breadcrumbs__btn"
                          title={crumb.path}
                          onClick={() =>
                            void loadFolderNode(crumb.nodeId, {
                              offset: 0,
                              append: false,
                            })
                          }
                        >
                          {crumb.label}
                        </button>
                      )}
                    </li>
                  );
                })
              )}
            </ol>
          </nav>
        </div>

        <div className="folder-map-toolbar__meta-row">
          <div className="folder-map-toolbar__summary">
            <span className="view-toolbar__title num-tabular">
              {formatBytes(totalSizeBytes)}
            </span>
            <span className="view-toolbar__sub num-tabular">
              {totalChildrenCount.toLocaleString("id-ID")} entri di folder ini
              {folderMapRoot.isVirtualQuickRoot
                ? " (cakupan Scan Cepat)"
                : ""}
            </span>
          </div>

          <div className="ledger-toolbar-controls">
            <label className="sort-control" htmlFor="folder-map-sort-select">
              <span className="sort-control__label">Urutkan</span>
              <select
                id="folder-map-sort-select"
                className="sort-select"
                value={sortMode}
                onChange={(event) =>
                  setSortMode(event.target.value as FolderSortMode)
                }
              >
                <option value="sizeDesc">Terbesar</option>
                <option value="nameAsc">Nama (A-Z)</option>
              </select>
            </label>

            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => onOpenTargetPicker?.()}
            >
              Pindai Drive Penuh
            </button>
          </div>
        </div>
      </section>

      {errorMessage ? (
        <div
          className="modal-alert modal-alert--danger folder-map-error"
          role="alert"
        >
          <span>{errorMessage}</span>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() =>
              void loadFolderNode(currentNodeId ?? rootNodeId ?? "", {
                offset: 0,
                append: false,
              })
            }
          >
            Muat Ulang
          </button>
        </div>
      ) : null}

      <TreemapPanel
        entries={visibleEntries}
        focusedItemId={state.focusedItemId}
        isCollapsed={isTreemapCollapsed}
        onToggleCollapse={() => setIsTreemapCollapsed((prev) => !prev)}
        onFocusEntry={(entry) => focusItem(entry.item.id)}
        onDrillDown={handleDrillDown}
        onFocusOthers={handleFocusOthers}
      />

      <section
        className="ledger-sheet folder-map-ledger"
        aria-label="Daftar isi folder"
      >
        <div className="ledger-head folder-map-ledger__head" aria-hidden="true">
          <span>Pilih</span>
          <span>Nama & Jenis</span>
          <span>Porsi</span>
          <span>Keamanan</span>
          <span className="ledger-head__size">Ukuran</span>
          <span className="folder-map-ledger__nav-head">Buka</span>
        </div>

        <div className="folder-map-ledger__scroll">
          {isLoading && loadedChildren.length === 0 ? (
            <div className="folder-map-ledger__state" role="status">
              Memuat struktur folder...
            </div>
          ) : visibleEntries.length === 0 ? (
            <div className="folder-map-ledger__state">
              <p className="empty-state-card__title">
                {state.searchQuery
                  ? "Tidak ada item yang cocok dengan pencarian"
                  : "Folder ini tidak memiliki item untuk ditampilkan"}
              </p>
              <p className="empty-state-card__body">
                {state.searchQuery
                  ? "Hapus atau ubah kata kunci pencarian di bar atas untuk melihat isi folder lainnya."
                  : "Coba kembali ke folder induk atau pilih drive lain untuk dipindai."}
              </p>
            </div>
          ) : (
            <ul className="finding-list">
              {displayedEntries.map((entry) => {
                const { item } = entry;
                const isFocused = state.focusedItemId === item.id;
                const isChecked = selectedIdSet.has(item.id);
                const isCoveredByParent =
                  selectionSummary.nestedCoveredItemIds.has(item.id) ||
                  selectedDirItems.some(
                    (dir) =>
                      dir.id !== item.id &&
                      isPathStrictlyUnderWindowsDir(item.path, dir.path),
                  );
                const isLockedItem = item.safetyLevel === "locked";
                const isDisabled =
                  isLockedItem ||
                  entry.containsLockedDescendant ||
                  entry.isSyntheticSummary ||
                  isCoveredByParent;
                const shareClamped = Math.min(
                  100,
                  Math.max(0, Number.isFinite(entry.sharePercent) ? entry.sharePercent : 0),
                );
                const showItemCount = entry.hasChildren || entry.itemCount > 1;

                return (
                  <li
                    key={item.id}
                    className={`finding-row folder-map-row${isFocused ? " finding-row--focused" : ""}`}
                  >
                    <label
                      className={`sr-checkbox-hit${isDisabled ? " sr-checkbox-hit--disabled" : ""}`}
                      title={
                        isCoveredByParent
                          ? "Termasuk di folder terpilih"
                          : entry.containsLockedDescendant
                            ? "Berisi item terkunci di dalamnya"
                            : isLockedItem
                              ? "Item dikunci demi keamanan sistem"
                              : entry.isSyntheticSummary
                                ? "Ringkasan agregat hanya baca"
                                : `Pilih ${item.displayName}`
                      }
                    >
                      <input
                        type="checkbox"
                        className="sr-checkbox"
                        aria-label={`Pilih ${item.displayName}`}
                        checked={isChecked && !isCoveredByParent}
                        disabled={isDisabled}
                        onChange={() => {
                          if (!isDisabled) {
                            toggleSelectItem(item.id);
                          }
                        }}
                      />
                    </label>

                    <button
                      ref={(el) => {
                        if (el) {
                          rowButtonRefs.current.set(item.id, el);
                        } else {
                          rowButtonRefs.current.delete(item.id);
                        }
                      }}
                      type="button"
                      className="finding-row__select-btn folder-map-row__main"
                      aria-pressed={isFocused}
                      onClick={() => focusItem(item.id)}
                      onDoubleClick={() => handleDrillDown(entry)}
                      onKeyDown={(event) => handleRowKeyDown(event, entry)}
                    >
                      <span className="folder-map-row__title-line">
                        {item.isDirectory || entry.hasChildren ? (
                          <FolderEntryIcon className="folder-map-row__icon folder-map-row__icon--dir" />
                        ) : (
                          <FileEntryIcon className="folder-map-row__icon" />
                        )}
                        <span className="finding-row__name">
                          {item.displayName}
                        </span>
                        {entry.isDevArtifact ? (
                          <span className="folder-map-chip">
                            Folder Proyek/Dev
                          </span>
                        ) : null}
                        {isCoveredByParent ? (
                          <span className="folder-map-chip folder-map-chip--covered">
                            Termasuk di folder terpilih
                          </span>
                        ) : null}
                      </span>
                      <span className="finding-row__path num-tabular">
                        {showItemCount
                          ? `${entry.itemCount.toLocaleString("id-ID")} item`
                          : entry.containsLockedDescendant
                            ? "Mengandung item terkunci"
                            : item.parentDir}
                        {showItemCount && entry.containsLockedDescendant
                          ? " | Mengandung item terkunci"
                          : ""}
                      </span>
                    </button>

                    <div className="folder-map-share">
                      <div
                        className="well-box folder-map-share__track"
                        aria-hidden="true"
                      >
                        <div
                          className="folder-map-share__fill"
                          style={{ width: `${shareClamped}%` }}
                        />
                      </div>
                      <span className="folder-map-share__text num-tabular">
                        {formatSharePercent(entry.sharePercent)}
                      </span>
                    </div>

                    <div className="folder-map-row__badge">
                      <SafetyBadge
                        level={item.safetyLevel}
                        ruleCode={item.explanation.ruleCode}
                      />
                    </div>

                    <span className="finding-row__size num-tabular">
                      {formatBytes(item.sizeBytes)}
                    </span>

                    <div className="folder-map-row__nav">
                      {entry.hasChildren ? (
                        <button
                          type="button"
                          className="btn btn-ghost folder-map-enter-btn"
                          aria-label={`Masuk ke folder ${item.displayName}`}
                          title={`Masuk ke folder ${item.displayName}`}
                          onClick={() => handleDrillDown(entry)}
                        >
                          <ChevronRightIcon size={16} />
                        </button>
                      ) : null}
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        {showPaginationBar ? (
          <div className="pagination-bar folder-map-pagination">
            <span className="pagination-bar__info num-tabular">
              Menampilkan {displayedEntries.length.toLocaleString("id-ID")} dari{" "}
              {Math.max(totalChildrenCount, visibleEntries.length).toLocaleString(
                "id-ID",
              )}{" "}
              entri
            </span>
            <div className="action-row">
              {canCollapseRows ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setVisibleRowLimit(DISPLAY_ROW_STEP)}
                >
                  Ringkas ke {DISPLAY_ROW_STEP}
                </button>
              ) : null}
              {hasHiddenLoadedRows ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() =>
                    setVisibleRowLimit((prev) => prev + DISPLAY_ROW_STEP)
                  }
                >
                  Tampilkan {DISPLAY_ROW_STEP} lagi
                </button>
              ) : hasMorePages ? (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  disabled={isLoadingMore}
                  onClick={handleLoadMore}
                >
                  {isLoadingMore ? "Memuat..." : "Muat lebih banyak"}
                </button>
              ) : null}
            </div>
          </div>
        ) : null}
      </section>
    </div>
  );
}
