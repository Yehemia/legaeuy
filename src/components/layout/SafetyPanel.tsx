import { useEffect } from "react";

import { useAppStore } from "../../state/appStore";
import {
  formatBytes,
  formatDeleteModeLabel,
  formatSafetyLabel,
  formatUnixTimestamp,
} from "../../utils/format";
import { CloseIcon, SafetyStatusIcon } from "../icons/SelaruangIcons";

export function SafetyPanel() {
  const {
    state,
    focusedItem,
    selectionSummary,
    setInspectorOpen,
    openCleanupConfirm,
    executeSelectedCleanup,
    openItemInExplorer,
    openItemUninstaller,
  } = useAppStore();

  // Close responsive drawer on Escape (R-26, R-32)
  useEffect(() => {
    if (!state.isInspectorOpen) {
      return undefined;
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setInspectorOpen(false);
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [setInspectorOpen, state.isInspectorOpen]);

  const badgeModifier =
    focusedItem?.safetyLevel === "safeToDelete"
      ? "safety-badge--safe"
      : focusedItem?.safetyLevel === "checkFirst"
        ? "safety-badge--check"
        : "safety-badge--locked";

  const canClean = selectionSummary.totalCount > 0 && !state.isCleaning;

  return (
    <aside
      id="selaruang-safety-panel"
      className={`safety-panel${state.isInspectorOpen ? " safety-panel--open" : ""}`}
      aria-label="Panel Penjelasan Keamanan"
    >
      <div className="safety-panel__header">
        <h2 className="safety-panel__heading">Panel Keamanan</h2>
        <button
          type="button"
          className="btn btn-ghost safety-panel__close"
          aria-label="Tutup Panel Keamanan"
          onClick={() => setInspectorOpen(false)}
        >
          <CloseIcon />
        </button>
      </div>

      <div className="safety-panel__body">
        {!focusedItem ? (
          <div className="safety-panel__empty">
            <p className="safety-panel__empty-title">
              Pilih item untuk melihat alasan keamanannya
            </p>
            <p style={{ margin: 0 }}>
              Klik salah satu baris temuan atau gunakan tombol panah di daftar
              tengah. Selaruang menjelaskan asal file, aplikasi pemiliknya, dan
              dampak sebelum kamu menghapus apa pun.
            </p>
          </div>
        ) : (
          <>
            <div>
              <span className={`safety-badge ${badgeModifier}`}>
                <SafetyStatusIcon level={focusedItem.safetyLevel} />
                {formatSafetyLabel(
                  focusedItem.safetyLevel,
                  focusedItem.explanation.ruleCode,
                )}
              </span>
            </div>

            <h3 className="safety-panel__item-name">
              {focusedItem.displayName}
            </h3>

            <section
              className="safety-panel__explain-box"
              aria-label="Alasan klasifikasi keamanan"
            >
              <p className="safety-panel__headline">
                {focusedItem.explanation.headline}
              </p>
              <p className="safety-panel__detail">
                {focusedItem.explanation.detail}
              </p>
            </section>

            <dl className="safety-panel__meta">
              <dt>Ukuran Fisik</dt>
              <dd className="num-tabular">
                {formatBytes(focusedItem.sizeBytes)}
              </dd>

              {focusedItem.explanation.owningAppName ? (
                <>
                  <dt>Aplikasi</dt>
                  <dd>{focusedItem.explanation.owningAppName}</dd>
                </>
              ) : null}

              {focusedItem.explanation.owningPublisher ? (
                <>
                  <dt>Penerbit</dt>
                  <dd>{focusedItem.explanation.owningPublisher}</dd>
                </>
              ) : null}

              <dt>Diubah</dt>
              <dd className="num-tabular">
                {formatUnixTimestamp(focusedItem.modifiedUnixSec)}
              </dd>

              <dt>Kode Aturan</dt>
              <dd className="mono-path">{focusedItem.explanation.ruleCode}</dd>

              <dt>Lokasi</dt>
              <dd className="mono-path">{focusedItem.path}</dd>
            </dl>

            {focusedItem.explanation.isCloudSynced ? (
              <div className="safety-panel__notice" role="note">
                File ini tersimpan di folder sinkronisasi cloud (OneDrive).
                Menghapus salinan lokal dapat memengaruhi salinan di cloud.
              </div>
            ) : null}

            {focusedItem.explanation.requiresAdminToClean ? (
              <div className="safety-panel__notice" role="note">
                Lokasi ini dilindungi Windows. Saat dibersihkan, Windows akan
                meminta persetujuan izin Administrator (UAC).
              </div>
            ) : null}

            {focusedItem.associatedProcess ? (
              <div className="safety-panel__notice" role="note">
                Jika {focusedItem.associatedProcess} masih terbuka saat
                pembersihan berjalan, folder cache ini akan dilewati secara utuh
                agar sesi browser tidak terganggu.
              </div>
            ) : null}

            <div className="safety-panel__actions">
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => void openItemInExplorer(focusedItem.path)}
              >
                Buka di Explorer
              </button>

              {focusedItem.explanation.canOpenUninstaller ? (
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() =>
                    void openItemUninstaller(
                      focusedItem.explanation.owningAppName,
                    )
                  }
                >
                  Buka Pengaturan Uninstall Windows
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>

      <footer className="safety-panel__footer">
        <div className="safety-panel__summary-row">
          <span className="safety-panel__summary-label num-tabular">
            {selectionSummary.totalCount} item terpilih lintas kategori
          </span>
          <span className="safety-panel__summary-size num-tabular">
            {formatBytes(selectionSummary.totalBytes)}
          </span>
        </div>

        {state.isCleaning && state.cleanupProgress ? (
          <div className="safety-panel__confirm-box" role="status">
            <span>
              Membersihkan {state.cleanupProgress.processedCount} dari{" "}
              {state.cleanupProgress.totalCount}:{" "}
              {state.cleanupProgress.currentItemName}
            </span>
          </div>
        ) : null}

        {state.cleanupError ? (
          <div className="safety-panel__notice" role="alert">
            {state.cleanupError}
          </div>
        ) : null}

        {state.pendingCleanupMode ? (
          <div className="safety-panel__confirm-box" role="region" aria-label="Konfirmasi pembersihan">
            <strong>
              Konfirmasi {formatDeleteModeLabel(state.pendingCleanupMode)}
            </strong>
            <span className="num-tabular">
              Sampah: {selectionSummary.byCategory.junk.count} | Duplikat:{" "}
              {selectionSummary.byCategory.duplicate.count} | Besar & Aplikasi:{" "}
              {selectionSummary.byCategory.largeAndApps.count}
            </span>
            {state.pendingCleanupMode === "permanent" ? (
              <span>
                Peringatan: file yang dihapus permanen tidak masuk Recycle Bin
                dan tidak dapat dipulihkan.
              </span>
            ) : null}
            {selectionSummary.requiresAdmin ? (
              <span>
                Antrean mencakup folder terlindungi. Windows akan menampilkan
                jendela izin UAC.
              </span>
            ) : null}
            <div className="safety-panel__confirm-actions">
              <button
                type="button"
                className={
                  state.pendingCleanupMode === "permanent"
                    ? "btn btn-danger btn-block"
                    : "btn btn-primary btn-block"
                }
                disabled={!canClean}
                onClick={() =>
                  void executeSelectedCleanup(state.pendingCleanupMode!)
                }
              >
                Lanjutkan
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                disabled={state.isCleaning}
                onClick={() => openCleanupConfirm(null)}
              >
                Batal
              </button>
            </div>
          </div>
        ) : (
          <div className="safety-panel__cta-stack">
            <button
              type="button"
              className="btn btn-primary btn-block"
              disabled={!canClean}
              onClick={() => openCleanupConfirm("recycleBin")}
            >
              Pindah ke Recycle Bin
            </button>
            <button
              type="button"
              className="btn btn-danger btn-block"
              disabled={!canClean}
              onClick={() => openCleanupConfirm("permanent")}
            >
              Hapus Permanen...
            </button>
          </div>
        )}
      </footer>
    </aside>
  );
}
