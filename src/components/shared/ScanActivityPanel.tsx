import { useEffect, useState } from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";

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

function formatRemainingEstimate(seconds: number, isId: boolean): string {
  const safeSec = Math.max(1, Math.ceil(seconds));
  const secUnit = isId ? "dtk" : "s";
  const minUnit = isId ? "mnt" : "m";
  const hrUnit = isId ? "jam" : "h";
  if (safeSec < 60) {
    return `~${safeSec} ${secUnit}`;
  }
  const mins = Math.floor(safeSec / 60);
  const remSec = safeSec % 60;
  if (mins < 60) {
    return remSec > 0
      ? `~${mins} ${minUnit} ${remSec} ${secUnit}`
      : `~${mins} ${minUnit}`;
  }
  const hours = Math.floor(mins / 60);
  const remMins = mins % 60;
  return remMins > 0
    ? `~${hours} ${hrUnit} ${remMins} ${minUnit}`
    : `~${hours} ${hrUnit}`;
}

export function ScanActivityPanel() {
  const { state, cancelActiveScan } = useAppStore();
  const { lang, t, formatBytes } = useI18n();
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

  const rawPhase = state.scanProgress?.phase;
  const phaseLabel =
    rawPhase === "junk"
      ? t.scanActivity.phaseJunk
      : rawPhase === "large_and_apps"
        ? t.scanActivity.phaseLargeAndApps
        : rawPhase === "scanning_files"
          ? t.scanActivity.phaseScanningFiles
          : rawPhase === "duplicates"
            ? t.scanActivity.phaseDuplicates
            : rawPhase || t.scanActivity.phasePreparing;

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
  const locale = lang === "id" ? "id-ID" : "en-US";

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
              {t.scanActivity.durationLabel(formatClockDuration(elapsedSec))}
            </span>
            {typeof estimatedRemainingSec === "number" ? (
              <span className="status-tag status-tag--accent num-tabular">
                {t.scanActivity.etaRemaining(
                  formatRemainingEstimate(estimatedRemainingSec, lang === "id"),
                )}
                {hasDeterminateProgress ? ` (${phaseProgressPercent}%)` : ""}
              </span>
            ) : hasDeterminateProgress ? (
              <span className="status-tag num-tabular">
                {phaseProgressPercent}%
              </span>
            ) : (
              <span className="status-tag">
                {t.scanActivity.etaCalculating}
              </span>
            )}
          </div>
          <p className="hero-summary__metric num-tabular">
            {formatBytes(discoveredBytes)}
          </p>
          <p className="hero-summary__subtext num-tabular">
            {filesPerSec !== null
              ? t.scanActivity.filesChecked(
                  scannedCount.toLocaleString(locale),
                  filesPerSec.toLocaleString(locale),
                )
              : `${scannedCount.toLocaleString(locale)} ${
                  lang === "id" ? "file telah diperiksa" : "files inspected"
                }.`}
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
          hasDeterminateProgress ? t.scanActivity.phaseDuplicates : undefined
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
        <span className="scan-phase-indicator" aria-hidden="true" />
        <span className="scan-path-well__label">
          {t.scanActivity.readingPrefix}
        </span>
        <span className="scan-path-well__text">
          {currentPath || t.scanActivity.startingLabel}
        </span>
      </div>

      <div className="action-row">
        <button
          type="button"
          className="btn btn-danger"
          disabled={state.isCancellingScan}
          onClick={() => void cancelActiveScan()}
        >
          {t.scanActivity.cancelScan}
        </button>
      </div>
    </section>
  );
}
