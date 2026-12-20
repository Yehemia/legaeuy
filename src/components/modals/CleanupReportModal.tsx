import { useRef } from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import { CloseIcon } from "../icons/LegaEuyIcons";
import { useModalFocusTrap } from "./useModalFocusTrap";

export function CleanupReportModal() {
  const { state, dismissCleanupReport } = useAppStore();
  const { t, formatBytes, formatDeleteModeLabel, localizeSkippedReason } =
    useI18n();
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const report = state.lastCleanupReport;

  useModalFocusTrap({
    isOpen: Boolean(report),
    dialogRef,
    initialFocusRef: closeBtnRef,
    onClose: dismissCleanupReport,
  });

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
        ref={dialogRef}
        className="modal-surface"
        role="dialog"
        aria-modal="true"
        aria-labelledby="cleanup-report-title"
      >
        <div className="modal-header">
          <h2 id="cleanup-report-title" className="modal-title">
            {t.modals.reportTitle} ({formatDeleteModeLabel(report.mode)})
          </h2>
          <button
            type="button"
            className="btn btn-ghost modal-close-btn"
            aria-label={t.modals.reportCloseAria}
            onClick={dismissCleanupReport}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body">
          <div className="report-metric-box">
            <span className="view-toolbar__sub">
              {t.modals.reportReclaimedLabel}
            </span>
            <p className="report-metric-box__value num-tabular">
              {formatBytes(report.reclaimedBytes)}
            </p>
            <p className="view-toolbar__sub num-tabular">
              {t.modals.reportSucceededLabel(report.succeededCount)}
              {report.skippedItems.length > 0
                ? `, ${t.history.skippedCount(report.skippedItems.length)}`
                : ""}
            </p>
          </div>

          {report.skippedItems.length > 0 ? (
            <div>
              <h3 className="section-heading" style={{ marginBottom: "8px" }}>
                {t.modals.reportSkippedHeading(report.skippedItems.length)}
              </h3>
              <ul className="finding-list report-skip-list">
                {report.skippedItems.map((item) => (
                  <li key={item.path} className="report-skip-item">
                    <div className="drive-card__top">
                      <strong>{item.displayName}</strong>
                      <span className="num-tabular">
                        {formatBytes(item.sizeBytes)}
                      </span>
                    </div>
                    <p className="view-toolbar__sub">
                      {localizeSkippedReason(item)}
                    </p>
                    <p className="mono-path" style={{ margin: "4px 0 0" }}>
                      {item.path}
                    </p>
                  </li>
                ))}
              </ul>
            </div>
          ) : (
            <p className="view-toolbar__sub">{t.modals.reportNoSkipped}</p>
          )}
        </div>

        <div className="modal-footer">
          <button
            ref={closeBtnRef}
            type="button"
            className="btn btn-primary"
            onClick={dismissCleanupReport}
          >
            {t.modals.reportDoneBtn}
          </button>
        </div>
      </div>
    </div>
  );
}
