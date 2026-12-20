import { useState } from "react";

import { AppShell } from "./components/layout/AppShell";
import { CleanupConfirmModal } from "./components/modals/CleanupConfirmModal";
import { CleanupReportModal } from "./components/modals/CleanupReportModal";
import { ScanTargetDialog } from "./components/modals/ScanTargetDialog";
import { DuplicatesView } from "./components/views/DuplicatesView";
import { FolderMapView } from "./components/views/FolderMapView";
import { HistoryView } from "./components/views/HistoryView";
import { JunkView } from "./components/views/JunkView";
import { LargeAndAppsView } from "./components/views/LargeAndAppsView";
import { OverviewView } from "./components/views/OverviewView";
import { SettingsView } from "./components/views/SettingsView";
import {
  AppStoreProvider,
  useAppStore,
  type AppStoreProviderProps,
} from "./state/appStore";

function ActiveWorkspaceView({
  onOpenTargetPicker,
}: {
  onOpenTargetPicker: () => void;
}) {
  const { state } = useAppStore();

  switch (state.activeTab) {
    case "junk":
      return <JunkView />;
    case "duplicates":
      return <DuplicatesView />;
    case "largeAndApps":
      return <LargeAndAppsView />;
    case "folderMap":
      return <FolderMapView onOpenTargetPicker={onOpenTargetPicker} />;
    case "history":
      return <HistoryView />;
    case "settings":
      return <SettingsView />;
    case "overview":
    default:
      return <OverviewView onOpenTargetPicker={onOpenTargetPicker} />;
  }
}

export interface AppProps {
  storeProps?: Omit<AppStoreProviderProps, "children">;
  onPickDirectory?: () => Promise<string | null>;
}

export default function App({ storeProps, onPickDirectory }: AppProps) {
  const [isTargetDialogOpen, setIsTargetDialogOpen] = useState(false);

  return (
    <AppStoreProvider {...storeProps}>
      <AppShell onOpenTargetPicker={() => setIsTargetDialogOpen(true)}>
        <ActiveWorkspaceView
          onOpenTargetPicker={() => setIsTargetDialogOpen(true)}
        />
      </AppShell>

      <CleanupConfirmModal />
      <CleanupReportModal />
      <ScanTargetDialog
        isOpen={isTargetDialogOpen}
        onClose={() => setIsTargetDialogOpen(false)}
        onPickDirectory={onPickDirectory}
      />
    </AppStoreProvider>
  );
}
