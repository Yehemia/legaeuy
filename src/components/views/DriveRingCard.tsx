import type { DriveInfo } from "../../ipc/types";
import { formatBytes, formatPercent } from "../../utils/format";

export interface DriveRingCardProps {
  drive: DriveInfo;
  isScanning: boolean;
  onScanDrive: (mountPoint: string) => void;
}

const RING_RADIUS = 25;
const RING_CIRCUMFERENCE = 2 * Math.PI * RING_RADIUS;

export function DriveRingCard({
  drive,
  isScanning,
  onScanDrive,
}: DriveRingCardProps) {
  const ratio =
    drive.totalBytes > 0
      ? Math.min(1, Math.max(0, drive.usedBytes / drive.totalBytes))
      : 0;
  const strokeDashoffset = RING_CIRCUMFERENCE * (1 - ratio);
  const isNearFull = ratio >= 0.85;

  return (
    <article className="surface-card drive-ring-card">
      <div className="drive-ring-card__body">
        <div className="drive-ring-graphic" aria-hidden="true">
          <svg width="64" height="64" viewBox="0 0 64 64">
            <circle
              cx="32"
              cy="32"
              r={RING_RADIUS}
              fill="none"
              stroke="var(--border-subtle)"
              strokeWidth="6"
            />
            <circle
              cx="32"
              cy="32"
              r={RING_RADIUS}
              fill="none"
              stroke={
                isNearFull ? "var(--locked-border)" : "var(--accent-primary)"
              }
              strokeWidth="6"
              strokeLinecap="round"
              strokeDasharray={RING_CIRCUMFERENCE}
              strokeDashoffset={strokeDashoffset}
              transform="rotate(-90 32 32)"
            />
          </svg>
          <span className="drive-ring-graphic__pct num-tabular">
            {formatPercent(drive.usedBytes, drive.totalBytes)}
          </span>
        </div>

        <div className="drive-ring-card__info">
          <div className="drive-card__top">
            <h4 className="drive-card__name">
              {drive.label
                ? `${drive.label} (${drive.mountPoint})`
                : drive.mountPoint}
            </h4>
            <span className="drive-card__fs">{drive.fileSystem}</span>
          </div>
          <p className="drive-ring-card__detail num-tabular">
            Sisa <strong>{formatBytes(drive.availableBytes)}</strong> dari{" "}
            {formatBytes(drive.totalBytes)}
          </p>
        </div>
      </div>

      <button
        type="button"
        className="btn btn-secondary btn-block"
        disabled={isScanning}
        onClick={() => onScanDrive(drive.mountPoint)}
      >
        Pindai Drive {drive.mountPoint}
      </button>
    </article>
  );
}
