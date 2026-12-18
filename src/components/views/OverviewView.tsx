import { useAppStore } from "../../state/appStore";
import { formatBytes } from "../../utils/format";
import { SafetyBadge } from "../shared/SafetyBadge";
import { DriveRingCard } from "./DriveRingCard";
import { StorageDistributionCard } from "./StorageDistributionCard";

export interface OverviewViewProps {
  onOpenTargetPicker: () => void;
}

function formatDurationMs(durationMs: number): string {
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return "< 1 mdtk";
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)} mdtk`;
  }
  return `${(durationMs / 1000).toFixed(1)} dtk`;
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
  const hasDrives = state.drives.length > 0;
  const primaryDrive = state.drives[0];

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
            Memuat informasi drive dan pengaturan lokal LegaEuy...
          </p>
        </section>
      ) : null}

      {state.initialError ? (
        <section className="surface-card" role="alert">
          <h2 className="section-heading">Gagal membaca info penyimpanan</h2>
          <p className="hero-summary__subtext" style={{ marginTop: "6px" }}>
            {state.initialError}
          </p>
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

      <div
        className={`overview-workbench${hasDrives ? " overview-workbench--with-drives" : ""}`}
      >
        <div>
          {isScanning ? (
            <section
              className="surface-card surface-card--panel overview-hero-card"
              role="status"
              aria-live="polite"
            >
              <div className="overview-hero-card__top">
                <div className="overview-hero-card__meta-row">
                  <span className="status-tag status-tag--accent">
                    {state.scanProgress?.phase ?? "Menyiapkan pemindai"}
                  </span>
                </div>
                <p className="hero-summary__metric num-tabular">
                  {formatBytes(state.scanProgress?.discoveredBytes ?? 0)}
                </p>
                <p className="hero-summary__subtext num-tabular">
                  {state.scanProgress?.scannedFilesCount ?? 0} file telah
                  diperiksa
                  {state.activeScanTarget ? ` di ${state.activeScanTarget}` : ""}
                  .
                </p>
              </div>

              {state.scanProgress?.currentPath ? (
                <div className="well-box scan-path-well mono-path">
                  {state.scanProgress.currentPath}
                </div>
              ) : null}

              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-danger"
                  onClick={() => void cancelActiveScan()}
                >
                  Batalkan Scan
                </button>
              </div>
            </section>
          ) : state.scanStatus === "error" && state.scanError ? (
            <section
              className="surface-card surface-card--panel overview-hero-card"
              role="alert"
            >
              <div className="overview-hero-card__top">
                <h2 className="hero-summary__title">
                  Pemindaian terhenti karena galat akses
                </h2>
                <p className="hero-summary__subtext">
                  {state.scanError.message}
                </p>
              </div>
              <div className="well-box scan-path-well mono-path">
                {state.scanError.targetPath}
              </div>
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
            <section className="surface-card surface-card--panel overview-hero-card">
              <div className="overview-hero-card__top">
                <div className="overview-hero-card__meta-row">
                  <span className="status-tag status-tag--accent">
                    Potensi ruang aman untuk dilegakan
                  </span>
                  <span className="status-tag num-tabular">
                    Selesai dalam {formatDurationMs(state.scanResult.durationMs)}
                  </span>
                </div>
                <p className="hero-summary__metric num-tabular">
                  {formatBytes(state.scanResult.totalSafeReclaimableBytes)}
                </p>
                <p className="hero-summary__subtext">
                  Hanya File Sampah berstatus Aman Dihapus yang tercentang
                  otomatis. File Duplikat serta File Besar & Aplikasi menunggu
                  tinjauan kamu.
                </p>
              </div>
              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={onOpenTargetPicker}
                >
                  Pindai Drive / Folder Lain
                </button>
              </div>
            </section>
          ) : (
            <section className="surface-card surface-card--panel overview-hero-card">
              <div className="overview-hero-card__top">
                <h2 className="hero-summary__title">
                  Belum ada pemindaian aktif
                </h2>
                <p className="hero-summary__subtext">
                  {primaryDrive
                    ? `Drive ${primaryDrive.mountPoint} menyisakan ${formatBytes(primaryDrive.availableBytes)} dari ${formatBytes(primaryDrive.totalBytes)}. Jalankan Scan Cepat untuk memeriksa Downloads, file sementara, cache browser aman, dan sisa aplikasi.`
                    : "Jalankan Scan Cepat untuk memeriksa Downloads, file sementara, cache browser aman, dan sisa aplikasi."}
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
            </section>
          )}
        </div>

        {hasDrives ? (
          <section
            className="drive-rack"
            aria-label="Kondisi drive penyimpanan"
          >
            <div className="drive-rack__header">
              <h2 className="section-heading">Kondisi Drive Saat Ini</h2>
              <span className="view-toolbar__sub num-tabular">
                {state.drives.length} partisi terdeteksi
              </span>
            </div>
            <div className="drive-rack__list">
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

      {state.scanResult ? (
        <>
          <StorageDistributionCard
            result={state.scanResult}
            onSelectTab={setActiveTab}
          />

          {topReviewItems.length > 0 ? (
            <section
              className="ledger-sheet ledger-sheet--auto"
              aria-label="Temuan terbesar untuk ditinjau cepat"
            >
              <div className="ledger-sheet__header-bar">
                <h2 className="section-heading">Temuan terbesar saat ini</h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setActiveTab("largeAndApps")}
                >
                  Lihat Semua File Besar
                </button>
              </div>
              <ul className="finding-list">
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
      ) : null}
    </div>
  );
}
