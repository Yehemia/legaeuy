import React from "react";

import { useAppStore } from "../../state/appStore";
import { formatBytes } from "../../utils/format";
import { IconRail } from "./IconRail";
import { SafetyPanel } from "./SafetyPanel";
import { TopSearchHeader } from "./TopSearchHeader";

export interface AppShellProps {
  children: React.ReactNode;
  onOpenTargetPicker?: () => void;
}

export function AppShell({ children, onOpenTargetPicker }: AppShellProps) {
  const { state, selectionSummary, setInspectorOpen, openCleanupConfirm } =
    useAppStore();

  const isLedgerView =
    state.activeTab === "junk" ||
    state.activeTab === "largeAndApps" ||
    state.activeTab === "folderMap";

  return (
    <div
      className={`app-shell${state.isSidebarExpanded ? " app-shell--rail-expanded" : ""}`}
    >
      <IconRail />

      <div className="workspace-column">
        <TopSearchHeader onOpenTargetPicker={onOpenTargetPicker} />
        <main
          className={`workspace-main${isLedgerView ? " workspace-main--ledger" : ""}`}
        >
          {children}
        </main>

        {selectionSummary.totalCount > 0 ? (
          <div
            className="compact-cleanup-bar"
            role="region"
            aria-label="Ringkasan aksi pembersihan cepat"
          >
            <div className="compact-cleanup-bar__summary num-tabular">
              <span>{selectionSummary.totalCount} item terpilih</span>
              <strong>{formatBytes(selectionSummary.totalBytes)}</strong>
            </div>
            <div className="compact-cleanup-bar__actions">
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setInspectorOpen(true)}
              >
                Tinjau Panel
              </button>
              <button
                type="button"
                className="btn btn-primary btn-sm"
                disabled={state.isCleaning}
                onClick={() => openCleanupConfirm("recycleBin")}
              >
                Bersihkan ke Recycle Bin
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
