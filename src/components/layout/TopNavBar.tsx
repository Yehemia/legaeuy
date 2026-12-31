import React, { useEffect, useRef } from "react";

import { useI18n } from "../../i18n";
import { useAppStore, type NavTab } from "../../state/appStore";
import {
  CloseIcon,
  DuplicatesIcon,
  FolderMapIcon,
  HistoryIcon,
  JunkIcon,
  LargeAppsIcon,
  LegaEuyLogoMark,
  OverviewIcon,
  SearchIcon,
  SettingsIcon,
} from "../icons/LegaEuyIcons";

interface NavItemConfig {
  id: NavTab;
  icon: React.ReactNode;
}

const PRIMARY_NAV: NavItemConfig[] = [
  { id: "overview", icon: <OverviewIcon size={17} /> },
  { id: "junk", icon: <JunkIcon size={17} /> },
  { id: "duplicates", icon: <DuplicatesIcon size={17} /> },
  { id: "largeAndApps", icon: <LargeAppsIcon size={17} /> },
  { id: "folderMap", icon: <FolderMapIcon size={17} /> },
];

const UTILITY_NAV: NavItemConfig[] = [
  { id: "history", icon: <HistoryIcon size={17} /> },
  { id: "settings", icon: <SettingsIcon size={17} /> },
];

export function TopNavBar() {
  const {
    state,
    selectionSummary,
    setActiveTab,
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

  const getBadgeCount = (tab: NavTab): number => {
    if (!state.scanResult) {
      return 0;
    }
    if (tab === "junk") {
      return state.scanResult.junkItems.length;
    }
    if (tab === "duplicates") {
      return state.scanResult.duplicateGroups.length;
    }
    if (tab === "largeAndApps") {
      return state.scanResult.largeAndAppItems.length;
    }
    return 0;
  };

  return (
    <>
      <header className="top-nav">
        <div className="top-nav__brand" title={t.common.brandName}>
          <span className="top-nav__logo-box">
            <LegaEuyLogoMark size={26} />
          </span>
          <span className="top-nav__brand-name">{t.common.brandName}</span>
        </div>

        <div className="top-nav__right">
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
              className="btn btn-danger btn-sm"
              disabled={state.isCancellingScan}
              onClick={() => void cancelActiveScan()}
            >
              {t.header.cancelScan}
            </button>
          ) : null}

          <div className="top-nav__utilities">
            {UTILITY_NAV.map((item) => {
              const isActive = state.activeTab === item.id;
              const navText = t.nav[item.id];
              return (
                <button
                  key={item.id}
                  type="button"
                  className="topnav-util-btn"
                  aria-label={navText.label}
                  aria-current={isActive ? "page" : undefined}
                  title={navText.label}
                  onClick={() => setActiveTab(item.id)}
                >
                  {item.icon}
                </button>
              );
            })}

            <button
              type="button"
              className={`btn btn-secondary btn-sm inspector-toggle-btn${
                state.isInspectorOpen ? " inspector-toggle-btn--active" : ""
              }`}
              aria-expanded={state.isInspectorOpen}
              aria-controls="legaeuy-safety-panel"
              onClick={() => setInspectorOpen(!state.isInspectorOpen)}
            >
              <span>{t.header.openSafetyPanel}</span>
              {selectionSummary.totalCount > 0 ? (
                <span className="inspector-toggle-btn__count num-tabular">
                  {selectionSummary.totalCount}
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

      <nav className="app-nav" aria-label={t.nav.ariaLabel}>
        {PRIMARY_NAV.map((item) => {
          const isActive = state.activeTab === item.id;
          const badgeCount = getBadgeCount(item.id);
          const badgeLabel = badgeCount > 99 ? "99+" : String(badgeCount);
          const navText = t.nav[item.id];

          return (
            <button
              key={item.id}
              type="button"
              className="topnav-tab"
              aria-label={navText.label}
              aria-current={isActive ? "page" : undefined}
              title={navText.label}
              onClick={() => setActiveTab(item.id)}
            >
              <span className="topnav-tab__icon" aria-hidden="true">
                {item.icon}
              </span>
              <span className="topnav-tab__label" aria-hidden="true">
                {navText.label}
              </span>
              <span className="topnav-tab__short" aria-hidden="true">
                {navText.shortLabel}
              </span>
              {badgeCount > 0 ? (
                <span
                  className="topnav-tab__badge num-tabular"
                  aria-hidden="true"
                >
                  {badgeLabel}
                </span>
              ) : null}
            </button>
          );
        })}
      </nav>
    </>
  );
}
