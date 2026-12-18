import { useMemo, useState } from "react";

import type { SafetyLevel } from "../../ipc/types";
import { useAppStore } from "../../state/appStore";
import { formatBytes, matchesSearchQuery } from "../../utils/format";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { VirtualFileList } from "../shared/VirtualFileList";

type SafetyFilter = "all" | SafetyLevel;
type LargeSortMode = "sizeDesc" | "nameAsc";

export function LargeAndAppsView() {
  const {
    state,
    selectionSummary,
    startScan,
    selectItemsByIds,
    clearCategorySelection,
  } = useAppStore();
  const [safetyFilter, setSafetyFilter] = useState<SafetyFilter>("all");
  const [sortMode, setSortMode] = useState<LargeSortMode>("sizeDesc");

  const allItems = state.scanResult?.largeAndAppItems ?? [];

  const counts = useMemo(
    () => ({
      all: allItems.length,
      safeToDelete: allItems.filter((i) => i.safetyLevel === "safeToDelete")
        .length,
      checkFirst: allItems.filter((i) => i.safetyLevel === "checkFirst").length,
      locked: allItems.filter((i) => i.safetyLevel === "locked").length,
    }),
    [allItems],
  );

  const filteredItems = useMemo(() => {
    const filtered = allItems.filter((item) => {
      if (safetyFilter !== "all" && item.safetyLevel !== safetyFilter) {
        return false;
      }
      return matchesSearchQuery(item, state.searchQuery);
    });

    if (sortMode === "nameAsc") {
      return [...filtered].sort((a, b) =>
        a.displayName.localeCompare(b.displayName, "id-ID"),
      );
    }
    return [...filtered].sort((a, b) => b.sizeBytes - a.sizeBytes);
  }, [allItems, safetyFilter, sortMode, state.searchQuery]);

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
        <h2 className="empty-state-card__title">Belum ada pemindaian aktif</h2>
        <p className="empty-state-card__body">
          Jalankan Scan Cepat untuk memetakan file besar di Downloads, folder
          aplikasi aktif, serta folder sisa bekas uninstall.
        </p>
        <button
          type="button"
          className="btn btn-primary"
          onClick={() => void startScan("quick")}
        >
          Jalankan Scan Cepat
        </button>
      </section>
    );
  }

  const filterOptions: Array<{ id: SafetyFilter; label: string; count: number }> =
    [
      { id: "all", label: "Semua", count: counts.all },
      { id: "safeToDelete", label: "Aman Dihapus", count: counts.safeToDelete },
      { id: "checkFirst", label: "Cek Dulu", count: counts.checkFirst },
      { id: "locked", label: "Dikunci", count: counts.locked },
    ];

  const safeInFilterIds = filteredItems
    .filter((i) => i.safetyLevel === "safeToDelete")
    .map((i) => i.id);

  return (
    <div className="ledger-view-layout">
      <section className="surface-card ledger-control-bar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {filteredItems.length.toLocaleString("id-ID")} item File Besar &
            Aplikasi
          </p>
          <p className="view-toolbar__sub num-tabular">
            Terpilih di kategori ini:{" "}
            {selectionSummary.byCategory.largeAndApps.count.toLocaleString(
              "id-ID",
            )}{" "}
            item ({formatBytes(selectionSummary.byCategory.largeAndApps.bytes)})
          </p>
        </div>

        <div className="ledger-toolbar-controls">
          <div
            className="filter-tab-bar"
            role="tablist"
            aria-label="Filter status keamanan File Besar & Aplikasi"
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
                    {option.count.toLocaleString("id-ID")}
                  </span>
                </button>
              );
            })}
          </div>

          <label className="sort-control" htmlFor="large-sort-select">
            <span className="sort-control__label">Urutkan</span>
            <select
              id="large-sort-select"
              className="sort-select"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as LargeSortMode)}
            >
              <option value="sizeDesc">Terbesar</option>
              <option value="nameAsc">Nama (A-Z)</option>
            </select>
          </label>
        </div>

        <div className="action-row">
          {safeInFilterIds.length > 0 ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => selectItemsByIds(safeInFilterIds)}
            >
              Pilih Aman di Filter ({safeInFilterIds.length})
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={selectionSummary.byCategory.largeAndApps.count === 0}
            onClick={() => clearCategorySelection("largeAndApps")}
          >
            Kosongkan Pilihan
          </button>
        </div>
      </section>

      <div className="trust-strip" role="note">
        Aplikasi aktif yang terdaftar di Windows selalu dikunci agar tidak
        terhapus manual. Folder sisa di Program Files akan meminta izin UAC
        resmi Windows saat dibersihkan.
      </div>

      <VirtualFileList
        items={filteredItems}
        ariaLabel="Daftar temuan File Besar & Aplikasi"
        emptyTitle="Tidak ditemukan item pada filter ini"
        emptyDescription={
          state.searchQuery
            ? "Coba ubah filter status keamanan atau hapus kata kunci pencarian."
            : "Belum ada item yang memenuhi kategori status keamanan ini."
        }
      />
    </div>
  );
}
