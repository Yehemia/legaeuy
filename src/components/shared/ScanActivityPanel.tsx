import { useEffect, useState } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes } from "../../utils/format";

const PHASE_LABELS: Record<string, string> = {
  junk: "Memindai File Sampah",
  large_and_apps: "Memeriksa Aplikasi & Unduhan",
  scanning_files: "Membaca Berkas & Folder",
  duplicates: "Mencocokkan File Duplikat (BLAKE3)",
};

function formatPhaseLabel(rawPhase?: string): string {
  if (!rawPhase) {
    return "Menyiapkan pemindai";
  }
  return PHASE_LABELS[rawPhase] ?? rawPhase;
}

function formatClockDuration(totalSeconds: number): string {
  const safeSec = Math.max(0, Math.floor(totalSeconds));
  const hours = Math.floor(safeSec / 3600);
  const mins = Math.floor((safeSec % 3600) / 60);
  const secs = safeSec % 60;
  const pad = (n: number) => String(n).padStart(2, "0");

  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`;
  }
  return `${pad(mins)}:${pad(secs)}`;
}

function formatRemainingEstimate(seconds: number): string {
  const safeSec = Math.max(1, Math.ceil(seconds));
  if (safeSec < 60) {
    return `~${safeSec} dtk`;
  }
  const mins = Math.floor(safeSec / 60);
  const remSec = safeSec % 60;
  if (mins < 60) {
    return remSec > 0 ? `~${mins} mnt ${remSec} dtk` : `~${mins} mnt`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0 ? `~${hours} jam ${remMins} mnt` : `~${hours} jam`;
}

export function ScanActivityPanel() {
  const { state, cancelActiveScan } = useAppStore();
  const [fallbackStartMs] = useState(() => Date.now());
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    setNowMs(Date.now());
    const timer = window.setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [state.activeScanId]);

  const startedAtMs = state.scanStartedAtMs ?? fallbackStartMs;
  const localElapsedSec = Math.max(0, Math.floor((nowMs - startedAtMs) / 1000));
  const backendElapsedSec =
    typeof state.scanProgress?.elapsedMs === "number"
      ? Math.floor(state.scanProgress.elapsedMs / 1000)
      : 0;
  const elapsedSec = Math.max(localElapsedSec, backendElapsedSec);

  const phaseLabel = formatPhaseLabel(state.scanProgress?.phase);
  const discoveredBytes = state.scanProgress?.discoveredBytes ?? 0;
  const scannedCount = state.scanProgress?.scannedFilesCount ?? 0;
  const currentPath = state.scanProgress?.currentPath ?? "";
  const estimatedRemainingSec = state.scanProgress?.estimatedRemainingSec;
  const phaseProgressPercent = state.scanProgress?.phaseProgressPercent;

  const filesPerSec =
    elapsedSec >= 1 && scannedCount > 0
      ? Math.round(scannedCount / elapsedSec)
      : null;

  const hasDeterminateProgress = typeof phaseProgressPercent === "number";
  const clampedPercent = hasDeterminateProgress
    ? Math.max(2, Math.min(100, phaseProgressPercent))
    : 0;

  return (
    <section
      className="surface-card surface-card--panel overview-hero-card scan-active-card"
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
              {phaseLabel}
            </span>
            <span className="status-tag num-tabular">
              Durasi {formatClockDuration(elapsedSec)}
            </span>
            {typeof estimatedRemainingSec === "number" ? (
              <span className="status-tag status-tag--accent num-tabular">
                Estimasi sisa {formatRemainingEstimate(estimatedRemainingSec)}
                {hasDeterminateProgress ? ` (${phaseProgressPercent}%)` : ""}
              </span>
            ) : hasDeterminateProgress ? (
              <span className="status-tag num-tabular">
                Progres tahap {phaseProgressPercent}%
              </span>
            ) : (
              <span className="status-tag">
                Estimasi sisa dihitung saat mencocokkan duplikat
              </span>
            )}
          </div>
          <p className="hero-summary__metric num-tabular">
            {formatBytes(discoveredBytes)}
          </p>
          <p className="hero-summary__subtext num-tabular">
            {scannedCount.toLocaleString("id-ID")} file telah diperiksa
            {filesPerSec !== null
              ? ` (${filesPerSec.toLocaleString("id-ID")} file/dtk)`
              : ""}
            {state.activeScanTarget ? ` di ${state.activeScanTarget}` : ""}.
          </p>
        </div>
      </div>

      <div
        className="well-box scan-track"
        aria-hidden={!hasDeterminateProgress}
        role={hasDeterminateProgress ? "progressbar" : undefined}
        aria-valuenow={hasDeterminateProgress ? phaseProgressPercent : undefined}
        aria-valuemin={hasDeterminateProgress ? 0 : undefined}
        aria-valuemax={hasDeterminateProgress ? 100 : undefined}
        aria-label={
          hasDeterminateProgress ? "Progres tahap pencocokan duplikat" : undefined
        }
      >
        <span
          className={
            hasDeterminateProgress
              ? "scan-track__bar scan-track__bar--determinate"
              : "scan-track__bar"
          }
          style={
            hasDeterminateProgress
              ? { transform: `scaleX(${clampedPercent / 100})` }
              : undefined
          }
        />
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
          disabled={state.isCancellingScan}
          onClick={() => void cancelActiveScan()}
        >
          {state.isCancellingScan ? "Membatalkan Scan..." : "Batalkan Scan"}
        </button>
      </div>
    </section>
  );
}
