import { useCallback, useRef, useState } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes } from "../../utils/format";
import { CloseIcon } from "../icons/LegaEuyIcons";
import { useModalFocusTrap } from "./useModalFocusTrap";

export function CleanupConfirmModal() {
  const {
    state,
    selectionSummary,
    openCleanupConfirm,
    executeSelectedCleanup,
  } = useAppStore();

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const [confirmedThreatenedKey, setConfirmedThreatenedKey] = useState("");
  const mode = state.pendingCleanupMode;

  const handleClose = useCallback(() => {
    setConfirmedThreatenedKey("");
    openCleanupConfirm(null);
  }, [openCleanupConfirm]);

  useModalFocusTrap({
    isOpen: Boolean(mode),
    dialogRef,
    initialFocusRef: cancelBtnRef,
    canClose: !state.isCleaning,
    onClose: handleClose,
  });

  if (!mode) {
    return null;
  }

  const isPermanent = mode === "permanent";
  const threatenedGroups = selectionSummary.threatenedDuplicateGroups;
  const threatenedKey = threatenedGroups
    .map((g) => g.groupId)
    .sort()
    .join("|");
  const isThreatConfirmed =
    threatenedGroups.length === 0 || confirmedThreatenedKey === threatenedKey;
  const alreadyUnlockedFullCount =
    selectionSummary.fullDeleteDuplicateGroupCount - threatenedGroups.length;
  const canSubmit =
    selectionSummary.totalCount > 0 && !state.isCleaning && isThreatConfirmed;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !state.isCleaning) {
          handleClose();
        }
      }}
    >
      <div
        ref={dialogRef}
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
            onClick={handleClose}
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

            <dt>Peta Folder</dt>
            <dd className="num-tabular">
              {selectionSummary.byCategory.folderMap.count} item (
              {formatBytes(selectionSummary.byCategory.folderMap.bytes)})
            </dd>
          </dl>

          {isPermanent ? (
            <div className="modal-alert modal-alert--danger" role="alert">
              <strong>Peringatan Penghapusan Permanen:</strong> Item yang
              dihapus dengan metode ini langsung dibuang dari disk, tidak masuk
              ke Recycle Bin, dan tidak dapat dipulihkan kembali.
            </div>
          ) : (
            <div className="trust-strip" role="note">
              Seluruh item akan dipindahkan ke Recycle Bin Windows sehingga
              masih bisa kamu pulihkan sewaktu-waktu.
            </div>
          )}

          {threatenedGroups.length > 0 ? (
            <div className="modal-alert modal-alert--warning" role="alert">
              <strong>
                Konfirmasi Hapus Seluruh Salinan Duplikat (
                {threatenedGroups.length} grup):
              </strong>{" "}
              Pilihan folder atau file saat ini mencakup seluruh salinan pada
              grup berikut tanpa menyisakan satu pun salinan asli:
              <ul style={{ margin: "6px 0 10px 18px", padding: 0 }}>
                {threatenedGroups.map((group) => (
                  <li key={group.groupId}>
                    {group.sampleName} ({group.memberCount} salinan)
                  </li>
                ))}
              </ul>
              <label
                style={{
                  display: "flex",
                  alignItems: "flex-start",
                  gap: "8px",
                  cursor: "pointer",
                }}
              >
                <input
                  type="checkbox"
                  checked={confirmedThreatenedKey === threatenedKey}
                  disabled={state.isCleaning}
                  onChange={(event) =>
                    setConfirmedThreatenedKey(
                      event.target.checked ? threatenedKey : "",
                    )
                  }
                />
                <span>
                  Saya mengerti dan menyetujui penghapusan seluruh salinan pada{" "}
                  {threatenedGroups.length} grup duplikat di atas.
                </span>
              </label>
            </div>
          ) : null}

          {alreadyUnlockedFullCount > 0 ? (
            <div className="modal-alert modal-alert--warning" role="alert">
              <strong>Hapus Penuh Grup Duplikat:</strong> Seluruh salinan pada{" "}
              {alreadyUnlockedFullCount} grup duplikat ikut dipilih untuk
              dihapus tanpa menyisakan salinan asli.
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
            <div className="trust-strip num-tabular" role="status">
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
            onClick={handleClose}
          >
            Batal
          </button>
          <button
            type="button"
            className={isPermanent ? "btn btn-danger" : "btn btn-primary"}
            disabled={!canSubmit}
            onClick={() => {
              const extraIds =
                threatenedGroups.length > 0
                  ? threatenedGroups.map((g) => g.groupId)
                  : undefined;
              setConfirmedThreatenedKey("");
              void executeSelectedCleanup(mode, extraIds);
            }}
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
