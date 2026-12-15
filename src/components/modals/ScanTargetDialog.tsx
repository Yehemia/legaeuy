import { useEffect, useRef, useState } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes, formatPercent } from "../../utils/format";
import { CloseIcon } from "../icons/SelaruangIcons";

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
  const [pickerMessage, setPickerMessage] = useState<string | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    if (!isOpen) {
      return undefined;
    }
    setPickerMessage(null);
    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        onClose();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [isOpen, onClose]);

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
          title: "Pilih folder untuk dipindai Selaruang",
        });
        picked = typeof result === "string" ? result : null;
      }

      if (picked && picked.trim().length > 0) {
        onClose();
        await startScan("customFolder", picked);
      }
    } catch {
      setPickerMessage(
        "Dialog pemilih folder hanya tersedia saat Selaruang berjalan di aplikasi desktop Windows.",
      );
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
        className="modal-surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby="scan-target-title"
      >
        <div className="modal-header">
          <h2 id="scan-target-title" className="modal-title">
            Pilih Drive atau Folder untuk Dipindai
          </h2>
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-ghost modal-close-btn"
            aria-label="Tutup dialog pilih target pemindaian"
            onClick={onClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body">
          <div className="settings-group">
            <h3 className="section-heading">Scan Mendalam per Drive</h3>
            {state.drives.length === 0 ? (
              <p className="view-toolbar__sub">
                Belum ada daftar drive yang terbaca. Kamu tetap dapat memilih
                folder spesifik atau menjalankan Scan Cepat.
              </p>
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
                    <span className="target-drive-btn__meta num-tabular">
                      Terpakai {formatPercent(drive.usedBytes, drive.totalBytes)}{" "}
                      | Sisa {formatBytes(drive.availableBytes)}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="settings-group">
            <h3 className="section-heading">Pilih Satu Folder Spesifik</h3>
            <p className="view-toolbar__sub">
              Cocok untuk memeriksa folder kerja, arsip video, atau direktori
              unduhan tertentu secara cepat.
            </p>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void handlePickCustomFolder()}
            >
              Pilih Folder Kustom...
            </button>
          </div>

          {pickerMessage ? (
            <div className="safety-panel__notice" role="note">
              {pickerMessage}
            </div>
          ) : null}
        </div>

        <div className="modal-footer">
          <button type="button" className="btn btn-secondary" onClick={onClose}>
            Tutup
          </button>
        </div>
      </div>
    </div>
  );
}
