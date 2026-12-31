import { useMemo, useState } from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import { matchesSearchQuery } from "../../utils/format";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { VirtualFileList } from "../shared/VirtualFileList";

type JunkCategoryFilter =
  | "all"
  | "browser"
  | "app"
  | "dev"
  | "tempSystem"
  | "shader";
type JunkSortMode = "sizeDesc" | "nameAsc";

const BROWSER_RULE_CODES = new Set([
  "SR-JNK-CHROME",
  "SR-JNK-EDGE",
  "SR-JNK-BRAVE",
  "SR-JNK-FIREFOX",
  "SR-JNK-OPERA",
  "SR-JNK-VIVALDI",
  "SR-JNK-BROWSER",
]);

const TEMP_SYSTEM_RULE_CODES = new Set([
  "SR-JNK-TEMP",
  "SR-JNK-CRASHDUMP",
  "SR-JNK-MSIX-CACHE",
]);

function matchesJunkFilter(
  ruleCode: string,
  filter: JunkCategoryFilter,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "browser":
      return BROWSER_RULE_CODES.has(ruleCode);
    case "app":
      return ruleCode.startsWith("SR-JNK-APP-");
    case "dev":
      return ruleCode.startsWith("SR-JNK-DEV-");
    case "tempSystem":
      return TEMP_SYSTEM_RULE_CODES.has(ruleCode);
    case "shader":
      return ruleCode === "SR-JNK-DXCACHE";
  }
}

