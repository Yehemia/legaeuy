import { useMemo } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes, matchesSearchQuery } from "../../utils/format";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { VirtualFileList } from "../shared/VirtualFileList";

export function JunkView() {
  const {
    state,
    selectionSummary,
    startScan,
    selectAllSafeJunk,
    clearCategorySelection,
  } = useAppStore();

  const filteredItems = useMemo(() => {
    if (!state.scanResult) {
      return [];
    }
    return state.scanResult.junkItems.filter((item) =>
      matchesSearchQuery(item, state.searchQuery),
    );
  }, [state.scanResult, state.searchQuery]);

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

  return (
    <div className="ledger-view-layout">
      <section className="surface-card ledger-control-bar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {filteredItems.length} item file sampah (
            {formatBytes(totalJunkBytes)})
          </p>
          <p className="view-toolbar__sub num-tabular">
            Terpilih di kategori ini: {selectionSummary.byCategory.junk.count}{" "}
            item ({formatBytes(selectionSummary.byCategory.junk.bytes)})
          </p>
        </div>

        <div className="action-row">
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
          state.searchQuery
            ? "Ubah atau hapus kata kunci pencarian untuk melihat seluruh temuan sampah."
            : "Tidak ditemukan file sampah baru pada area yang dipindai."
        }
      />
    </div>
  );
}
