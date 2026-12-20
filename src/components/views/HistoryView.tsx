import { useState } from "react";

import type { HistoryCategoryBreakdown } from "../../ipc/types";
import { useAppStore } from "../../state/appStore";
import {
  formatBytes,
  formatDeleteModeLabel,
  formatUnixTimestamp,
} from "../../utils/format";

const MAX_HISTORY_ENTRIES = 100;

function getBreakdownChips(
  breakdown?: HistoryCategoryBreakdown,
): Array<{ key: string; label: string; bytes: number }> {
  if (!breakdown) {
    return [];
  }
  const chips: Array<{ key: string; label: string; bytes: number }> = [];
  if (breakdown.junkCount > 0) {
    chips.push({ key: "junk", label: "Sampah", bytes: breakdown.junkBytes });
  }
  if (breakdown.duplicateCount > 0) {
    chips.push({
      key: "duplicate",
      label: "Duplikat",
      bytes: breakdown.duplicateBytes,
    });
  }
  if (breakdown.largeAndAppsCount > 0) {
    chips.push({
      key: "largeAndApps",
      label: "File Besar",
      bytes: breakdown.largeAndAppsBytes,
    });
  }
  if (breakdown.folderMapCount > 0) {
    chips.push({
      key: "folderMap",
      label: "Peta Folder",
      bytes: breakdown.folderMapBytes,
    });
  }
  return chips;
}

export function HistoryView() {
  const { state, refreshDrivesAndHistory, clearHistory } = useAppStore();
  const [confirmingClear, setConfirmingClear] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  const totalReclaimed = state.history.reduce(
    (sum, entry) => sum + entry.reclaimedBytes,
    0,
  );
  const totalSucceeded = state.history.reduce(
    (sum, entry) => sum + entry.succeededCount,
    0,
  );

  const handleConfirmClear = async () => {
    setIsClearing(true);
    setClearError(null);
    try {
      await clearHistory();
      setConfirmingClear(false);
    } catch (error) {
      setClearError(
        error instanceof Error
          ? error.message
          : "Gagal menghapus riwayat pembersihan lokal.",
      );
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div className="workspace-stack">
      <section className="surface-card ledger-control-bar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {state.history.length > 0
              ? `Total ${formatBytes(totalReclaimed)} dilegakan dari ${state.history.length} sesi`
              : "Catatan Pembersihan Lokal"}
          </p>
          <p className="view-toolbar__sub num-tabular">
            {state.history.length > 0
              ? `${totalSucceeded} item diproses (${state.history.length} / ${MAX_HISTORY_ENTRIES} sesi tersimpan). Seluruh riwayat disimpan luring di %LocalAppData%\\LegaEuy.`
              : `0 / ${MAX_HISTORY_ENTRIES} sesi tersimpan. Riwayat pembersihan disimpan luring tanpa daftar path agar tetap ringan.`}
          </p>
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void refreshDrivesAndHistory()}
          >
            Muat Ulang Riwayat
          </button>

          {confirmingClear ? (
            <>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={isClearing}
                onClick={() => void handleConfirmClear()}
              >
                {isClearing ? "Menghapus..." : "Konfirmasi Hapus"}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={isClearing}
                onClick={() => {
                  setConfirmingClear(false);
                  setClearError(null);
                }}
              >
                Batal
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              disabled={state.history.length === 0}
              onClick={() => {
                setClearError(null);
                setConfirmingClear(true);
              }}
            >
              Hapus Semua Riwayat
            </button>
          )}
        </div>
      </section>

      {clearError ? (
        <div className="safety-panel__notice" role="alert">
          {clearError}
        </div>
      ) : null}

      {state.history.length === 0 ? (
        <section className="surface-card empty-state-card">
          <h2 className="empty-state-card__title">
            Belum ada riwayat pembersihan
          </h2>
          <p className="empty-state-card__body">
            Setelah kamu memindahkan file ke Recycle Bin atau menghapusnya
            secara permanen, ringkasan sesi per kategori akan tercatat otomatis
            di halaman ini.
          </p>
        </section>
      ) : (
        <section
          className="ledger-sheet ledger-sheet--auto"
          aria-label="Daftar riwayat sesi pembersihan"
        >
          <ul className="finding-list">
            {state.history.map((entry) => {
              const breakdownChips = getBreakdownChips(entry.categoryBreakdown);
              return (
                <li
                  key={entry.id}
                  className="history-ledger-row history-ledger-row--detailed"
                >
                  <div className="history-ledger-row__main">
                    <span className="history-card__mode">
                      {formatDeleteModeLabel(entry.mode)}
                    </span>
                    <span className="drive-card__fs num-tabular">
                      {formatUnixTimestamp(entry.timestampUnixSec)}
                    </span>
                    <span className="view-toolbar__sub num-tabular">
                      {entry.succeededCount} berhasil
                      {entry.skippedCount > 0
                        ? `, ${entry.skippedCount} dilewati`
                        : ""}
                    </span>
                    <span className="history-card__bytes num-tabular">
                      {formatBytes(entry.reclaimedBytes)} dilegakan
                    </span>
                  </div>

                  {breakdownChips.length > 0 ? (
                    <div
                      className="history-breakdown-row"
                      aria-label="Rincian kategori sesi"
                    >
                      {breakdownChips.map((chip) => (
                        <span
                          key={chip.key}
                          className="folder-map-chip num-tabular"
                        >
                          {chip.label}: {formatBytes(chip.bytes)}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
