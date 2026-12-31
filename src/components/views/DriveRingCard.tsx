import { useI18n } from "../../i18n";
import type { DriveInfo } from "../../ipc/types";
import { formatPercent } from "../../utils/format";

export interface DriveRingCardProps {
  drive: DriveInfo;
  isScanning: boolean;
  onScanDrive: (mountPoint: string) => void;
}

const RING_RADIUS = 23;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function DriveRingCard({
  drive,
  isScanning,
  onScanDrive,
}: DriveRingCardProps) {
  const { t, formatBytes } = useI18n();
  const ratio =
    drive.totalBytes > 0
      ? Math.min(1, Math.max(0, drive.usedBytes / drive.totalBytes))
      : 0;
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - ratio);
  const isNearFull = ratio >= 0.85;

  const usedPercentLabel = formatPercent(drive.usedBytes, drive.totalBytes);

  return (
    <article className="surface-card drive-ring-card">
      <div className="drive-ring-card__body">
        <div className="drive-ring-graphic" aria-hidden="true">
          <svg width="60" height="60" viewBox="0 0 60 60">
            <circle
              cx="30"
              cy="30"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="6"
            />
            <circle
              cx="30"
              cy="30"
              r={RING_RADIUS}
              fill="none"
              stroke={
                isNearFull ? "var(--locked-text)" : "var(--brand-cobalt)"
              }
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
              transform="rotate(-90 30 30)"
              className="drive-ring-graphic__arc"
            />
          </svg>
          <span className="drive-ring-graphic__pct num-tabular">
            {usedPercentLabel}
          </span>
        </div>

        <div className="drive-ring-card__info">
          <div className="drive-card__top">
            <h3 className="drive-card__name">
              {drive.label
                ? `${drive.label} (${drive.mountPoint})`
                : drive.mountPoint}
            </h3>
            <span className="drive-card__fs">{drive.fileSystem}</span>
          </div>
          <p className="drive-ring-card__detail num-tabular">
            <span className="sr-only">{usedPercentLabel}, </span>
            {t.overview.driveAvailable(formatBytes(drive.availableBytes))} /{" "}
            {formatBytes(drive.totalBytes)}
          </p>
        </div>
      </div>

      <button
        type="button"
        className="btn btn-secondary btn-sm btn-block"
        disabled={isScanning}
        onClick={() => onScanDrive(drive.mountPoint)}
      >
        {t.overview.driveScanButton(drive.mountPoint)}
      </button>
    </article>
  );
}
