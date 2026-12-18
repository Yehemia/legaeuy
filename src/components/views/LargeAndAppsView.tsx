import { useMemo, useState } from "react";

import type { SafetyLevel } from "../../ipc/types";
import { useAppStore } from "../../state/appStore";
import { formatBytes, matchesSearchQuery } from "../../utils/format";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { VirtualFileList } from "../shared/VirtualFileList";

type SafetyFilter = "all" | SafetyLevel;

export function LargeAndAppsView() {
  const { state, selectionSummary, startScan, clearCategorySelection } =
    useAppStore();
  const [safetyFilter, setSafetyFilter] = useState<SafetyFilter>("all");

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
    return allItems.filter((item) => {
      if (safetyFilter !== "all" && item.safetyLevel !== safetyFilter) {
        return false;
      }
      return matchesSearchQuery(item, state.searchQuery);
    });
  }, [allItems, safetyFilter, state.searchQuery]);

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

  return (
    <div className="ledger-view-layout">
      <section className="surface-card ledger-control-bar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {filteredItems.length} item File Besar & Aplikasi
          </p>
          <p className="view-toolbar__sub num-tabular">
            Terpilih di kategori ini:{" "}
            {selectionSummary.byCategory.largeAndApps.count} item (
            {formatBytes(selectionSummary.byCategory.largeAndApps.bytes)})
          </p>
        </div>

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
                  {option.count}
                </span>
              </button>
            );
          })}
        </div>

        <button
          type="button"
          className="btn btn-ghost btn-sm"
          disabled={selectionSummary.byCategory.largeAndApps.count === 0}
          onClick={() => clearCategorySelection("largeAndApps")}
        >
          Kosongkan Pilihan
        </button>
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
