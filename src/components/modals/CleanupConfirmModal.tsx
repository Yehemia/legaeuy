import { useEffect, useRef } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes } from "../../utils/format";
import { CloseIcon } from "../icons/LegaEuyIcons";

export function CleanupConfirmModal() {
  const {
    state,
    selectionSummary,
    openCleanupConfirm,
    executeSelectedCleanup,
  } = useAppStore();

  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const mode = state.pendingCleanupMode;

  useEffect(() => {
    if (!mode) {
      return undefined;
    }
    cancelBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !state.isCleaning) {
        openCleanupConfirm(null);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [mode, openCleanupConfirm, state.isCleaning]);

  if (!mode) {
    return null;
  }

  const isPermanent = mode === "permanent";
  const canSubmit = selectionSummary.totalCount > 0 && !state.isCleaning;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !state.isCleaning) {
          openCleanupConfirm(null);
        }
      }}
    >
      <div
        className="modal-surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cleanup-confirm-title"
      >
        <div className="modal-header">
          <h2 id="cleanup-confirm-title" className="modal-title">
            {isPermanent
              ? "Konfirmasi Hapus Permanen"
              : "Konfirmasi Pindah ke Recycle Bin"}
          </h2>
          <button
            type="button"
            className="btn btn-ghost modal-close-btn"
            aria-label="Tutup dialog konfirmasi"
            disabled={state.isCleaning}
            onClick={() => openCleanupConfirm(null)}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-lead num-tabular">
            Kamu akan memproses{" "}
            <strong>{selectionSummary.totalCount} item</strong> dengan total
            ukuran{" "}
            <strong>{formatBytes(selectionSummary.totalBytes)}</strong> lintas
            kategori berikut:
          </p>

          <dl className="modal-breakdown">
            <dt>File Sampah</dt>
            <dd className="num-tabular">
              {selectionSummary.byCategory.junk.count} item (
              {formatBytes(selectionSummary.byCategory.junk.bytes)})
            </dd>

            <dt>File Duplikat</dt>
            <dd className="num-tabular">
              {selectionSummary.byCategory.duplicate.count} item (
              {formatBytes(selectionSummary.byCategory.duplicate.bytes)})
            </dd>

            <dt>File Besar & Sisa Aplikasi</dt>
            <dd className="num-tabular">
              {selectionSummary.byCategory.largeAndApps.count} item (
              {formatBytes(selectionSummary.byCategory.largeAndApps.bytes)})
            </dd>
          </dl>

          {isPermanent ? (
            <div className="modal-alert modal-alert--danger" role="alert">
              <strong>Peringatan Penghapusan Permanen:</strong> Item yang
              dihapus dengan metode ini langsung dibuang dari disk, tidak masuk
              ke Recycle Bin, dan tidak dapat dipulihkan kembali.
            </div>
          ) : (
            <div className="info-callout" role="note">
              Seluruh item akan dipindahkan ke Recycle Bin Windows sehingga
              masih bisa kamu pulihkan sewaktu-waktu.
            </div>
          )}

          {selectionSummary.fullDeleteDuplicateGroupCount > 0 ? (
            <div className="modal-alert modal-alert--warning" role="alert">
              <strong>Hapus Penuh Grup Duplikat:</strong> Seluruh salinan pada{" "}
              {selectionSummary.fullDeleteDuplicateGroupCount} grup duplikat
              ikut dipilih untuk dihapus tanpa menyisakan salinan asli.
            </div>
          ) : null}

          {selectionSummary.requiresAdmin ? (
            <div className="safety-panel__notice" role="note">
              Daftar ini mencakup folder sisa di lokasi terlindungi (seperti
              Program Files). Windows akan menampilkan jendela persetujuan
              Administrator (UAC) saat eksekusi berjalan.
            </div>
          ) : null}

          {state.isCleaning && state.cleanupProgress ? (
            <div className="info-callout num-tabular" role="status">
              Memproses {state.cleanupProgress.processedCount} dari{" "}
              {state.cleanupProgress.totalCount}:{" "}
              {state.cleanupProgress.currentItemName}
            </div>
          ) : null}

          {state.cleanupError ? (
            <div className="modal-alert modal-alert--danger" role="alert">
              {state.cleanupError}
            </div>
          ) : null}
        </div>

        <div className="modal-footer">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn btn-secondary"
            disabled={state.isCleaning}
            onClick={() => openCleanupConfirm(null)}
          >
            Batal
          </button>
          <button
            type="button"
            className={isPermanent ? "btn btn-danger" : "btn btn-primary"}
            disabled={!canSubmit}
            onClick={() => void executeSelectedCleanup(mode)}
          >
            {state.isCleaning
              ? "Sedang Memproses..."
              : isPermanent
                ? "Hapus Permanen Sekarang"
                : "Pindahkan ke Recycle Bin"}
          </button>
        </div>
      </div>
    </div>
  );
}
