import { useEffect, useRef } from "react";

import { useAppStore, type NavTab } from "../../state/appStore";
import { CloseIcon, SearchIcon, ThemeModeIcon } from "../icons/LegaEuyIcons";

const TAB_TITLES: Record<NavTab, string> = {
  overview: "Ringkasan Penyimpanan",
  junk: "File Sampah",
  duplicates: "File Duplikat",
  largeAndApps: "File Besar & Aplikasi",
  history: "Riwayat Pembersihan",
  settings: "Pengaturan",
};

export interface TopSearchHeaderProps {
  onOpenTargetPicker?: () => void;
}

export function TopSearchHeader({ onOpenTargetPicker }: TopSearchHeaderProps) {
  const {
    state,
    selectionSummary,
    setSearchQuery,
    setInspectorOpen,
    startScan,
    cancelActiveScan,
    toggleScanMotionPaused,
    updateTheme,
  } = useAppStore();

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
  const isDark = state.settings.theme === "darkLiquidGlass";
  const isScanPanelVisible =
    isScanning &&
    (state.activeTab === "overview" ||
      (!state.scanResult &&
        (state.activeTab === "junk" ||
          state.activeTab === "duplicates" ||
          state.activeTab === "largeAndApps")));
  const showHeaderScanRail = isScanning && !isScanPanelVisible;

  const scopeLabel = isScanning
    ? state.activeScanTarget || "Memindai..."
    : state.scanResult
      ? state.activeScanTarget ||
        (state.scanResult.mode === "quick" ? "Scan Cepat" : "Target Terpilih")
      : null;

  const handlePickFolderFallback = async () => {
    if (onOpenTargetPicker) {
      onOpenTargetPicker();
      return;
    }
    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({
        directory: true,
        multiple: false,
        title: "Pilih folder untuk dipindai LegaEuy",
      });
      if (typeof picked === "string" && picked.trim().length > 0) {
        await startScan("customFolder", picked);
      }
    } catch {
      // Fallback gracefully when dialog plugin is unavailable outside Tauri
      await startScan("quick");
    }
  };

  return (
    <header className="top-header">
      <div className="top-header__titles">
        <h1 className="top-header__view-title">
          {TAB_TITLES[state.activeTab]}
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
              Cari nama file, folder, atau aplikasi (Ctrl+F)
            </label>
            <SearchIcon className="search-field__icon" />
            <input
              ref={searchInputRef}
              id="legaeuy-search"
              type="search"
              className={`search-field__input${state.searchQuery ? " search-field__input--has-value" : ""}`}
              placeholder="Cari file atau aplikasi"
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
                aria-label="Hapus kata kunci pencarian"
                onClick={() => setSearchQuery("")}
              >
                <CloseIcon size={14} />
              </button>
            )}
          </div>

          {isScanning ? (
            <>
              <button
                type="button"
                className="btn btn-danger"
                onClick={() => void cancelActiveScan()}
              >
                Batalkan Scan
              </button>
              {showHeaderScanRail ? (
                <button
                  type="button"
                  className="btn btn-secondary"
                  aria-pressed={state.isScanMotionPaused}
                  onClick={toggleScanMotionPaused}
                >
                  {state.isScanMotionPaused
                    ? "Lanjutkan Animasi"
                    : "Jeda Animasi"}
                </button>
              ) : null}
            </>
          ) : (
            <>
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
                onClick={() => void handlePickFolderFallback()}
              >
                Pilih Drive / Folder
              </button>
            </>
          )}
        </div>

        <div className="top-header__utilities">
          <button
            type="button"
            className="btn btn-ghost btn-icon"
            aria-label={
              isDark
                ? "Ganti ke tema Warm Paper Light"
                : "Ganti ke tema Mineral Studio Dark"
            }
            title={isDark ? "Warm Paper Light" : "Mineral Studio Dark"}
            onClick={() =>
              void updateTheme(isDark ? "cleanAiryLight" : "darkLiquidGlass")
            }
          >
            <ThemeModeIcon isDark={isDark} />
          </button>

          <button
            type="button"
            className="btn btn-secondary inspector-toggle-btn"
            aria-expanded={state.isInspectorOpen}
            aria-controls="legaeuy-safety-panel"
            onClick={() => setInspectorOpen(!state.isInspectorOpen)}
          >
            Panel Keamanan
            {selectionSummary.totalCount > 0 ? (
              <span className="num-tabular">
                ({selectionSummary.totalCount})
              </span>
            ) : null}
          </button>
        </div>
      </div>

      {showHeaderScanRail ? (
        <div
          className={`header-scan-rail${
            state.isScanMotionPaused ? " header-scan-rail--paused" : ""
          }`}
          aria-hidden="true"
        >
          <span className="header-scan-rail__bar" />
        </div>
      ) : null}
    </header>
  );
}
