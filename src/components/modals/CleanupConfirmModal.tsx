import { useCallback, useRef, useState } from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import { CloseIcon } from "../icons/LegaEuyIcons";
import { useModalFocusTrap } from "./useModalFocusTrap";

export function CleanupConfirmModal() {
  const {
    state,
    selectionSummary,
    openCleanupConfirm,
    executeSelectedCleanup,
  } = useAppStore();
  const { t, formatBytes } = useI18n();

  const dialogRef = useRef<HTMLDivElement | null>(null);
  const cancelBtnRef = useRef<HTMLButtonElement | null>(null);
  const [confirmedThreatenedKey, setConfirmedThreatenedKey] = useState("");
  const mode = state.pendingCleanupMode;

  const handleClose = useCallback(() => {
    setConfirmedThreatenedKey("");
    openCleanupConfirm(null);
  }, [openCleanupConfirm]);

  useModalFocusTrap({
    isOpen: Boolean(mode),
    dialogRef,
    initialFocusRef: cancelBtnRef,
    canClose: !state.isCleaning,
    onClose: handleClose,
  });

  if (!mode) {
    return null;
  }

  const isPermanent = mode === "permanent";
  const threatenedGroups = selectionSummary.threatenedDuplicateGroups;
  const threatenedKey = threatenedGroups
    .map((g) => g.groupId)
    .sort()
    .join("|");
  const isThreatConfirmed =
    threatenedGroups.length === 0 || confirmedThreatenedKey === threatenedKey;
  const alreadyUnlockedFullCount =
    selectionSummary.fullDeleteDuplicateGroupCount - threatenedGroups.length;
  const canSubmit =
    selectionSummary.totalCount > 0 && !state.isCleaning && isThreatConfirmed;

  return (
    <div
      className="modal-backdrop"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget && !state.isCleaning) {
          handleClose();
        }
      }}
    >
      <div
        ref={dialogRef}
        className={`modal-surface${isPermanent ? " modal-surface--danger" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="cleanup-confirm-title"
      >
        <div className="modal-header">
          <h2 id="cleanup-confirm-title" className="modal-title">
            {isPermanent
              ? t.modals.confirmTitlePermanent
              : t.modals.confirmTitleRecycle}
          </h2>
          <button
            type="button"
            className="btn btn-ghost modal-close-btn"
            aria-label={t.modals.closeConfirmAria}
            disabled={state.isCleaning}
            onClick={handleClose}
          >
            <CloseIcon />
          </button>
        </div>

        <div className="modal-body">
          <p className="modal-lead num-tabular">
            {t.modals.confirmLeadPrefix}{" "}
            <strong>{t.common.items(selectionSummary.totalCount)}</strong>{" "}
            {t.modals.confirmLeadMid}{" "}
            <strong>{formatBytes(selectionSummary.totalBytes)}</strong>{" "}
            {t.modals.confirmLeadSuffix}
          </p>

          <dl className="modal-breakdown">
            <dt>{t.modals.catJunk}</dt>
            <dd className="num-tabular">
              {t.common.items(selectionSummary.byCategory.junk.count)} (
              {formatBytes(selectionSummary.byCategory.junk.bytes)})
            </dd>

            <dt>{t.modals.catDuplicate}</dt>
            <dd className="num-tabular">
              {t.common.items(selectionSummary.byCategory.duplicate.count)} (
              {formatBytes(selectionSummary.byCategory.duplicate.bytes)})
            </dd>

            <dt>{t.modals.catLarge}</dt>
            <dd className="num-tabular">
              {t.common.items(selectionSummary.byCategory.largeAndApps.count)} (
              {formatBytes(selectionSummary.byCategory.largeAndApps.bytes)})
            </dd>

            <dt>{t.modals.catFolderMap}</dt>
            <dd className="num-tabular">
              {t.common.items(selectionSummary.byCategory.folderMap.count)} (
              {formatBytes(selectionSummary.byCategory.folderMap.bytes)})
            </dd>
          </dl>

          {isPermanent ? (
            <div className="modal-alert modal-alert--danger" role="alert">
              <strong>{t.modals.permanentWarningStrong}</strong>{" "}
              {t.modals.permanentWarningBody}
            </div>
          ) : (
            <div className="trust-strip" role="note">
              {t.modals.recycleNote}
            </div>
          )}

          {threatenedGroups.length > 0 ? (
            <div className="modal-alert modal-alert--warning" role="alert">
              <strong>
                {t.modals.threatenedDupTitle(threatenedGroups.length)}
              </strong>{" "}
              {t.modals.threatenedDupBody}
              <ul className="modal-alert__list">
                {threatenedGroups.map((group) => (
                  <li key={group.groupId}>
                    {group.sampleName} ({t.common.copies(group.memberCount)})
                  </li>
                ))}
              </ul>
              <label className="modal-alert__confirm">
                <input
                  type="checkbox"
                  className="sr-checkbox"
                  checked={confirmedThreatenedKey === threatenedKey}
                  disabled={state.isCleaning}
                  onChange={(event) =>
                    setConfirmedThreatenedKey(
                      event.target.checked ? threatenedKey : "",
                    )
                  }
                />
                <span>
                  {t.modals.threatenedDupCheckbox(threatenedGroups.length)}
                </span>
              </label>
            </div>
          ) : null}

          {alreadyUnlockedFullCount > 0 ? (
            <div className="modal-alert modal-alert--warning" role="alert">
              <strong>{t.modals.alreadyUnlockedTitle}</strong>{" "}
              {t.modals.alreadyUnlockedBody(alreadyUnlockedFullCount)}
            </div>
          ) : null}

          {selectionSummary.requiresAdmin ? (
            <div className="modal-alert modal-alert--warning" role="note">
              {t.modals.adminNote}
            </div>
          ) : null}

          {state.isCleaning && state.cleanupProgress ? (
            <div className="trust-strip modal-progress-strip num-tabular" role="status">
              <span className="scan-phase-indicator" aria-hidden="true" />
              <span>
                {t.modals.progressStatus(
                  state.cleanupProgress.processedCount,
                  state.cleanupProgress.totalCount,
                  state.cleanupProgress.currentItemName,
                )}
              </span>
            </div>
          ) : null}

          {state.cleanupError ? (
            <div className="modal-alert modal-alert--danger" role="alert">
              {state.cleanupError}
            </div>
          ) : null}
        </div>

        <div className="modal-footer">
          <button
            ref={cancelBtnRef}
            type="button"
            className="btn btn-secondary"
            disabled={state.isCleaning}
            onClick={handleClose}
          >
            {t.common.cancel}
          </button>
          <button
            type="button"
            className={isPermanent ? "btn btn-danger" : "btn btn-primary"}
            disabled={!canSubmit}
            onClick={() => {
              const extraIds =
                threatenedGroups.length > 0
                  ? threatenedGroups.map((g) => g.groupId)
                  : undefined;
              setConfirmedThreatenedKey("");
              void executeSelectedCleanup(mode, extraIds);
            }}
          >
            {state.isCleaning
              ? t.modals.processingBtn
              : isPermanent
                ? t.modals.submitPermanent
                : t.modals.submitRecycle}
          </button>
        </div>
      </div>
    </div>
  );
}
