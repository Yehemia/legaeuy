import { useEffect, useRef } from "react";

import { useAppStore, type NavTab } from "../../state/appStore";
import { CloseIcon, SearchIcon, ThemeModeIcon } from "../icons/SelaruangIcons";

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
        title: "Pilih folder untuk dipindai Selaruang",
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
        <h1 className="top-header__brand">Selaruang</h1>
        <h2 className="top-header__view-title">
          {TAB_TITLES[state.activeTab]}
        </h2>
      </div>

      <div className="top-header__controls">
        <div className="search-field">
          <label htmlFor="selaruang-search" className="sr-only">
            Cari nama file, folder, atau aplikasi (Ctrl+F)
          </label>
          <SearchIcon className="search-field__icon" />
          <input
            ref={searchInputRef}
            id="selaruang-search"
            type="search"
            className="search-field__input"
            placeholder="Cari file atau aplikasi (Ctrl+F)"
            value={state.searchQuery}
            onChange={(event) => setSearchQuery(event.target.value)}
          />
          {state.searchQuery ? (
            <button
              type="button"
              className="search-field__clear"
              aria-label="Hapus kata kunci pencarian"
              onClick={() => setSearchQuery("")}
            >
              <CloseIcon size={14} />
            </button>
          ) : null}
        </div>

        {isScanning ? (
          <button
            type="button"
            className="btn btn-danger"
            onClick={() => void cancelActiveScan()}
          >
            Batalkan Scan
          </button>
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

        <button
          type="button"
          className="btn btn-ghost"
          aria-label={
            isDark
              ? "Ganti ke tema Clean Airy Light"
              : "Ganti ke tema Focused Dark Liquid Glass"
          }
          title={isDark ? "Tema Terang" : "Tema Gelap"}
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
          aria-controls="selaruang-safety-panel"
          onClick={() => setInspectorOpen(!state.isInspectorOpen)}
        >
          Panel Keamanan
          {selectionSummary.totalCount > 0 ? (
            <span className="num-tabular">({selectionSummary.totalCount})</span>
          ) : null}
        </button>
      </div>
    </header>
  );
}
