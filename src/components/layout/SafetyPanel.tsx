import { useCallback, useEffect, useRef, useState } from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import { CloseIcon, FolderEntryIcon, JunkIcon } from "../icons/LegaEuyIcons";
import { useModalFocusTrap } from "../modals/useModalFocusTrap";
import { SafetyBadge } from "../shared/SafetyBadge";

function isBareDriveRoot(rawPath: string): boolean {
  const trimmed = rawPath.trim().replace(/\//g, "\\").replace(/^\\\\\?\\/, "");
  return /^[A-Za-z]:\\?$/.test(trimmed);
}

export function SafetyPanel() {
  const {
    state,
    focusedItem,
    selectionSummary,
    setInspectorOpen,
    openCleanupConfirm,
    openItemInExplorer,
    openItemUninstaller,
    addExcludedPath,
  } = useAppStore();
  const {
    t,
    formatBytes,
    formatUnixTimestamp,
    localizeExplanation,
    localizeFolderNodeLabel,
  } = useI18n();

  const [excludeNotice, setExcludeNotice] = useState<string | null>(null);
  const [excludeError, setExcludeError] = useState<string | null>(null);
  const panelRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);

  const handleCloseDrawer = useCallback(() => {
    setInspectorOpen(false);
  }, [setInspectorOpen]);

  useEffect(() => {
    if (focusedItem) {
      setExcludeNotice(null);
      setExcludeError(null);
    }
  }, [focusedItem]);

  // Trap keyboard focus inside open drawer, close on Escape, and restore focus to trigger (R-26, R-32)
  useModalFocusTrap({
    isOpen: state.isInspectorOpen,
    dialogRef: panelRef,
    initialFocusRef: closeBtnRef,
    onClose: handleCloseDrawer,
  });

  const canClean = selectionSummary.totalCount > 0 && !state.isCleaning;
  const canExcludeFocused =
    focusedItem !== null &&
    focusedItem.path.trim().length > 0 &&
    !isBareDriveRoot(focusedItem.path) &&
    focusedItem.explanation.ruleCode !== "SR-SYS-WIN";

  const localizedExplain = focusedItem
    ? localizeExplanation(focusedItem)
    : null;
  const focusedDisplayName = focusedItem
    ? localizeFolderNodeLabel(
        focusedItem.displayName,
        {
          isSyntheticSummary:
            focusedItem.explanation.ruleCode === "SR-SYS-WIN" &&
            focusedItem.displayName === "Area Sistem Windows & Terproteksi",
        },
      )
    : "";

  const handleExcludeFocused = async () => {
    if (!focusedItem) {
      return;
    }
    setExcludeNotice(null);
    setExcludeError(null);
    try {
      await addExcludedPath(focusedItem.path);
      setExcludeNotice(t.safety.excludeSuccess);
    } catch (error) {
      setExcludeError(
        error instanceof Error ? error.message : t.safety.excludeErrorFallback,
      );
    }
  };

  return (
    <aside
      ref={panelRef}
      id="legaeuy-safety-panel"
      className={`safety-panel${state.isInspectorOpen ? " safety-panel--open" : ""}`}
      aria-label={t.safety.panelAriaLabel}
    >
      <div className="safety-panel__header">
        <h2 className="safety-panel__heading">{t.header.openSafetyPanel}</h2>
        <button
          ref={closeBtnRef}
          type="button"
          className="btn btn-ghost safety-panel__close"
          aria-label={t.header.closeSafetyPanel}
          onClick={handleCloseDrawer}
        >
          <CloseIcon />
        </button>
      </div>

      <div className="safety-panel__body">
        {excludeNotice ? (
          <div className="settings-feedback safety-panel__status" role="status">
            {excludeNotice}
          </div>
        ) : null}

        {excludeError ? (
          <div className="safety-panel__error" role="alert">
            {excludeError}
          </div>
        ) : null}

        {!focusedItem || !localizedExplain ? (
          <div className="safety-panel__empty">
            <p className="safety-panel__empty-title">{t.safety.emptyTitle}</p>
            <p className="safety-panel__empty-body">{t.safety.emptyBody}</p>
          </div>
        ) : (
          <>
            <div className="safety-panel__status-row">
              <SafetyBadge
                level={focusedItem.safetyLevel}
                ruleCode={focusedItem.explanation.ruleCode}
              />
              <span className="safety-panel__size-chip num-tabular">
                {formatBytes(focusedItem.sizeBytes)}
              </span>
            </div>

            <h3 className="safety-panel__item-name">{focusedDisplayName}</h3>

            <div className="safety-panel__explain-box">
              <p className="safety-panel__headline">
                {localizedExplain.headline}
              </p>
              <p className="safety-panel__detail">{localizedExplain.detail}</p>
            </div>

            <dl className="safety-panel__meta">
              {focusedItem.explanation.owningAppName ? (
                <>
                  <dt>{t.common.app}</dt>
                  <dd>{focusedItem.explanation.owningAppName}</dd>
                </>
              ) : null}

              {focusedItem.explanation.owningPublisher ? (
                <>
                  <dt>{t.common.publisher}</dt>
                  <dd>{focusedItem.explanation.owningPublisher}</dd>
                </>
              ) : null}

              <dt>{t.common.modified}</dt>
              <dd className="num-tabular">
                {formatUnixTimestamp(focusedItem.modifiedUnixSec)}
              </dd>

              <dt>{t.safety.metaRule}</dt>
              <dd className="mono-path">{focusedItem.explanation.ruleCode}</dd>
            </dl>

            <div className="safety-panel__path-block">
              <span className="safety-panel__path-label">
                {t.safety.metaPath}
              </span>
              <div className="well-box safety-panel__path-well mono-path">
                {focusedItem.path}
              </div>
            </div>

            {focusedItem.explanation.isCloudSynced ? (
              <div className="safety-panel__notice" role="note">
                {t.safety.cloudNotice}
              </div>
            ) : null}

            {focusedItem.explanation.requiresAdminToClean ? (
              <div className="safety-panel__notice" role="note">
                {t.safety.adminNotice}
              </div>
            ) : null}

            {focusedItem.associatedProcess ? (
              <div className="safety-panel__notice" role="note">
                {t.safety.browserCloseHint(focusedItem.associatedProcess)}
              </div>
            ) : null}

            <div className="safety-panel__actions">
              <button
                type="button"
                className="btn btn-secondary btn-block"
                onClick={() => void openItemInExplorer(focusedItem.path)}
              >
                <FolderEntryIcon size={15} />
                <span>{t.common.openInExplorer}</span>
              </button>

              {canExcludeFocused ? (
                <button
                  type="button"
                  className="btn btn-ghost btn-block"
                  onClick={() => void handleExcludeFocused()}
                >
                  {t.safety.excludeFromScan}
                </button>
              ) : null}

              {focusedItem.explanation.canOpenUninstaller ? (
                <button
                  type="button"
                  className="btn btn-primary btn-block"
                  onClick={() =>
                    void openItemUninstaller(
                      focusedItem.explanation.owningAppName,
                    )
                  }
                >
                  {t.common.openUninstallSettings}
                </button>
              ) : null}
            </div>
          </>
        )}
      </div>

      <footer className="safety-panel__footer">
        {selectionSummary.totalCount > 0 ? (
          <div className="safety-panel__breakdown num-tabular">
            {selectionSummary.byCategory.junk.count > 0 ? (
              <span className="safety-panel__cat-chip">
                {t.history.catJunk}: {selectionSummary.byCategory.junk.count}
              </span>
            ) : null}
            {selectionSummary.byCategory.duplicate.count > 0 ? (
              <span className="safety-panel__cat-chip">
                {t.history.catDuplicate}:{" "}
                {selectionSummary.byCategory.duplicate.count}
              </span>
            ) : null}
            {selectionSummary.byCategory.largeAndApps.count > 0 ? (
              <span className="safety-panel__cat-chip">
                {t.history.catLarge}:{" "}
                {selectionSummary.byCategory.largeAndApps.count}
              </span>
            ) : null}
            {selectionSummary.byCategory.folderMap.count > 0 ? (
              <span className="safety-panel__cat-chip">
                {t.history.catFolderMap}:{" "}
                {selectionSummary.byCategory.folderMap.count}
              </span>
            ) : null}
          </div>
        ) : null}

        <div className="safety-panel__summary-row">
          <span className="safety-panel__summary-label num-tabular">
            {t.safety.selectedSummaryCount(selectionSummary.totalCount)}
          </span>
          <span className="safety-panel__summary-size num-tabular">
            {formatBytes(selectionSummary.totalBytes)}
          </span>
        </div>

        <div className="safety-panel__cta-stack">
          <button
            type="button"
            className="btn btn-primary btn-block"
            disabled={!canClean}
            onClick={() => openCleanupConfirm("recycleBin")}
          >
            <JunkIcon size={16} />
            <span>{t.safety.recycleBtn}</span>
          </button>
          <button
            type="button"
            className="btn btn-danger-outline btn-block"
            disabled={!canClean}
            onClick={() => openCleanupConfirm("permanent")}
          >
            {t.safety.permanentBtn}
          </button>
        </div>
      </footer>
    </aside>
  );
}
