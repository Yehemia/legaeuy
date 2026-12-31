import React from "react";

import { useI18n } from "../../i18n";
import { useAppStore, type NavTab } from "../../state/appStore";
import {
  DuplicatesIcon,
  FolderMapIcon,
  HistoryIcon,
  JunkIcon,
  LargeAppsIcon,
  OverviewIcon,
  LegaEuyLogoMark,
  SettingsIcon,
  SidebarToggleIcon,
} from "../icons/LegaEuyIcons";

interface NavItemConfig {
  id: NavTab;
  icon: React.ReactNode;
}

const PRIMARY_NAV: NavItemConfig[] = [
  { id: "overview", icon: <OverviewIcon /> },
  { id: "junk", icon: <JunkIcon /> },
  { id: "duplicates", icon: <DuplicatesIcon /> },
  { id: "largeAndApps", icon: <LargeAppsIcon /> },
  { id: "folderMap", icon: <FolderMapIcon /> },
];

const UTILITY_NAV: NavItemConfig[] = [
  { id: "history", icon: <HistoryIcon /> },
  { id: "settings", icon: <SettingsIcon /> },
];

export function IconRail() {
  const { state, setActiveTab, toggleSidebarExpanded } = useAppStore();
  const { t } = useI18n();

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

  const renderButton = (item: NavItemConfig) => {
    const isActive = state.activeTab === item.id;
    const badgeCount = getBadgeCount(item.id);
    const badgeLabel = badgeCount > 99 ? "99+" : String(badgeCount);
    const navText = t.nav[item.id];

    return (
      <button
        key={item.id}
        type="button"
        className="rail-btn"
        aria-label={navText.label}
        aria-current={isActive ? "page" : undefined}
        title={navText.label}
        onClick={() => setActiveTab(item.id)}
      >
        {item.icon}
        <span className="rail-btn__full-label" aria-hidden="true">
          {navText.label}
        </span>
        <span className="rail-btn__label" aria-hidden="true">
          {navText.shortLabel}
        </span>
        {badgeCount > 0 ? (
          <span className="rail-btn__badge num-tabular" aria-hidden="true">
            {badgeLabel}
          </span>
        ) : null}
      </button>
    );
  };

  const toggleLabel = state.isSidebarExpanded
    ? t.nav.collapseSidebar
    : t.nav.expandSidebar;

  return (
    <nav className="icon-rail" aria-label={t.nav.ariaLabel}>
      <div className="icon-rail__group">
        <div className="icon-rail__brand" title={t.common.brandName}>
          <LegaEuyLogoMark />
          <span className="icon-rail__brand-name" aria-hidden="true">
            {t.common.brandName}
          </span>
        </div>
        {PRIMARY_NAV.map(renderButton)}
      </div>

      <div className="icon-rail__group">
        {UTILITY_NAV.map(renderButton)}
        <span className="icon-rail__divider" aria-hidden="true" />
        <button
          type="button"
          className="rail-expand-btn"
          aria-expanded={state.isSidebarExpanded}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={toggleSidebarExpanded}
        >
          <SidebarToggleIcon expanded={state.isSidebarExpanded} />
          <span className="rail-btn__full-label" aria-hidden="true">
            {t.nav.collapseSidebar}
          </span>
        </button>
      </div>
    </nav>
  );
}
