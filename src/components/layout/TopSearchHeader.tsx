import { useEffect, useRef } from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import { CloseIcon, SearchIcon } from "../icons/LegaEuyIcons";

export function TopSearchHeader() {
  const {
    state,
    selectionSummary,
    setSearchQuery,
    setInspectorOpen,
    cancelActiveScan,
  } = useAppStore();
  const { t } = useI18n();

  const searchInputRef = useRef<HTMLInputElement | null>(null);

  // FR-14: Ctrl+F focuses the contextual search bar
  useEffect(() => {
    const handleKeyDown = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "f") {
        event.preventDefault();
        searchInputRef.current?.focus();
        searchInputRef.current?.select();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, []);

  const isScanning = state.scanStatus === "scanning";
  const isScanPanelVisible =
    isScanning &&
    (state.activeTab === "overview" ||
      (!state.scanResult &&
        (state.activeTab === "junk" ||
          state.activeTab === "duplicates" ||
          state.activeTab === "largeAndApps" ||
          state.activeTab === "folderMap")));
  const showHeaderScanRail = isScanning && !isScanPanelVisible;

  const scopeLabel = isScanning
    ? state.activeScanTarget || t.header.scanningBadge
    : state.scanResult
      ? state.activeScanTarget ||
        (state.scanResult.mode === "quick"
          ? t.header.modeQuick
          : t.header.modeCustom)
      : null;

  return (
    <header className="top-header">
      <div className="top-header__titles">
        <h1 className="top-header__view-title">
          {t.nav[state.activeTab].label}
        </h1>
        {scopeLabel ? (
          <span
            className={`top-header__scope-tag${isScanning ? " top-header__scope-tag--scanning" : ""}`}
            title={scopeLabel}
          >
            {isScanning ? (
              <span className="scan-phase-indicator" aria-hidden="true" />
            ) : null}
            <span className="top-header__scope-tag-text">{scopeLabel}</span>
          </span>
        ) : null}
      </div>

      <div className="top-header__controls">
        <div className="top-header__actions">
          <div className="search-field">
            <label htmlFor="legaeuy-search" className="sr-only">
              {t.header.searchAriaLabel} (Ctrl+F)
            </label>
            <SearchIcon className="search-field__icon" />
            <input
              ref={searchInputRef}
              id="legaeuy-search"
              type="search"
              className={`search-field__input${state.searchQuery ? " search-field__input--has-value" : ""}`}
              placeholder={t.header.searchPlaceholder}
              value={state.searchQuery}
              onChange={(event) => setSearchQuery(event.target.value)}
            />
            {!state.searchQuery ? (
              <kbd className="search-field__kbd" aria-hidden="true">
                Ctrl+F
              </kbd>
            ) : (
              <button
                type="button"
                className="search-field__clear"
                aria-label={t.header.clearSearchAriaLabel}
                onClick={() => setSearchQuery("")}
              >
                <CloseIcon size={14} />
              </button>
            )}
          </div>

          {isScanning ? (
            <button
              type="button"
              className="btn btn-danger"
              disabled={state.isCancellingScan}
              onClick={() => void cancelActiveScan()}
            >
              {t.header.cancelScan}
            </button>
          ) : null}
        </div>

        <div className="top-header__utilities">
          <button
            type="button"
            className="btn btn-secondary inspector-toggle-btn"
            aria-expanded={state.isInspectorOpen}
            aria-controls="legaeuy-safety-panel"
            onClick={() => setInspectorOpen(!state.isInspectorOpen)}
          >
            {t.header.openSafetyPanel}
            {selectionSummary.totalCount > 0 ? (
              <span className="num-tabular">
                ({selectionSummary.totalCount})
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {showHeaderScanRail ? (
        <div className="header-scan-rail" aria-hidden="true">
          <span className="header-scan-rail__bar" />
        </div>
      ) : null}
    </header>
  );
}
