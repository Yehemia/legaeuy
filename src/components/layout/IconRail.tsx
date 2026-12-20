import React from "react";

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
  label: string;
  shortLabel: string;
  icon: React.ReactNode;
}

const PRIMARY_NAV: NavItemConfig[] = [
  {
    id: "overview",
    label: "Ringkasan",
    shortLabel: "Ringkas",
    icon: <OverviewIcon />,
  },
  {
    id: "junk",
    label: "File Sampah",
    shortLabel: "Sampah",
    icon: <JunkIcon />,
  },
  {
    id: "duplicates",
    label: "File Duplikat",
    shortLabel: "Duplikat",
    icon: <DuplicatesIcon />,
  },
  {
    id: "largeAndApps",
    label: "File Besar & Aplikasi",
    shortLabel: "Besar",
    icon: <LargeAppsIcon />,
  },
  {
    id: "folderMap",
    label: "Peta Folder",
    shortLabel: "Peta",
    icon: <FolderMapIcon />,
  },
];

const UTILITY_NAV: NavItemConfig[] = [
  {
    id: "history",
    label: "Riwayat",
    shortLabel: "Riwayat",
    icon: <HistoryIcon />,
  },
  {
    id: "settings",
    label: "Pengaturan",
    shortLabel: "Setelan",
    icon: <SettingsIcon />,
  },
];

export function IconRail() {
  const { state, setActiveTab, toggleSidebarExpanded } = useAppStore();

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

    return (
      <button
        key={item.id}
        type="button"
        className="rail-btn"
        aria-label={item.label}
        aria-current={isActive ? "page" : undefined}
        title={item.label}
        onClick={() => setActiveTab(item.id)}
      >
        {item.icon}
        <span className="rail-btn__full-label" aria-hidden="true">
          {item.label}
        </span>
        <span className="rail-btn__label" aria-hidden="true">
          {item.shortLabel}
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
    ? "Ciutkan sidebar navigasi"
    : "Lebarkan sidebar navigasi";

  return (
    <nav className="icon-rail" aria-label="Navigasi utama LegaEuy">
      <div className="icon-rail__group">
        <div className="icon-rail__brand" title="LegaEuy">
          <LegaEuyLogoMark />
          <span className="icon-rail__brand-name" aria-hidden="true">
            LegaEuy
          </span>
        </div>
        {PRIMARY_NAV.map(renderButton)}
      </div>

      <div className="icon-rail__group">
        {UTILITY_NAV.map(renderButton)}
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
            Ciutkan menu
          </span>
        </button>
      </div>
    </nav>
  );
}
