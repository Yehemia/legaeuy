import { useMemo, useState } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes, matchesSearchQuery } from "../../utils/format";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { VirtualFileList } from "../shared/VirtualFileList";

type JunkCategoryFilter = "all" | "browser" | "temp" | "shader";
type JunkSortMode = "sizeDesc" | "nameAsc";

export function JunkView() {
  const {
    state,
    selectionSummary,
    startScan,
    selectAllSafeJunk,
    selectItemsByIds,
    clearCategorySelection,
  } = useAppStore();

  const [categoryFilter, setCategoryFilter] =
    useState<JunkCategoryFilter>("all");
  const [sortMode, setSortMode] = useState<JunkSortMode>("sizeDesc");

  const searchMatched = useMemo(() => {
    if (!state.scanResult) {
      return [];
    }
    return state.scanResult.junkItems.filter((item) =>
      matchesSearchQuery(item, state.searchQuery),
    );
  }, [state.scanResult, state.searchQuery]);

  const counts = useMemo(() => {
    let browser = 0;
    let temp = 0;
    let shader = 0;
    for (const item of searchMatched) {
      const code = item.explanation.ruleCode;
      if (code === "SR-JNK-BROWSER" || Boolean(item.associatedProcess)) {
        browser += 1;
      } else if (code === "SR-JNK-TEMP") {
        temp += 1;
      } else if (code === "SR-JNK-DXCACHE") {
        shader += 1;
      }
    }
    return {
      all: searchMatched.length,
      browser,
      temp,
      shader,
    };
  }, [searchMatched]);

  const filteredItems = useMemo(() => {
    const filtered = searchMatched.filter((item) => {
      if (categoryFilter === "all") {
        return true;
      }
      const code = item.explanation.ruleCode;
      if (categoryFilter === "browser") {
        return code === "SR-JNK-BROWSER" || Boolean(item.associatedProcess);
      }
      if (categoryFilter === "temp") {
        return code === "SR-JNK-TEMP";
      }
      return code === "SR-JNK-DXCACHE";
    });

    if (sortMode === "nameAsc") {
      return [...filtered].sort((a, b) =>
        a.displayName.localeCompare(b.displayName, "id-ID"),
      );
    }
    return [...filtered].sort((a, b) => b.sizeBytes - a.sizeBytes);
  }, [categoryFilter, searchMatched, sortMode]);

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
          Jalankan Scan Cepat untuk memeriksa folder sementara dan cache browser
          aman tanpa menyentuh cookie atau sesi login kamu.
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

  const hasBrowserCache = state.scanResult.junkItems.some((i) =>
    Boolean(i.associatedProcess),
  );
  const totalJunkBytes = filteredItems.reduce((sum, i) => sum + i.sizeBytes, 0);
  const isFiltered =
    categoryFilter !== "all" || state.searchQuery.trim().length > 0;

  const filterOptions: Array<{
    id: JunkCategoryFilter;
    label: string;
    count: number;
  }> = [
    { id: "all", label: "Semua", count: counts.all },
    { id: "browser", label: "Cache Browser", count: counts.browser },
    { id: "temp", label: "File Sementara", count: counts.temp },
    { id: "shader", label: "Cache GPU", count: counts.shader },
  ];

  const handleSelectFilteredSafe = () => {
    const safeIds = filteredItems
      .filter((i) => i.safetyLevel === "safeToDelete")
      .map((i) => i.id);
    selectItemsByIds(safeIds);
  };

  return (
    <div className="ledger-view-layout">
      <section className="surface-card ledger-control-bar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {filteredItems.length.toLocaleString("id-ID")} item file sampah (
            {formatBytes(totalJunkBytes)})
          </p>
          <p className="view-toolbar__sub num-tabular">
            Terpilih di kategori ini:{" "}
            {selectionSummary.byCategory.junk.count.toLocaleString("id-ID")} item
            ({formatBytes(selectionSummary.byCategory.junk.bytes)})
          </p>
        </div>

        <div className="ledger-toolbar-controls">
          <div
            className="filter-tab-bar"
            role="tablist"
            aria-label="Filter jenis File Sampah"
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
                    {option.count.toLocaleString("id-ID")}
                  </span>
                </button>
              );
            })}
          </div>

          <label className="sort-control" htmlFor="junk-sort-select">
            <span className="sort-control__label">Urutkan</span>
            <select
              id="junk-sort-select"
              className="sort-select"
              value={sortMode}
              onChange={(e) => setSortMode(e.target.value as JunkSortMode)}
            >
              <option value="sizeDesc">Terbesar</option>
              <option value="nameAsc">Nama (A-Z)</option>
            </select>
          </label>
        </div>

        <div className="action-row">
          {isFiltered ? (
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              disabled={filteredItems.length === 0}
              onClick={handleSelectFilteredSafe}
            >
              Pilih Sesuai Filter
            </button>
          ) : null}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={state.scanResult.junkItems.length === 0}
            onClick={selectAllSafeJunk}
          >
            Pilih Semua Sampah Aman
          </button>
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            disabled={selectionSummary.byCategory.junk.count === 0}
            onClick={() => clearCategorySelection("junk")}
          >
            Kosongkan Pilihan
          </button>
        </div>
      </section>

      {hasBrowserCache ? (
        <div className="trust-strip" role="note">
          LegaEuy hanya menyentuh folder cache murni pada daftar putih. Cookie,
          sandi tersimpan, dan sesi login tetap aman. Jika peramban masih
          terbuka, cache terkait dilewati otomatis.
        </div>
      ) : null}

      <VirtualFileList
        items={filteredItems}
        ariaLabel="Daftar temuan File Sampah"
        emptyTitle="Tidak ditemukan file sampah yang cocok"
        emptyDescription={
          isFiltered
            ? "Ubah filter jenis sampah atau hapus kata kunci pencarian untuk melihat seluruh temuan."
            : "Tidak ditemukan file sampah baru pada area yang dipindai."
        }
      />
    </div>
  );
}
