import React from "react";

import { useAppStore } from "../../state/appStore";
import { IconRail } from "./IconRail";
import { SafetyPanel } from "./SafetyPanel";
import { TopSearchHeader } from "./TopSearchHeader";

export interface AppShellProps {
  children: React.ReactNode;
  onOpenTargetPicker?: () => void;
}

export function AppShell({ children, onOpenTargetPicker }: AppShellProps) {
  const { state, setInspectorOpen } = useAppStore();

  return (
    <div className="app-shell">
      <IconRail />

      <div className="workspace-column">
        <TopSearchHeader onOpenTargetPicker={onOpenTargetPicker} />
        <main className="workspace-main">{children}</main>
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
