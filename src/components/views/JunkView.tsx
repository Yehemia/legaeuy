import { useMemo, useState } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes, matchesSearchQuery } from "../../utils/format";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { VirtualFileList } from "../shared/VirtualFileList";

type JunkCategoryFilter =
  | "all"
  | "browser"
  | "app"
  | "dev"
  | "tempSystem"
  | "shader";
type JunkSortMode = "sizeDesc" | "nameAsc";

const BROWSER_RULE_CODES = new Set([
  "SR-JNK-CHROME",
  "SR-JNK-EDGE",
  "SR-JNK-BRAVE",
  "SR-JNK-FIREFOX",
  "SR-JNK-OPERA",
  "SR-JNK-VIVALDI",
  "SR-JNK-BROWSER",
]);

const TEMP_SYSTEM_RULE_CODES = new Set([
  "SR-JNK-TEMP",
  "SR-JNK-CRASHDUMP",
  "SR-JNK-MSIX-CACHE",
]);

function matchesJunkFilter(
  ruleCode: string,
  filter: JunkCategoryFilter,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "browser":
      return BROWSER_RULE_CODES.has(ruleCode);
    case "app":
      return ruleCode.startsWith("SR-JNK-APP-");
    case "dev":
      return ruleCode.startsWith("SR-JNK-DEV-");
    case "tempSystem":
      return TEMP_SYSTEM_RULE_CODES.has(ruleCode);
    case "shader":
      return ruleCode === "SR-JNK-DXCACHE";
  }
}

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
    let app = 0;
    let dev = 0;
    let tempSystem = 0;
    let shader = 0;
    for (const item of searchMatched) {
      const code = item.explanation.ruleCode;
      if (matchesJunkFilter(code, "browser")) {
        browser += 1;
      } else if (matchesJunkFilter(code, "app")) {
        app += 1;
      } else if (matchesJunkFilter(code, "dev")) {
        dev += 1;
      } else if (matchesJunkFilter(code, "tempSystem")) {
        tempSystem += 1;
      } else if (matchesJunkFilter(code, "shader")) {
        shader += 1;
      }
    }
    return {
      all: searchMatched.length,
      browser,
      app,
      dev,
      tempSystem,
      shader,
    };
  }, [searchMatched]);

  const filteredItems = useMemo(() => {
    const filtered = searchMatched.filter((item) =>
      matchesJunkFilter(item.explanation.ruleCode, categoryFilter),
    );

    if (sortMode === "nameAsc") {
      return [...filtered].sort((a, b) =>
        a.displayName.localeCompare(b.displayName, "id-ID"),
      );
    }
    return [...filtered].sort((a, b) => b.sizeBytes - a.sizeBytes);
  }, [categoryFilter, searchMatched, sortMode]);

  const filteredSelectableSafeIds = useMemo(
    () =>
      filteredItems
        .filter(
          (i) =>
            i.safetyLevel === "safeToDelete" &&
            (categoryFilter === "dev" || i.defaultChecked),
        )
        .map((i) => i.id),
    [categoryFilter, filteredItems],
  );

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
    matchesJunkFilter(i.explanation.ruleCode, "browser"),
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
    { id: "app", label: "Cache Aplikasi", count: counts.app },
    { id: "dev", label: "Cache Developer", count: counts.dev },
    {
      id: "tempSystem",
      label: "File Sementara & Sistem",
      count: counts.tempSystem,
    },
    { id: "shader", label: "Cache GPU", count: counts.shader },
  ];

  const handleSelectFilteredSafe = () => {
    selectItemsByIds(filteredSelectableSafeIds);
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
              disabled={filteredSelectableSafeIds.length === 0}
              onClick={handleSelectFilteredSafe}
            >
              Pilih Aman di Filter (
              {filteredSelectableSafeIds.length.toLocaleString("id-ID")})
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

      {categoryFilter === "dev" ? (
        <div className="trust-strip" role="note">
          Cache developer tidak dicentang otomatis. Jika kamu membersihkannya,
          paket akan diunduh ulang saat proyek dibangun kembali.
        </div>
      ) : null}

      {hasBrowserCache &&
      (categoryFilter === "all" || categoryFilter === "browser") ? (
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
