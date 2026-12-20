import { useEffect, useState } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes, formatUnixTimestamp } from "../../utils/format";
import { CloseIcon } from "../icons/LegaEuyIcons";
import { SafetyBadge } from "../shared/SafetyBadge";

function isBareDriveRoot(rawPath: string): boolean {
  const trimmed = rawPath.trim().replace(/\//g, "\\").replace(/^\\\\\?\\/, "");
  return /^[A-Za-z]:\\?$/.test(trimmed);
}

export function SafetyPanel() {
  const {
    state,
    focusedItem,
    selectionSummary,
    setInspectorOpen,
    openCleanupConfirm,
    openItemInExplorer,
    openItemUninstaller,
    addExcludedPath,
  } = useAppStore();

  const [excludeNotice, setExcludeNotice] = useState<string | null>(null);
  const [excludeError, setExcludeError] = useState<string | null>(null);

  useEffect(() => {
    if (focusedItem) {
      setExcludeNotice(null);
      setExcludeError(null);
    }
  }, [focusedItem]);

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

  const canClean = selectionSummary.totalCount > 0 && !state.isCleaning;
  const canExcludeFocused =
    focusedItem !== null &&
    focusedItem.path.trim().length > 0 &&
    !isBareDriveRoot(focusedItem.path) &&
    focusedItem.explanation.ruleCode !== "SR-SYS-WIN";

  const handleExcludeFocused = async () => {
    if (!focusedItem) {
      return;
    }
    setExcludeNotice(null);
    setExcludeError(null);
    try {
      await addExcludedPath(focusedItem.path);
      setExcludeNotice(
        `"${focusedItem.displayName}" ditambahkan ke Daftar Pengecualian dan tidak akan ikut dipindai atau dihapus.`,
      );
    } catch (error) {
      setExcludeError(
        error instanceof Error
          ? error.message
          : "Gagal menambahkan item ke Daftar Pengecualian.",
      );
    }
  };

  return (
    <aside
      id="legaeuy-safety-panel"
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
        {excludeNotice ? (
          <div className="settings-feedback safety-panel__status" role="status">
            {excludeNotice}
          </div>
        ) : null}

        {excludeError ? (
          <div className="safety-panel__notice" role="alert">
            {excludeError}
          </div>
        ) : null}

        {!focusedItem ? (
          <div className="safety-panel__empty">
            <p className="safety-panel__empty-title">
              Pilih item untuk melihat alasan keamanannya
            </p>
            <p style={{ margin: 0 }}>
              Klik salah satu baris temuan atau gunakan tombol panah di daftar
              tengah. LegaEuy menjelaskan asal file, aplikasi pemiliknya, dan
              dampak sebelum kamu menghapus apa pun.
            </p>
          </div>
        ) : (
          <>
            <div className="safety-panel__status-row">
              <SafetyBadge
                level={focusedItem.safetyLevel}
                ruleCode={focusedItem.explanation.ruleCode}
              />
              <span className="safety-panel__size-chip num-tabular">
                {formatBytes(focusedItem.sizeBytes)}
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
            </dl>

            <div className="safety-panel__path-block">
              <span className="safety-panel__path-label">Lokasi Berkas</span>
              <div className="well-box safety-panel__path-well mono-path">
                {focusedItem.path}
              </div>
            </div>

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

              {canExcludeFocused ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  onClick={() => void handleExcludeFocused()}
                >
                  Kecualikan dari Scan
                </button>
              ) : null}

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
        {selectionSummary.totalCount > 0 ? (
          <div className="safety-panel__breakdown num-tabular">
            {selectionSummary.byCategory.junk.count > 0 ? (
              <span className="safety-panel__cat-chip">
                Sampah: {selectionSummary.byCategory.junk.count}
              </span>
            ) : null}
            {selectionSummary.byCategory.duplicate.count > 0 ? (
              <span className="safety-panel__cat-chip">
                Duplikat: {selectionSummary.byCategory.duplicate.count}
              </span>
            ) : null}
            {selectionSummary.byCategory.largeAndApps.count > 0 ? (
              <span className="safety-panel__cat-chip">
                Besar: {selectionSummary.byCategory.largeAndApps.count}
              </span>
            ) : null}
            {selectionSummary.byCategory.folderMap.count > 0 ? (
              <span className="safety-panel__cat-chip">
                Peta Folder: {selectionSummary.byCategory.folderMap.count}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="safety-panel__summary-row">
          <span className="safety-panel__summary-label num-tabular">
            {selectionSummary.totalCount} item terpilih lintas kategori
          </span>
          <span className="safety-panel__summary-size num-tabular">
            {formatBytes(selectionSummary.totalBytes)}
          </span>
        </div>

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
            className="btn btn-danger-outline btn-block"
            disabled={!canClean}
            onClick={() => openCleanupConfirm("permanent")}
          >
            Hapus Permanen...
          </button>
        </div>
      </footer>
    </aside>
  );
}
