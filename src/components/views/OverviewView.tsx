import { useAppStore } from "../../state/appStore";
import { formatBytes } from "../../utils/format";
import { SafetyBadge } from "../shared/SafetyBadge";
import { DriveRingCard } from "./DriveRingCard";
import { StorageDistributionCard } from "./StorageDistributionCard";

export interface OverviewViewProps {
  onOpenTargetPicker: () => void;
}

export function OverviewView({ onOpenTargetPicker }: OverviewViewProps) {
  const {
    state,
    setActiveTab,
    focusItem,
    startScan,
    cancelActiveScan,
    refreshDrivesAndHistory,
  } = useAppStore();

  const isScanning = state.scanStatus === "scanning";

  const topReviewItems = state.scanResult
    ? [
        ...state.scanResult.junkItems,
        ...state.scanResult.largeAndAppItems,
      ]
        .sort((a, b) => b.sizeBytes - a.sizeBytes)
        .slice(0, 6)
    : [];

  return (
    <div className="workspace-stack">
      {state.isLoadingInitial ? (
        <section className="surface-card" role="status">
          <p style={{ margin: 0 }}>
            Memuat informasi drive dan pengaturan lokal Selaruang...
          </p>
        </section>
      ) : null}

      {state.initialError ? (
        <section className="surface-card" role="alert">
          <h3 className="section-heading">Gagal membaca info penyimpanan</h3>
          <p className="hero-summary__subtext">{state.initialError}</p>
          <div style={{ marginTop: "12px" }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void refreshDrivesAndHistory()}
            >
              Muat Ulang
            </button>
          </div>
        </section>
      ) : null}

      {isScanning ? (
        <section
          className="surface-card surface-card--panel"
          role="status"
          aria-live="polite"
        >
          <div className="hero-summary">
            <div>
              <p className="hero-summary__eyebrow">
                Sedang memindai:{" "}
                {state.scanProgress?.phase ?? "Menyiapkan pemindai"}
              </p>
              <p className="hero-summary__metric num-tabular">
                {formatBytes(state.scanProgress?.discoveredBytes ?? 0)}
              </p>
              <p className="hero-summary__subtext num-tabular">
                {state.scanProgress?.scannedFilesCount ?? 0} file telah
                diperiksa
                {state.activeScanTarget ? ` di ${state.activeScanTarget}` : ""}.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void cancelActiveScan()}
            >
              Batalkan Scan
            </button>
          </div>

          {state.scanProgress?.currentPath ? (
            <p className="mono-path scan-current-path">
              {state.scanProgress.currentPath}
            </p>
          ) : null}
        </section>
      ) : state.scanStatus === "error" && state.scanError ? (
        <section className="surface-card surface-card--panel" role="alert">
          <h3 className="section-heading">
            Pemindaian terhenti karena galat akses
          </h3>
          <p className="hero-summary__subtext">{state.scanError.message}</p>
          <p className="mono-path">{state.scanError.targetPath}</p>
          <div className="action-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void startScan("quick")}
            >
              Ulangi Scan Cepat
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenTargetPicker}
            >
              Pilih Lokasi Lain
            </button>
          </div>
        </section>
      ) : state.scanResult ? (
        <>
          <section className="surface-card surface-card--panel">
            <div className="hero-summary">
              <div>
                <p className="hero-summary__eyebrow">
                  Potensi ruang aman untuk dilegakan
                </p>
                <p className="hero-summary__metric num-tabular">
                  {formatBytes(state.scanResult.totalSafeReclaimableBytes)}
                </p>
                <p className="hero-summary__subtext">
                  Hanya File Sampah berstatus Aman Dihapus yang tercentang
                  otomatis. File Duplikat serta File Besar & Aplikasi menunggu
                  tinjauan kamu.
                </p>
              </div>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onOpenTargetPicker}
              >
                Pindai Drive / Folder Lain
              </button>
            </div>
          </section>

          <StorageDistributionCard
            result={state.scanResult}
            onSelectTab={setActiveTab}
          />

          {topReviewItems.length > 0 ? (
            <section
              className="surface-card"
              aria-label="Temuan terbesar untuk ditinjau cepat"
            >
              <div className="dist-card__header">
                <h3 className="section-heading">Temuan terbesar saat ini</h3>
                <button
                  type="button"
                  className="btn btn-ghost"
                  onClick={() => setActiveTab("largeAndApps")}
                >
                  Lihat Semua File Besar
                </button>
              </div>
              <ul className="finding-list" style={{ marginTop: "12px" }}>
                {topReviewItems.map((item) => {
                  const isFocused = state.focusedItemId === item.id;
                  return (
                    <li
                      key={item.id}
                      className={`finding-row finding-row--compact${isFocused ? " finding-row--focused" : ""}`}
                    >
                      <button
                        type="button"
                        className="finding-row__select-btn"
                        aria-pressed={isFocused}
                        onClick={() => focusItem(item.id)}
                      >
                        <span className="finding-row__name">
                          {item.displayName}
                        </span>
                        <span className="finding-row__path">
                          {item.parentDir || item.path}
                        </span>
                      </button>
                      <SafetyBadge
                        level={item.safetyLevel}
                        ruleCode={item.explanation.ruleCode}
                      />
                      <span className="finding-row__size num-tabular">
                        {formatBytes(item.sizeBytes)}
                      </span>
                    </li>
                  );
                })}
              </ul>
            </section>
          ) : null}
        </>
      ) : (
        <section className="surface-card surface-card--panel">
          <div className="hero-summary">
            <div>
              <p className="hero-summary__eyebrow">Belum Ada Pemindaian</p>
              <h3 className="section-heading" style={{ fontSize: "1.25rem" }}>
                Belum ada pemindaian aktif
              </h3>
              <p className="hero-summary__subtext">
                Jalankan Scan Cepat untuk memeriksa Downloads, file sementara,
                cache browser aman, dan sisa aplikasi.
              </p>
            </div>
            <div className="action-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startScan("quick")}
              >
                Jalankan Scan Cepat
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onOpenTargetPicker}
              >
                Pilih Drive / Folder
              </button>
            </div>
          </div>
        </section>
      )}

      {state.drives.length > 0 ? (
        <section aria-label="Kondisi drive penyimpanan">
          <h3 className="section-heading" style={{ marginBottom: "12px" }}>
            Kondisi Drive Saat Ini
          </h3>
          <div className="drive-grid">
            {state.drives.map((drive) => (
              <DriveRingCard
                key={drive.mountPoint}
                drive={drive}
                isScanning={isScanning}
                onScanDrive={(mountPoint) =>
                  void startScan("deepDrive", mountPoint)
                }
              />
            ))}
          </div>
        </section>
      ) : null}
    </div>
  );
}
