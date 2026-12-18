import { useAppStore } from "../../state/appStore";
import { formatBytes } from "../../utils/format";

export function ScanActivityPanel() {
  const { state, cancelActiveScan, toggleScanMotionPaused } = useAppStore();
  const phase = state.scanProgress?.phase ?? "Menyiapkan pemindai";
  const discoveredBytes = state.scanProgress?.discoveredBytes ?? 0;
  const scannedCount = state.scanProgress?.scannedFilesCount ?? 0;
  const currentPath = state.scanProgress?.currentPath ?? "";
  const isPaused = state.isScanMotionPaused;

  return (
    <section
      className={`surface-card surface-card--panel overview-hero-card scan-active-card${
        isPaused ? " scan-active-card--motion-paused" : ""
      }`}
      role="status"
      aria-live="polite"
    >
      <div className="scan-active-card__header">
        <div className="scan-emblem" aria-hidden="true">
          <svg
            width="36"
            height="36"
            viewBox="0 0 44 44"
            fill="none"
            className="scan-emblem__svg"
          >
            <path
              d="M6 12.5C6 10.8 7.3 9.5 9 9.5H17.2L20.4 13H35C36.7 13 38 14.3 38 16V31.5C38 33.2 36.7 34.5 35 34.5H9C7.3 34.5 6 33.2 6 31.5V12.5Z"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinejoin="round"
            />
            <path
              d="M12.5 20.5H31.5M12.5 25.5H26.5M12.5 30H21"
              stroke="currentColor"
              strokeOpacity="0.4"
              strokeWidth="1.6"
              strokeLinecap="round"
            />
          </svg>
          <span className="scan-emblem__beam" />
        </div>

        <div className="overview-hero-card__top">
          <div className="overview-hero-card__meta-row">
            <span className="status-tag status-tag--accent">
              <span className="scan-phase-indicator" aria-hidden="true" />
              {phase}
            </span>
          </div>
          <p className="hero-summary__metric num-tabular">
            {formatBytes(discoveredBytes)}
          </p>
          <p className="hero-summary__subtext num-tabular">
            {scannedCount.toLocaleString("id-ID")} file telah diperiksa
            {state.activeScanTarget ? ` di ${state.activeScanTarget}` : ""}.
          </p>
        </div>
      </div>

      <div className="well-box scan-track" aria-hidden="true">
        <span className="scan-track__bar" />
      </div>

      <div className="well-box scan-path-well scan-path-well--active mono-path">
        <span className="scan-path-well__label">Membaca</span>
        <span className="scan-path-well__text">
          {currentPath || "Membuka direktori target..."}
        </span>
      </div>

      <div className="action-row">
        <button
          type="button"
          className="btn btn-danger"
          onClick={() => void cancelActiveScan()}
        >
          Batalkan Scan
        </button>
        <button
          type="button"
          className="btn btn-secondary"
          aria-pressed={isPaused}
          onClick={toggleScanMotionPaused}
        >
          {isPaused ? "Lanjutkan Animasi" : "Jeda Animasi"}
        </button>
      </div>
    </section>
  );
}
