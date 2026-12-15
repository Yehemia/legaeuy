import { useEffect, useRef } from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes, formatDeleteModeLabel } from "../../utils/format";
import { CloseIcon } from "../icons/SelaruangIcons";

export function CleanupReportModal() {
  const { state, dismissCleanupReport } = useAppStore();
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const report = state.lastCleanupReport;

  useEffect(() => {
    if (!report) {
      return undefined;
    }
    closeBtnRef.current?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        dismissCleanupReport();
      }
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dismissCleanupReport, report]);

  if (!report) {
    return null;
  }

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) {
          dismissCleanupReport();
        }
      }}
    >
      <div
        className="modal-surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cleanup-report-title"
      >
        <div className="modal-header">
          <h2 id="cleanup-report-title" className="modal-title">
            Laporan Pembersihan ({formatDeleteModeLabel(report.mode)})
          </h2>
          <button
            type="button"
            className="btn btn-ghost modal-close-btn"
            aria-label="Tutup laporan pembersihan"
            onClick={dismissCleanupReport}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body">
          <div className="report-metric-box">
            <span className="hero-summary__eyebrow">
              Ruang berhasil dilegakan
            </span>
            <p className="report-metric-box__value num-tabular">
              {formatBytes(report.reclaimedBytes)}
            </p>
            <p className="view-toolbar__sub num-tabular">
              {report.succeededCount} item berhasil dibersihkan
              {report.skippedItems.length > 0
                ? `, ${report.skippedItems.length} item dilewati`
                : " tanpa hambatan"}
              .
            </p>
          </div>

          {report.skippedItems.length > 0 ? (
            <div>
              <h3 className="section-heading" style={{ marginBottom: "8px" }}>
                Item yang dilewati ({report.skippedItems.length})
              </h3>
              <ul className="finding-list report-skip-list">
                {report.skippedItems.map((item) => (
                  <li key={item.path} className="surface-card report-skip-item">
                    <div className="drive-card__top">
                      <strong>{item.displayName}</strong>
                      <span className="num-tabular">
                        {formatBytes(item.sizeBytes)}
                      </span>
                    </div>
                    <p className="view-toolbar__sub">{item.userMessage}</p>
                    <p className="mono-path" style={{ margin: "4px 0 0" }}>
                      {item.path}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>

        <div className="modal-footer">
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-primary"
            onClick={dismissCleanupReport}
          >
            Selesai
          </button>
        </div>
      </div>
    </div>
  );
}
