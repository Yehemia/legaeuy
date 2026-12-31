import { useI18n } from "../../i18n";
import type { DriveInfo } from "../../ipc/types";
import { formatPercent } from "../../utils/format";
import { ScanActionIcon } from "../icons/LegaEuyIcons";

export interface DriveRingCardProps {
  drive: DriveInfo;
  isScanning: boolean;
  onScanDrive: (mountPoint: string) => void;
}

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
  const pctValue = Math.round(ratio * 100);
  const usedPercentLabel = formatPercent(drive.usedBytes, drive.totalBytes);
  const isNearFull = ratio >= 0.85;

  return (
    <article className="surface-card drive-card">
      <div className="drive-card__row">
        <div className="drive-card__info">
          <div className="drive-card__title-row">
            <h3 className="drive-card__name">
              {drive.label
                ? `${drive.label} (${drive.mountPoint})`
                : drive.mountPoint}
            </h3>
            <span className="drive-card__fs">{drive.fileSystem}</span>
          </div>
          <p className="drive-card__detail num-tabular">
            {t.overview.driveAvailable(formatBytes(drive.availableBytes))} /{" "}
            {formatBytes(drive.totalBytes)} · {usedPercentLabel}
          </p>
        </div>

        <button
          type="button"
          className="btn btn-primary btn-sm drive-card__scan-btn"
          disabled={isScanning}
          onClick={() => onScanDrive(drive.mountPoint)}
        >
          <ScanActionIcon size={14} />
          <span>{t.overview.driveScanButton(drive.mountPoint)}</span>
        </button>
      </div>

      <div
        className="drive-meter"
        role="meter"
        aria-valuenow={pctValue}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-label={`${drive.mountPoint} ${usedPercentLabel}`}
      >
        <div
          className={`drive-meter__fill${isNearFull ? " drive-meter__fill--warn" : ""}`}
          style={{ width: `${Math.max(pctValue, ratio > 0 ? 2 : 0)}%` }}
        />
      </div>
    </article>
  );
}
