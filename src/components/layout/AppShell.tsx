import React from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import { SafetyPanel } from "./SafetyPanel";
import { TopNavBar } from "./TopNavBar";

export interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const { state, selectionSummary, setInspectorOpen, openCleanupConfirm } =
    useAppStore();
  const { t, formatBytes } = useI18n();

  const isLedgerView =
    state.activeTab === "junk" || state.activeTab === "largeAndApps";
  const isOverview = state.activeTab === "overview";
  const isScanning = state.scanStatus === "scanning";

  const scopeLabel = isScanning
    ? state.activeScanTarget || t.header.scanningBadge
    : state.scanResult
      ? state.activeScanTarget ||
        (state.scanResult.mode === "quick"
          ? t.header.modeQuick
          : t.header.modeCustom)
      : null;

  return (
    <div className="app-shell">
      <TopNavBar />

      <div className="workspace-column">
        <main
          className={`workspace-main${isLedgerView ? " workspace-main--ledger" : ""}`}
        >
          <div
            className={`workspace-container${isLedgerView ? " workspace-container--ledger" : ""}`}
          >
            {!isOverview ? (
              <div className="workspace-page-head">
                <h1 className="workspace-page-head__title">
                  {t.nav[state.activeTab].label}
                </h1>
                {scopeLabel ? (
                  <span
                    className={`top-header__scope-tag${
                      isScanning ? " top-header__scope-tag--scanning" : ""
                    }`}
                    title={scopeLabel}
                  >
                    {isScanning ? (
                      <span
                        className="scan-phase-indicator"
                        aria-hidden="true"
                      />
                    ) : null}
                    <span className="top-header__scope-tag-text">
                      {scopeLabel}
                    </span>
                  </span>
                ) : null}
              </div>
            ) : null}

            {children}
          </div>
        </main>

        {selectionSummary.totalCount > 0 ? (
          <div
            className="cleanup-dock"
            role="region"
            aria-label={t.header.compactCleanupAriaLabel}
          >
            <div className="cleanup-dock__inner">
              <div className="cleanup-dock__summary num-tabular">
                <strong className="cleanup-dock__count">
                  {t.header.selectedCountLabel(
                    selectionSummary.totalCount,
                    formatBytes(selectionSummary.totalBytes),
                  )}
                </strong>
              </div>

              <div className="cleanup-dock__actions">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setInspectorOpen(true)}
                >
                  {t.header.openSafetyPanel}
                </button>
                <button
                  type="button"
                  className="btn btn-primary btn-sm"
                  disabled={state.isCleaning}
                  onClick={() => openCleanupConfirm("recycleBin")}
                >
                  {t.common.moveToRecycleBin}
                </button>
              </div>
            </div>
          </div>
        ) : null}
      </div>

      <div
        className={`safety-panel-backdrop${state.isInspectorOpen ? " safety-panel-backdrop--open" : ""}`}
        aria-hidden="true"
        onClick={() => setInspectorOpen(false)}
      />
      <SafetyPanel />
    </div>
  );
}
