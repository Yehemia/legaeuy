import { invoke } from "@tauri-apps/api/core";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";

import type {
  CleanupHistoryEntry,
  CleanupProgressEvent,
  DeleteBatchResult,
  DeleteRequest,
  DriveInfo,
  FolderChildrenPayload,
  GetFolderChildrenRequest,
  ScanCancelledEvent,
  ScanErrorEvent,
  ScanProgressEvent,
  ScanResultPayload,
  StartScanRequest,
  StartScanResponse,
  UserSettings,
} from "./types";

export const IPC_EVENTS = {
  SCAN_PROGRESS: "scan://progress",
  SCAN_COMPLETED: "scan://completed",
  SCAN_CANCELLED: "scan://cancelled",
  SCAN_ERROR: "scan://error",
  CLEANUP_PROGRESS: "cleanup://progress",
} as const;

export const legaeuyIpc = {
  getDrivesOverview(): Promise<DriveInfo[]> {
    return invoke<DriveInfo[]>("get_drives_overview");
  },

  startScan(request: StartScanRequest): Promise<StartScanResponse> {
    return invoke<StartScanResponse>("start_scan", { request });
  },

  cancelScan(scanId: string): Promise<void> {
    return invoke<void>("cancel_scan", { scanId });
  },

  getFolderChildren(
    request: GetFolderChildrenRequest,
  ): Promise<FolderChildrenPayload> {
    return invoke<FolderChildrenPayload>("get_folder_children", { request });
  },

  executeCleanup(request: DeleteRequest): Promise<DeleteBatchResult> {
    return invoke<DeleteBatchResult>("execute_cleanup", { request });
  },

  openInExplorer(path: string): Promise<void> {
    return invoke<void>("open_in_explorer", { path });
  },

  openWindowsUninstall(appName?: string): Promise<void> {
    return invoke<void>("open_windows_uninstall", { appName });
  },

  getCleanupHistory(): Promise<CleanupHistoryEntry[]> {
    return invoke<CleanupHistoryEntry[]>("get_cleanup_history");
  },

  clearCleanupHistory(): Promise<void> {
    return invoke<void>("clear_cleanup_history");
  },

  getSettings(): Promise<UserSettings> {
    return invoke<UserSettings>("get_settings");
  },

  updateSettings(settings: UserSettings): Promise<UserSettings> {
    return invoke<UserSettings>("update_settings", { settings });
  },

  onScanProgress(
    handler: (payload: ScanProgressEvent) => void,
  ): Promise<UnlistenFn> {
    return listen<ScanProgressEvent>(IPC_EVENTS.SCAN_PROGRESS, (event) => {
      handler(event.payload);
    });
  },

  onScanCompleted(
    handler: (payload: ScanResultPayload) => void,
  ): Promise<UnlistenFn> {
    return listen<ScanResultPayload>(IPC_EVENTS.SCAN_COMPLETED, (event) => {
      handler(event.payload);
    });
  },

  onScanCancelled(
    handler: (payload: ScanCancelledEvent) => void,
  ): Promise<UnlistenFn> {
    return listen<ScanCancelledEvent>(IPC_EVENTS.SCAN_CANCELLED, (event) => {
      handler(event.payload);
    });
  },

  onScanError(handler: (payload: ScanErrorEvent) => void): Promise<UnlistenFn> {
    return listen<ScanErrorEvent>(IPC_EVENTS.SCAN_ERROR, (event) => {
      handler(event.payload);
    });
  },

  onCleanupProgress(
    handler: (payload: CleanupProgressEvent) => void,
  ): Promise<UnlistenFn> {
    return listen<CleanupProgressEvent>(
      IPC_EVENTS.CLEANUP_PROGRESS,
      (event) => {
        handler(event.payload);
      },
    );
  },
};
