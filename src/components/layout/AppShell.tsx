import React from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import { IconRail } from "./IconRail";
import { SafetyPanel } from "./SafetyPanel";
import { TopSearchHeader } from "./TopSearchHeader";

export interface AppShellProps {
  children: React.ReactNode;
}

export function AppShell({ children }: AppShellProps) {
  const { state, selectionSummary, setInspectorOpen, openCleanupConfirm } =
    useAppStore();
  const { t, formatBytes } = useI18n();

  const isLedgerView =
    state.activeTab === "junk" || state.activeTab === "largeAndApps";

  return (
    <div
      className={`app-shell${state.isSidebarExpanded ? " app-shell--rail-expanded" : ""}`}
    >
      <IconRail />

      <div className="workspace-column">
        <TopSearchHeader />
        <main
          className={`workspace-main${isLedgerView ? " workspace-main--ledger" : ""}`}
        >
          {children}
        </main>

        {selectionSummary.totalCount > 0 ? (
          <div
            className="compact-cleanup-bar"
            role="region"
            aria-label={t.header.compactCleanupAriaLabel}
          >
            <div className="compact-cleanup-bar__summary num-tabular">
              <span>
                {t.header.selectedCountLabel(
                  selectionSummary.totalCount,
                  formatBytes(selectionSummary.totalBytes),
                )}
              </span>
            </div>
            <div className="compact-cleanup-bar__actions">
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