export function JunkView() {
  const {
    state,
    selectionSummary,
    startScan,
    setSearchQuery,
    selectAllSafeJunk,
    selectItemsByIds,
    clearCategorySelection,
  } = useAppStore();
  const { lang, t, formatBytes } = useI18n();
  const isId = lang === "id";
  const locale = isId ? "id-ID" : "en-US";

  const [categoryFilter, setCategoryFilter] =
    useState<JunkCategoryFilter>("all");
  const [sortMode, setSortMode] = useState<JunkSortMode>("sizeDesc");

  const searchMatched = useMemo(() => {
    if (!state.scanResult) {
      return [];
    }
    return state.scanResult.junkItems.filter((item) =>
      matchesSearchQuery(item, state.searchQuery, lang),
    );
  }, [lang, state.scanResult, state.searchQuery]);

  const counts = useMemo(() => {
    let browser = 0;
    let app = 0;
    let dev = 0;
    let tempSystem = 0;
    let shader = 0;
    for (const item of searchMatched) {
      const code = item.explanation.ruleCode;
      if (matchesJunkFilter(code, "browser")) {
        browser += 1;
      } else if (matchesJunkFilter(code, "app")) {
        app += 1;
      } else if (matchesJunkFilter(code, "dev")) {
        dev += 1;
      } else if (matchesJunkFilter(code, "tempSystem")) {
        tempSystem += 1;
      } else if (matchesJunkFilter(code, "shader")) {
        shader += 1;
      }
    }
    return {
      all: searchMatched.length,
      browser,
      app,
      dev,
      tempSystem,
      shader,
    };
  }, [searchMatched]);

  const filteredItems = useMemo(() => {
    const filtered = searchMatched.filter((item) =>
      matchesJunkFilter(item.explanation.ruleCode, categoryFilter),
    );

    if (sortMode === "nameAsc") {
      return [...filtered].sort((a, b) =>
        a.displayName.localeCompare(b.displayName, locale),
      );
    }
    return [...filtered].sort((a, b) => b.sizeBytes - a.sizeBytes);
  }, [categoryFilter, locale, searchMatched, sortMode]);

  const filteredSelectableSafeIds = useMemo(
    () =>
      filteredItems
        .filter(
          (i) =>
            i.safetyLevel === "safeToDelete" &&
            (categoryFilter === "dev" || i.defaultChecked),
        )
        .map((i) => i.id),
    [categoryFilter, filteredItems],
  );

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
        <h2 className="empty-state-card__title">{t.junk.title}</h2>
        <p className="empty-state-card__body">{t.junk.emptyNotScanned}</p>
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

  const hasBrowserCache = state.scanResult.junkItems.some((i) =>
    matchesJunkFilter(i.explanation.ruleCode, "browser"),
  );
  const totalJunkBytes = filteredItems.reduce((sum, i) => sum + i.sizeBytes, 0);
  const isFiltered =
    categoryFilter !== "all" || state.searchQuery.trim().length > 0;

  const filterOptions: Array<{
    id: JunkCategoryFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: t.junk.tabs.all, count: counts.all },
    { id: "browser", label: t.junk.tabs.browser, count: counts.browser },
    { id: "app", label: t.junk.tabs.apps, count: counts.app },
    { id: "dev", label: t.junk.tabs.dev, count: counts.dev },
    {
      id: "tempSystem",
      label: t.junk.tabs.system,
      count: counts.tempSystem,
    },
    { id: "shader", label: isId ? "Cache GPU" : "GPU Cache", count: counts.shader },
  ];

  const handleSelectFilteredSafe = () => {
    selectItemsByIds(filteredSelectableSafeIds);
  };

  const handleResetFilters = () => {
    setCategoryFilter("all");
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
              {formatBytes(totalJunkBytes)})
            </p>
            <p className="view-toolbar__sub num-tabular">
              {t.junk.selectedInfo(
                selectionSummary.byCategory.junk.count,
                formatBytes(selectionSummary.byCategory.junk.bytes),
              )}
            </p>
          </div>

          <div className="action-row">
            {isFiltered ? (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={filteredSelectableSafeIds.length === 0}
                onClick={handleSelectFilteredSafe}
              >
                {t.junk.selectSafeVisible} (
                {filteredSelectableSafeIds.length.toLocaleString(locale)})
              </button>
            ) : null}
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={state.scanResult.junkItems.length === 0}
              onClick={selectAllSafeJunk}
            >
              {isId ? "Pilih Semua Sampah Aman" : "Select All Safe Junk"}
            </button>
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              disabled={selectionSummary.byCategory.junk.count === 0}
              onClick={() => clearCategorySelection("junk")}
            >
              {t.common.clearSelection}
            </button>
          </div>
        </div>

        <div className="ledger-control-bar__filters">
          <div
            className="filter-tab-bar"
            role="tablist"
            aria-label={t.junk.title}
          >
            {filterOptions.map((option) => {
              const isActive = categoryFilter === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`filter-tab-btn${isActive ? " filter-tab-btn--active" : ""}`}
                  onClick={() => setCategoryFilter(option.id)}
                >
                  <span>{option.label}</span>
                  <span className="filter-tab-btn__count num-tabular">
                    {option.count.toLocaleString(locale)}
                  </span>
                </button>
              );
            })}
          </div>

          <label className="sort-control" htmlFor="junk-sort-select">
            <span className="sort-control__label">
              {isId ? "Urutkan" : "Sort"}
            </span>
            <select
              id="junk-sort-select"
              className="sort-select"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as JunkSortMode)}
            >
              <option value="sizeDesc">{t.largeAndApps.sortSizeDesc}</option>
              <option value="nameAsc">{t.largeAndApps.sortNameAsc}</option>
            </select>
          </label>
        </div>
      </section>

      {categoryFilter === "dev" ? (
        <div className="trust-strip" role="note">
          {t.junk.devNote}
        </div>
      ) : null}

      {hasBrowserCache &&
      (categoryFilter === "all" || categoryFilter === "browser") ? (
        <div className="trust-strip" role="note">
          {t.junk.subtitle}
        </div>
      ) : null}

      <VirtualFileList
        items={filteredItems}
        ariaLabel={t.junk.title}
        emptyTitle={
          isFiltered
            ? isId
              ? "Tidak ada hasil yang cocok"
              : "No matching items"
            : isId
              ? "Lokasi sudah bersih"
              : "All clear"
        }
        emptyDescription={isFiltered ? t.junk.emptyFilter : t.junk.emptyClean}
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
