import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import { SafetyBadge } from "../shared/SafetyBadge";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { DriveRingCard } from "./DriveRingCard";
import { StorageDistributionCard } from "./StorageDistributionCard";

export interface OverviewViewProps {
  onOpenTargetPicker: () => void;
}

function formatDurationMs(durationMs: number, isId: boolean): string {
  const msUnit = isId ? "mdtk" : "ms";
  const secUnit = isId ? "dtk" : "s";
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return `< 1 ${msUnit}`;
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)} ${msUnit}`;
  }
  return `${(durationMs / 1000).toFixed(1)} ${secUnit}`;
}

export function OverviewView({ onOpenTargetPicker }: OverviewViewProps) {
  const {
    state,
    setActiveTab,
    focusItem,
    startScan,
    refreshDrivesAndHistory,
  } = useAppStore();
  const { lang, t, formatBytes } = useI18n();
  const isId = lang === "id";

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
            {isId
              ? "Memuat informasi drive dan pengaturan lokal LegaEuy..."
              : "Loading drive details and local LegaEuy settings..."}
          </p>
        </section>
      ) : null}

      {state.initialError ? (
        <section className="surface-card" role="alert">
          <h2 className="section-heading">
            {isId
              ? "Gagal membaca info penyimpanan"
              : "Failed to read storage info"}
          </h2>
          <p className="hero-summary__subtext" style={{ marginTop: "6px" }}>
            {state.initialError}
          </p>
          <div style={{ marginTop: "12px" }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void refreshDrivesAndHistory()}
            >
              {isId ? "Muat Ulang" : "Reload"}
            </button>
          </div>
        </section>
      ) : null}

      <div
        className={`overview-workbench${hasDrives ? " overview-workbench--with-drives" : ""}`}
      >
        <div>
          {isScanning ? (
            <ScanActivityPanel />
          ) : state.scanStatus === "error" && state.scanError ? (
            <section
              className="surface-card surface-card--panel overview-hero-card"
              role="alert"
            >
              <div className="overview-hero-card__top">
                <h2 className="hero-summary__title">
                  {t.overview.quickErrorPrefix}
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
                  {t.common.retry}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={onOpenTargetPicker}
                >
                  {t.common.chooseOtherLocation}
                </button>
              </div>
            </section>
          ) : state.scanResult ? (
            <section className="surface-card surface-card--panel overview-hero-card">
              <div className="overview-hero-card__top">
                <div className="overview-hero-card__meta-row">
                  <span className="status-tag status-tag--accent">
                    {t.overview.totalSafeReclaimable}
                  </span>
                  <span className="status-tag num-tabular">
                    {formatDurationMs(state.scanResult.durationMs, isId)}
                  </span>
                </div>
                <p className="hero-summary__metric num-tabular">
                  {formatBytes(state.scanResult.totalSafeReclaimableBytes)}
                </p>
                <p className="hero-summary__subtext">
                  {t.overview.totalSafeNote}
                </p>
              </div>
              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void startScan("quick")}
                >
                  {t.overview.rescanQuick}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={onOpenTargetPicker}
                >
                  {t.overview.chooseDriveOrFolder}
                </button>
              </div>
            </section>
          ) : (
            <section className="surface-card surface-card--panel overview-hero-card">
              <div className="overview-hero-card__top">
                <h2 className="hero-summary__title">
                  {t.overview.heroTitleEmpty}
                </h2>
                <p className="hero-summary__subtext">
                  {primaryDrive
                    ? isId
                      ? `Drive ${primaryDrive.mountPoint} menyisakan ${formatBytes(primaryDrive.availableBytes)} dari ${formatBytes(primaryDrive.totalBytes)}. ${t.overview.heroSubtitleEmpty}`
                      : `Drive ${primaryDrive.mountPoint} has ${formatBytes(primaryDrive.availableBytes)} free of ${formatBytes(primaryDrive.totalBytes)}. ${t.overview.heroSubtitleEmpty}`
                    : t.overview.heroSubtitleEmpty}
                </p>
              </div>
              <div className="action-row">
                <button
                  type="button"
                  className="btn btn-primary"
                  onClick={() => void startScan("quick")}
                >
                  {t.overview.runQuickScan}
                </button>
                <button
                  type="button"
                  className="btn btn-secondary"
                  onClick={onOpenTargetPicker}
                >
                  {t.overview.chooseDriveOrFolder}
                </button>
              </div>
            </section>
          )}
        </div>

        {hasDrives ? (
          <section
            className="drive-rack"
            aria-label={t.overview.drivesHeading}
          >
            <div className="drive-rack__header">
              <h2 className="section-heading">{t.overview.drivesHeading}</h2>
              <span className="view-toolbar__sub num-tabular">
                {state.drives.length}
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
              aria-label={t.overview.reviewChecklistHeading}
            >
              <div className="ledger-sheet__header-bar">
                <h2 className="section-heading">
                  {t.overview.reviewChecklistHeading}
                </h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => setActiveTab("largeAndApps")}
                >
                  {isId ? "Lihat Semua" : "View All"}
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
