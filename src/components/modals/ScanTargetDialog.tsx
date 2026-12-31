import { useEffect, useRef, useState } from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import { formatPercent } from "../../utils/format";
import { ChevronRightIcon, CloseIcon } from "../icons/LegaEuyIcons";
import { useModalFocusTrap } from "./useModalFocusTrap";

export interface ScanTargetDialogProps {
  isOpen: boolean;
  onClose: () => void;
  onPickDirectory?: () => Promise<string | null>;
}

export function ScanTargetDialog({
  isOpen,
  onClose,
  onPickDirectory,
}: ScanTargetDialogProps) {
  const { state, startScan } = useAppStore();
  const { t, formatBytes } = useI18n();
  const [pickerMessage, setPickerMessage] = useState<string | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPickerMessage(null);
    }
  }, [isOpen]);

  useModalFocusTrap({
    isOpen,
    dialogRef,
    initialFocusRef: closeBtnRef,
    onClose,
  });

  if (!isOpen) {
    return null;
  }

  const handleSelectDrive = async (mountPoint: string) => {
    onClose();
    await startScan("deepDrive", mountPoint);
  };

  const handlePickCustomFolder = async () => {
    setPickerMessage(null);
    try {
      let picked: string | null = null;
      if (onPickDirectory) {
        picked = await onPickDirectory();
      } else {
        const { open } = await import("@tauri-apps/plugin-dialog");
        const result = await open({
          directory: true,
          multiple: false,
          title: t.modals.targetBrowseTitle,
        });
        picked = typeof result === "string" ? result : null;
      }

      if (picked && picked.trim().length > 0) {
        onClose();
        await startScan("customFolder", picked);
      }
    } catch {
      setPickerMessage(t.common.desktopOnlyDialog);
    }
  };

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          onClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className="modal-surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-target-title"
      >
        <div className="modal-header">
          <h2 id="scan-target-title" className="modal-title">
            {t.modals.targetTitle}
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-ghost modal-close-btn"
            aria-label={t.modals.targetCloseAria}
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body">
          <div className="settings-group">
            <h3 className="section-heading">{t.modals.targetDrivesHeading}</h3>
            {state.drives.length === 0 ? (
              <p className="view-toolbar__sub">{t.overview.drivesEmpty}</p>
            ) : (
              <div className="target-drive-list">
                {state.drives.map((drive) => (
                  <button
                    key={drive.mountPoint}
                    type="button"
                    className="target-drive-btn"
                    onClick={() => void handleSelectDrive(drive.mountPoint)}
                  >
                    <span className="target-drive-btn__title">
                      {drive.label
                        ? `${drive.label} (${drive.mountPoint})`
                        : drive.mountPoint}
                    </span>
                    <span className="target-drive-btn__right">
                      <span className="target-drive-btn__meta num-tabular">
                        {formatPercent(drive.usedBytes, drive.totalBytes)} ·{" "}
                        {t.overview.driveAvailable(
                          formatBytes(drive.availableBytes),
                        )}
                      </span>
                      <ChevronRightIcon
                        size={14}
                        className="target-drive-btn__chevron"
                      />
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="settings-group">
            <div className="settings-group__head">
              <h3 className="section-heading">
                {t.modals.targetCustomHeading}
              </h3>
              <p className="view-toolbar__sub">{t.modals.targetSubtitle}</p>
            </div>
            <div className="action-row">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void handlePickCustomFolder()}
              >
                {t.modals.targetBrowseBtn}
              </button>
            </div>
          </div>

          {pickerMessage ? (
            <div className="safety-panel__notice" role="note">
              {pickerMessage}
            </div>
          ) : null}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            {t.common.close}
          </button>
        </div>
      </div>
    </div>
  );
}
