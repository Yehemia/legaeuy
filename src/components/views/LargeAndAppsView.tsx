import { useMemo, useState } from "react";

import { useI18n } from "../../i18n";
import type { SafetyLevel } from "../../ipc/types";
import { useAppStore } from "../../state/appStore";
import { matchesSearchQuery } from "../../utils/format";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { VirtualFileList } from "../shared/VirtualFileList";

type SafetyFilter = "all" | SafetyLevel;
type LargeSortMode = "sizeDesc" | "nameAsc";

export function LargeAndAppsView() {
  const {
    state,
    selectionSummary,
    startScan,
    setSearchQuery,
    selectItemsByIds,
    clearCategorySelection,
  } = useAppStore();
  const { lang, t, formatBytes } = useI18n();
  const isId = lang === "id";
  const locale = isId ? "id-ID" : "en-US";

  const [safetyFilter, setSafetyFilter] = useState<SafetyFilter>("all");
  const [sortMode, setSortMode] = useState<LargeSortMode>("sizeDesc");

  const allItems = state.scanResult?.largeAndAppItems ?? [];

  const searchMatched = useMemo(
    () =>
      allItems.filter((item) =>
        matchesSearchQuery(item, state.searchQuery, lang),
      ),
    [allItems, lang, state.searchQuery],
  );

  const counts = useMemo(
    () => ({
      all: searchMatched.length,
      safeToDelete: searchMatched.filter(
        (i) => i.safetyLevel === "safeToDelete",
      ).length,
      checkFirst: searchMatched.filter((i) => i.safetyLevel === "checkFirst")
        .length,
      locked: searchMatched.filter((i) => i.safetyLevel === "locked").length,
    }),
    [searchMatched],
  );

  const filteredItems = useMemo(() => {
    const filtered = searchMatched.filter((item) => {
      if (safetyFilter !== "all" && item.safetyLevel !== safetyFilter) {
        return false;
      }
      return true;
    });

    if (sortMode === "nameAsc") {
      return [...filtered].sort((a, b) =>
        a.displayName.localeCompare(b.displayName, locale),
      );
    }
    return [...filtered].sort((a, b) => b.sizeBytes - a.sizeBytes);
  }, [locale, safetyFilter, searchMatched, sortMode]);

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
        <h2 className="empty-state-card__title">{t.largeAndApps.title}</h2>
        <p className="empty-state-card__body">
          {t.largeAndApps.emptyNotScanned}
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void startScan("quick")}
        >
          {t.overview.runQuickScan}
        </button>
      </section>
    );
  }

  const filterOptions: Array<{ id: SafetyFilter; label: string; count: number }> =
    [
      { id: "all", label: t.largeAndApps.filterAll, count: counts.all },
      {
        id: "safeToDelete",
        label: t.largeAndApps.filterSafe,
        count: counts.safeToDelete,
      },
      {
        id: "checkFirst",
        label: t.largeAndApps.filterCheck,
        count: counts.checkFirst,
      },
      {
        id: "locked",
        label: t.largeAndApps.filterLocked,
        count: counts.locked,
      },
    ];

  const safeInFilterIds = filteredItems
    .filter((i) => i.safetyLevel === "safeToDelete")
    .map((i) => i.id);
  const totalFilteredBytes = filteredItems.reduce(
    (sum, item) => sum + item.sizeBytes,
    0,
  );
  const isFiltered =
    safetyFilter !== "all" || state.searchQuery.trim().length > 0;

  const handleResetFilters = () => {
    setSafetyFilter("all");
    if (state.searchQuery) {
      setSearchQuery("");
    }
  };

  return (
    <div className="ledger-view-layout">
      <section className="surface-card ledger-control-bar ledger-control-bar--stacked">
        <div className="ledger-control-bar__top">
          <div>
            <p className="view-toolbar__title num-tabular">
              {t.common.items(filteredItems.length)} (
              {formatBytes(totalFilteredBytes)})
            </p>
            <p className="view-toolbar__sub num-tabular">
              {t.junk.selectedInfo(
                selectionSummary.byCategory.largeAndApps.count,
                formatBytes(selectionSummary.byCategory.largeAndApps.bytes),
              )}
            </p>
          </div>

          <div className="action-row">
            {safeInFilterIds.length > 0 ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => selectItemsByIds(safeInFilterIds)}
              >
                {t.largeAndApps.selectSafeOnly} ({safeInFilterIds.length})
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={selectionSummary.byCategory.largeAndApps.count === 0}
              onClick={() => clearCategorySelection("largeAndApps")}
            >
              {t.common.clearSelection}
            </button>
          </div>
        </div>

        <div className="ledger-control-bar__filters">
          <div
            className="filter-tab-bar"
            role="tablist"
            aria-label={t.largeAndApps.title}
          >
            {filterOptions.map((option) => {
              const isActive = safetyFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`filter-tab-btn${isActive ? " filter-tab-btn--active" : ""}`}
                  onClick={() => setSafetyFilter(option.id)}
                >
                  <span>{option.label}</span>
                  <span className="filter-tab-btn__count num-tabular">
                    {option.count.toLocaleString(locale)}
                  </span>
                </button>
              );
            })}
          </div>

          <label className="sort-control" htmlFor="large-sort-select">
            <span className="sort-control__label">
              {isId ? "Urutkan" : "Sort"}
            </span>
            <select
              id="large-sort-select"
              className="sort-select"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as LargeSortMode)}
            >
              <option value="sizeDesc">{t.largeAndApps.sortSizeDesc}</option>
              <option value="nameAsc">{t.largeAndApps.sortNameAsc}</option>
            </select>
          </label>
        </div>
      </section>

      <div className="trust-strip" role="note">
        {t.largeAndApps.subtitle}
      </div>

      <VirtualFileList
        items={filteredItems}
        ariaLabel={t.largeAndApps.title}
        emptyTitle={
          isFiltered
            ? isId
              ? "Tidak ada hasil yang cocok"
              : "No matching items"
            : isId
              ? "Tidak ada file besar terdeteksi"
              : "Nothing above threshold"
        }
        emptyDescription={
          isFiltered ? t.largeAndApps.emptyFilter : t.largeAndApps.emptyClean
        }
        emptyAction={
          isFiltered
            ? {
                label: isId ? "Reset filter" : "Reset filters",
                onClick: handleResetFilters,
              }
            : undefined
        }
      />
    </div>
  );
}
