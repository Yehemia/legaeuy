import { useMemo } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes, matchesSearchQuery } from "../../utils/format";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { DuplicateGroupCard } from "./DuplicateGroupCard";

export function DuplicatesView() {
  const {
    state,
    selectionSummary,
    startScan,
    selectAllExtraDuplicates,
    clearCategorySelection,
  } = useAppStore();

  const filteredGroups = useMemo(() => {
    if (!state.scanResult) {
      return [];
    }
    return state.scanResult.duplicateGroups.filter((group) =>
      group.members.some((member) =>
        matchesSearchQuery(member, state.searchQuery),
      ),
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

  const totalReclaimable = filteredGroups.reduce(
    (sum, g) => sum + g.reclaimableBytes,
    0,
  );

  return (
    <div className="workspace-stack">
      <section className="surface-card ledger-control-bar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {filteredGroups.length} grup file duplikat (potensi hemat{" "}
            {formatBytes(totalReclaimable)})
          </p>
          <p className="view-toolbar__sub num-tabular">
            Minimal 1 salinan asli di setiap grup selalu dikunci agar tidak ikut
            terhapus. Terpilih:{" "}
            {selectionSummary.byCategory.duplicate.count} salinan (
            {formatBytes(selectionSummary.byCategory.duplicate.bytes)})
          </p>
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            disabled={state.scanResult.duplicateGroups.length === 0}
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

      {filteredGroups.length === 0 ? (
        <section className="surface-card empty-state-card">
          <h2 className="empty-state-card__title">
            Tidak ditemukan file duplikat yang cocok
          </h2>
          <p className="empty-state-card__body">
            {state.searchQuery
              ? "Hapus kata kunci pencarian untuk menampilkan seluruh grup duplikat."
              : "Tidak ada file identik yang melebihi ambang ukuran duplikat pada lokasi yang dipindai."}
          </p>
        </section>
      ) : (
        filteredGroups.map((group) => (
          <DuplicateGroupCard key={group.groupId} group={group} />
        ))
      )}
    </div>
  );
}
