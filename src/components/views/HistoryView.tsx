import { useState } from "react";

import { useI18n, type TranslationDict } from "../../i18n";
import type { HistoryCategoryBreakdown } from "../../ipc/types";
import { useAppStore } from "../../state/appStore";

const MAX_HISTORY_ENTRIES = 100;

function getBreakdownChips(
  t: TranslationDict,
  breakdown?: HistoryCategoryBreakdown,
): Array<{ key: string; label: string; bytes: number }> {
  if (!breakdown) {
    return [];
  }
  const chips: Array<{ key: string; label: string; bytes: number }> = [];
  if (breakdown.junkCount > 0) {
    chips.push({
      key: "junk",
      label: t.history.catJunk,
      bytes: breakdown.junkBytes,
    });
  }
  if (breakdown.duplicateCount > 0) {
    chips.push({
      key: "duplicate",
      label: t.history.catDuplicate,
      bytes: breakdown.duplicateBytes,
    });
  }
  if (breakdown.largeAndAppsCount > 0) {
    chips.push({
      key: "largeAndApps",
      label: t.history.catLarge,
      bytes: breakdown.largeAndAppsBytes,
    });
  }
  if (breakdown.folderMapCount > 0) {
    chips.push({
      key: "folderMap",
      label: t.history.catFolderMap,
      bytes: breakdown.folderMapBytes,
    });
  }
  return chips;
}

export function HistoryView() {
  const { state, refreshDrivesAndHistory, clearHistory } = useAppStore();
  const { lang, t, formatBytes, formatDeleteModeLabel, formatUnixTimestamp } =
    useI18n();
  const isId = lang === "id";

  const [confirmingClear, setConfirmingClear] = useState(false);
  const [isClearing, setIsClearing] = useState(false);
  const [clearError, setClearError] = useState<string | null>(null);

  const totalReclaimed = state.history.reduce(
    (sum, entry) => sum + entry.reclaimedBytes,
    0,
  );
  const totalSucceeded = state.history.reduce(
    (sum, entry) => sum + entry.succeededCount,
    0,
  );

  const handleConfirmClear = async () => {
    setIsClearing(true);
    setClearError(null);
    try {
      await clearHistory();
      setConfirmingClear(false);
    } catch (error) {
      setClearError(
        error instanceof Error ? error.message : t.history.clearErrorFallback,
      );
    } finally {
      setIsClearing(false);
    }
  };

  return (
    <div className="workspace-stack">
      <section className="surface-card ledger-control-bar">
        <div>
          <p className="view-toolbar__title num-tabular">
            {state.history.length > 0
              ? `${formatBytes(totalReclaimed)} (${t.history.itemsCleaned(totalSucceeded)})`
              : t.history.title}
          </p>
          <p className="view-toolbar__sub num-tabular">
            {t.history.sessionCount(state.history.length, MAX_HISTORY_ENTRIES)}
          </p>
        </div>

        <div className="action-row">
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => void refreshDrivesAndHistory()}
          >
            {isId ? "Muat Ulang" : "Refresh"}
          </button>

          {confirmingClear ? (
            <>
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={isClearing}
                onClick={() => void handleConfirmClear()}
              >
                {t.history.confirmClearAll}
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                disabled={isClearing}
                onClick={() => {
                  setConfirmingClear(false);
                  setClearError(null);
                }}
              >
                {t.common.cancel}
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn btn-danger-outline btn-sm"
              disabled={state.history.length === 0}
              onClick={() => {
                setClearError(null);
                setConfirmingClear(true);
              }}
            >
              {t.history.clearAll}
            </button>
          )}
        </div>
      </section>

      {clearError ? (
        <div className="safety-panel__error" role="alert">
          {clearError}
        </div>
      ) : null}

      {state.history.length === 0 ? (
        <section className="surface-card empty-state-card">
          <h2 className="empty-state-card__title">{t.history.emptyTitle}</h2>
          <p className="empty-state-card__body">{t.history.emptyBody}</p>
        </section>
      ) : (
        <section
          className="ledger-sheet ledger-sheet--auto"
          aria-label={t.history.title}
        >
          <ul className="finding-list">
            {state.history.map((entry) => {
              const breakdownChips = getBreakdownChips(
                t,
                entry.categoryBreakdown,
              );
              return (
                <li
                  key={entry.id}
                  className="history-ledger-row history-ledger-row--detailed"
                >
                  <div className="history-ledger-row__main">
                    <span
                      className={`history-card__mode${
                        entry.mode === "permanent"
                          ? " history-card__mode--permanent"
                          : " history-card__mode--recycle"
                      }`}
                    >
                      {formatDeleteModeLabel(entry.mode)}
                    </span>
                    <span className="drive-card__fs num-tabular">
                      {formatUnixTimestamp(entry.timestampUnixSec)}
                    </span>
                    <span className="view-toolbar__sub num-tabular">
                      {t.history.itemsCleaned(entry.succeededCount)}
                      {entry.skippedCount > 0
                        ? `, ${t.history.skippedCount(entry.skippedCount)}`
                        : ""}
                    </span>
                    <span className="history-card__bytes num-tabular">
                      {formatBytes(entry.reclaimedBytes)}
                    </span>
                  </div>

                  {breakdownChips.length > 0 ? (
                    <div className="history-breakdown-row">
                      {breakdownChips.map((chip) => (
                        <span
                          key={chip.key}
                          className="folder-map-chip num-tabular"
                        >
                          {chip.label}: {formatBytes(chip.bytes)}
                        </span>
                      ))}
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </div>
  );
}
