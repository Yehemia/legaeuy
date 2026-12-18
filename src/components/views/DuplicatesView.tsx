import { useEffect, useMemo, useState } from "react";

import { getEffectiveKeptItemId, useAppStore } from "../../state/appStore";
import { formatBytes, matchesSearchQuery } from "../../utils/format";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { DuplicateGroupCard } from "./DuplicateGroupCard";

const PAGE_SIZE = 20;
const ONE_MB = 1024 * 1024;
const TEN_MB = 10 * ONE_MB;

type DuplicateFilter = "all" | "large10m" | "medium1m" | "safeOnly";
type DuplicateSort = "reclaimDesc" | "sizeDesc" | "copiesDesc";

export function DuplicatesView() {
  const {
    state,
    selectionSummary,
    startScan,
    selectAllExtraDuplicates,
    selectItemsByIds,
    clearCategorySelection,
  } = useAppStore();

  const [filterMode, setFilterMode] = useState<DuplicateFilter>("all");
  const [sortMode, setSortMode] = useState<DuplicateSort>("reclaimDesc");
  const [currentPage, setCurrentPage] = useState(1);

  const allGroups = state.scanResult?.duplicateGroups ?? [];

  const searchMatchedGroups = useMemo(() => {
    if (!state.scanResult) {
      return [];
    }
    if (!state.searchQuery.trim()) {
      return allGroups;
    }
    return allGroups.filter((group) =>
      group.members.some((member) =>
        matchesSearchQuery(member, state.searchQuery),
      ),
    );
  }, [allGroups, state.scanResult, state.searchQuery]);

  const filterCounts = useMemo(() => {
    let large10m = 0;
    let medium1m = 0;
    let safeOnly = 0;
    for (const group of searchMatchedGroups) {
      if (group.fileSizeBytes >= TEN_MB) {
        large10m += 1;
      }
      if (group.fileSizeBytes >= ONE_MB) {
        medium1m += 1;
      }
      const keptId = getEffectiveKeptItemId(
        group,
        state.duplicateKeepOverrides,
      );
      const allExtraSafe = group.members.every(
        (m) => m.id === keptId || m.safetyLevel === "safeToDelete",
      );
      if (allExtraSafe) {
        safeOnly += 1;
      }
    }
    return {
      all: searchMatchedGroups.length,
      large10m,
      medium1m,
      safeOnly,
    };
  }, [searchMatchedGroups, state.duplicateKeepOverrides]);

  const filteredAndSortedGroups = useMemo(() => {
    const filtered = searchMatchedGroups.filter((group) => {
      if (filterMode === "large10m") {
        return group.fileSizeBytes >= TEN_MB;
      }
      if (filterMode === "medium1m") {
        return group.fileSizeBytes >= ONE_MB;
      }
      if (filterMode === "safeOnly") {
        const keptId = getEffectiveKeptItemId(
          group,
          state.duplicateKeepOverrides,
        );
        return group.members.every(
          (m) => m.id === keptId || m.safetyLevel === "safeToDelete",
        );
      }
      return true;
    });

    if (sortMode === "reclaimDesc") {
      return [...filtered].sort(
        (a, b) => b.reclaimableBytes - a.reclaimableBytes,
      );
    }
    if (sortMode === "sizeDesc") {
      return [...filtered].sort((a, b) => b.fileSizeBytes - a.fileSizeBytes);
    }
    return [...filtered].sort((a, b) => b.members.length - a.members.length);
  }, [
    filterMode,
    searchMatchedGroups,
    sortMode,
    state.duplicateKeepOverrides,
  ]);

  const totalPages = Math.max(
    1,
    Math.ceil(filteredAndSortedGroups.length / PAGE_SIZE),
  );
  const safePage = Math.min(currentPage, totalPages);

  useEffect(() => {
    setCurrentPage(1);
  }, [filterMode, sortMode, state.searchQuery, state.scanResult?.scanId]);

  const pagedGroups = useMemo(() => {
    const startIdx = (safePage - 1) * PAGE_SIZE;
    return filteredAndSortedGroups.slice(startIdx, startIdx + PAGE_SIZE);
  }, [filteredAndSortedGroups, safePage]);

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
          Jalankan Scan Cepat atau pilih folder tertentu untuk menemukan file
          duplikat identik 100% berbasis isi BLAKE3.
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

  const totalReclaimable = filteredAndSortedGroups.reduce(
    (sum, g) => sum + g.reclaimableBytes,
    0,
  );
  const pageStartItem =
    filteredAndSortedGroups.length === 0 ? 0 : (safePage - 1) * PAGE_SIZE + 1;
  const pageEndItem = Math.min(
    safePage * PAGE_SIZE,
    filteredAndSortedGroups.length,
  );

  const handleSelectPageExtras = () => {
    const ids: string[] = [];
    for (const group of pagedGroups) {
      const keptId = getEffectiveKeptItemId(
        group,
        state.duplicateKeepOverrides,
      );
      for (const member of group.members) {
        if (member.id !== keptId && member.safetyLevel !== "locked") {
          ids.push(member.id);
        }
      }
    }
    selectItemsByIds(ids);
  };

  const filterOptions: Array<{
    id: DuplicateFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "Semua", count: filterCounts.all },
    { id: "large10m", label: ">= 10 MB", count: filterCounts.large10m },
    { id: "medium1m", label: ">= 1 MB", count: filterCounts.medium1m },
    { id: "safeOnly", label: "Aman Dihapus", count: filterCounts.safeOnly },
  ];

  return (
    <div className="workspace-stack">
      <section className="surface-card ledger-control-bar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {filteredAndSortedGroups.length.toLocaleString("id-ID")} grup file
            duplikat (potensi hemat {formatBytes(totalReclaimable)})
          </p>
          <p className="view-toolbar__sub num-tabular">
            Menampilkan {pageStartItem}-{pageEndItem} dari{" "}
            {filteredAndSortedGroups.length.toLocaleString("id-ID")} grup.
            Minimal 1 salinan asli per grup selalu dikunci. Terpilih:{" "}
            {selectionSummary.byCategory.duplicate.count.toLocaleString(
              "id-ID",
            )}{" "}
            salinan ({formatBytes(selectionSummary.byCategory.duplicate.bytes)})
          </p>
        </div>

        <div className="ledger-toolbar-controls">
          <div
            className="filter-tab-bar"
            role="tablist"
            aria-label="Filter grup file duplikat"
          >
            {filterOptions.map((option) => {
              const isActive = filterMode === option.id;
              return (
                <button
                  key={option.id}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  className={`filter-tab-btn${isActive ? " filter-tab-btn--active" : ""}`}
                  onClick={() => setFilterMode(option.id)}
                >
                  <span>{option.label}</span>
                  <span className="filter-tab-btn__count num-tabular">
                    {option.count.toLocaleString("id-ID")}
                  </span>
                </button>
              );
            })}
          </div>

          <label className="sort-control" htmlFor="dup-sort-select">
            <span className="sort-control__label">Urutkan</span>
            <select
              id="dup-sort-select"
              className="sort-select"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as DuplicateSort)}
            >
              <option value="reclaimDesc">Hemat Terbesar</option>
              <option value="sizeDesc">Ukuran File</option>
              <option value="copiesDesc">Salinan Terbanyak</option>
            </select>
          </label>
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={pagedGroups.length === 0}
            onClick={handleSelectPageExtras}
          >
            Pilih Ekstra Halaman Ini
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={allGroups.length === 0}
            onClick={selectAllExtraDuplicates}
          >
            Pilih Semua Duplikat Ekstra
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={selectionSummary.byCategory.duplicate.count === 0}
            onClick={() => clearCategorySelection("duplicate")}
          >
            Kosongkan Pilihan
          </button>
        </div>
      </section>

      {filteredAndSortedGroups.length === 0 ? (
        <section className="surface-card empty-state-card">
          <h2 className="empty-state-card__title">
            Tidak ditemukan file duplikat yang cocok
          </h2>
          <p className="empty-state-card__body">
            {state.searchQuery || filterMode !== "all"
              ? "Ubah filter ukuran atau hapus kata kunci pencarian untuk menampilkan grup duplikat lainnya."
              : "Tidak ada file identik yang melebihi ambang ukuran duplikat pada lokasi yang dipindai."}
          </p>
        </section>
      ) : (
        <>
          {pagedGroups.map((group) => (
            <DuplicateGroupCard key={group.groupId} group={group} />
          ))}

          {totalPages > 1 ? (
            <nav
              className="surface-card pagination-bar"
              aria-label="Navigasi halaman grup duplikat"
            >
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={safePage <= 1}
                onClick={() => setCurrentPage((p) => Math.max(1, p - 1))}
              >
                Sebelumnya
              </button>
              <span className="pagination-bar__info num-tabular">
                Halaman {safePage.toLocaleString("id-ID")} dari{" "}
                {totalPages.toLocaleString("id-ID")} ({PAGE_SIZE} grup/halaman)
              </span>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={safePage >= totalPages}
                onClick={() =>
                  setCurrentPage((p) => Math.min(totalPages, p + 1))
                }
              >
                Berikutnya
              </button>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
