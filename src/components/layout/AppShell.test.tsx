import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";

import App from "../../App";
import {
  DEFAULT_USER_SETTINGS,
  type ScanResultPayload,
} from "../../ipc/types";
import type { LegaEuyIpcApi } from "../../state/appStore";

function createMockIpc(overrides?: Partial<LegaEuyIpcApi>): LegaEuyIpcApi {
  const noopUnlisten = () => Promise.resolve(() => {});
  return {
    getDrivesOverview: vi.fn().mockResolvedValue([
      {
        mountPoint: "C:\\",
        label: "Windows",
        totalBytes: 500_000_000_000,
        availableBytes: 120_000_000_000,
        usedBytes: 380_000_000_000,
        fileSystem: "NTFS",
        isRemovable: false,
      },
    ]),
    startScan: vi.fn().mockResolvedValue({ scanId: "scan-ui-1" }),
    cancelScan: vi.fn().mockResolvedValue(undefined),
    getFolderChildren: vi.fn().mockResolvedValue({
      currentNode: {
        nodeId: "root",
        name: "Root",
        path: "C:\\",
        sizeBytes: 0,
        itemCount: 0,
        isVirtualRoot: true,
      },
      breadcrumbs: [],
      children: [],
      totalChildrenCount: 0,
    }),
    executeCleanup: vi.fn().mockResolvedValue({
      mode: "recycleBin",
      succeededCount: 1,
      reclaimedBytes: 50_000_000,
      skippedItems: [],
      timestampUnixSec: 1_700_000_100,
    }),
    openInExplorer: vi.fn().mockResolvedValue(undefined),
    openWindowsUninstall: vi.fn().mockResolvedValue(undefined),
    getCleanupHistory: vi.fn().mockResolvedValue([]),
    clearCleanupHistory: vi.fn().mockResolvedValue(undefined),
    getSettings: vi.fn().mockResolvedValue(DEFAULT_USER_SETTINGS),
    updateSettings: vi
      .fn()
      .mockImplementation(async (settings) => settings),
    onScanProgress: vi.fn().mockImplementation(noopUnlisten),
    onScanCompleted: vi.fn().mockImplementation(noopUnlisten),
    onScanCancelled: vi.fn().mockImplementation(noopUnlisten),
    onScanError: vi.fn().mockImplementation(noopUnlisten),
    onCleanupProgress: vi.fn().mockImplementation(noopUnlisten),
    ...overrides,
  };
}

const SAMPLE_SCAN_RESULT: ScanResultPayload = {
  scanId: "scan-ui-1",
  mode: "quick",
  durationMs: 250,
  totalSafeReclaimableBytes: 50_000_000,
  junkItems: [
    {
      id: "junk-1",
      path: "C:\\Users\\Demo\\AppData\\Local\\Temp\\cache.tmp",
      displayName: "cache.tmp",
      parentDir: "C:\\Users\\Demo\\AppData\\Local\\Temp",
      isDirectory: false,
      sizeBytes: 50_000_000,
      modifiedUnixSec: 1_700_000_000,
      category: "junk",
      safetyLevel: "safeToDelete",
      defaultChecked: true,
      explanation: {
        headline: "File sementara aman dihapus",
        detail: "File sementara berusia lebih dari 1 jam di folder Temp.",
        ruleCode: "SR-JNK-TEMP",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    },
  ],
  duplicateGroups: [],
  largeAndAppItems: [
    {
      id: "app-locked-1",
      path: "C:\\Program Files\\Figma",
      displayName: "Figma",
      parentDir: "C:\\Program Files",
      isDirectory: true,
      sizeBytes: 420_000_000,
      modifiedUnixSec: 1_700_000_000,
      category: "largeAndApps",
      safetyLevel: "locked",
      defaultChecked: false,
      explanation: {
        headline: "Aplikasi aktif terdaftar di Windows",
        detail: "Hapus melalui Pengaturan Uninstall Windows agar aman.",
        owningAppName: "Figma",
        owningPublisher: "Figma, Inc.",
        ruleCode: "SR-APP-ACTIVE",
        isCloudSynced: false,
        requiresAdminToClean: true,
        canOpenUninstaller: true,
      },
    },
  ],
};

describe("AppShell, SafetyPanel, and theme toggle integration", () => {
  it("switches theme cleanly from SettingsView between darkLiquidGlass and cleanAiryLight", async () => {
    const ipc = createMockIpc();
    render(<App storeProps={{ ipc }} />);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("darkLiquidGlass");
    });

    // Header should not duplicate theme toggle or scan buttons
    expect(
      screen.queryByRole("button", { name: /Switch theme/i }),
    ).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));

    const themeBtn = screen.getByRole("button", {
      name: /Warm Paper Light/i,
    });
    fireEvent.click(themeBtn);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("cleanAiryLight");
      expect(ipc.updateSettings).toHaveBeenCalledWith({
        ...DEFAULT_USER_SETTINGS,
        theme: "cleanAiryLight",
      });
    });
  });

  it("switches UI language live between English default and Bahasa Indonesia", async () => {
    let savedSettings = { ...DEFAULT_USER_SETTINGS };
    const ipc = createMockIpc({
      getSettings: vi.fn().mockImplementation(async () => savedSettings),
      updateSettings: vi.fn().mockImplementation(async (next) => {
        savedSettings = { ...next };
        return savedSettings;
      }),
    });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-ui-1",
            scanResult: SAMPLE_SCAN_RESULT,
            focusedItemId: "junk-1",
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(document.documentElement.lang).toBe("en");
    });

    expect(
      screen.getByText("Windows temporary files is safe to clean."),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Settings" }));
    fireEvent.click(screen.getByRole("button", { name: /Bahasa Indonesia/i }));

    await waitFor(() => {
      expect(document.documentElement.lang).toBe("id");
      expect(ipc.updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({ language: "id" }),
      );
      expect(
        screen.getByRole("heading", { name: "Pengaturan" }),
      ).toBeInTheDocument();
      expect(
        screen.getByText("File sementara Windows aman untuk dibersihkan."),
      ).toBeInTheDocument();
    });

    // Switch back to English immediately without rescanning
    fireEvent.click(screen.getByRole("button", { name: /English \(Default\)/i }));
    await waitFor(() => {
      expect(document.documentElement.lang).toBe("en");
      expect(
        screen.getByRole("heading", { name: "Settings" }),
      ).toBeInTheDocument();
    });
  });

  it("updates SafetyPanel and invokes uninstaller for locked active apps", async () => {
    const ipc = createMockIpc();
    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-ui-1",
            scanResult: SAMPLE_SCAN_RESULT,
            selectedIds: ["junk-1"],
            focusedItemId: "junk-1",
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    // Navigate to Large & Apps tab and inspect locked app
    fireEvent.click(
      screen.getByRole("button", { name: "Large Files & Apps" }),
    );
    const appCheckbox = screen.getByRole("checkbox", { name: "Select Figma" });
    expect(appCheckbox).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Figma/i }));

    expect(
      screen.getByText("Aplikasi aktif terdaftar di Windows"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Open Windows Uninstall Settings" }),
    );
    expect(ipc.openWindowsUninstall).toHaveBeenCalledWith("Figma");

    fireEvent.click(screen.getByRole("button", { name: "Open in Explorer" }));
    expect(ipc.openInExplorer).toHaveBeenCalledWith("C:\\Program Files\\Figma");
  });

  it("supports Ctrl+F search focus and Escape closing responsive SafetyPanel drawer", async () => {
    const ipc = createMockIpc();
    render(<App storeProps={{ ipc }} />);

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    // Ctrl+F focuses search input
    fireEvent.keyDown(window, { key: "f", ctrlKey: true });
    expect(
      screen.getByPlaceholderText("Search files or apps"),
    ).toHaveFocus();

    // Expand and collapse sidebar rail toggle
    const expandBtn = screen.getByRole("button", {
      name: "Expand navigation sidebar",
    });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(expandBtn);
    expect(
      screen.getByRole("button", { name: "Collapse navigation sidebar" }),
    ).toHaveAttribute("aria-expanded", "true");

    // Open responsive SafetyPanel drawer and close with Escape
    const toggleBtn = screen.getByRole("button", { name: "Safety Panel" });
    fireEvent.click(toggleBtn);
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");

    fireEvent.keyDown(window, { key: "Escape" });
    expect(toggleBtn).toHaveAttribute("aria-expanded", "false");
  });

  it("confirms and executes Recycle Bin cleanup from SafetyPanel footer", async () => {
    const ipc = createMockIpc();
    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-ui-1",
            scanResult: SAMPLE_SCAN_RESULT,
            selectedIds: ["junk-1"],
            focusedItemId: "junk-1",
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    const footer = screen
      .getByRole("complementary", { name: "Safety explanation panel" })
      .querySelector("footer");
    expect(footer).not.toBeNull();
    fireEvent.click(
      within(footer as HTMLElement).getByRole("button", {
        name: "Move to Recycle Bin",
      }),
    );
    const dialog = screen.getByRole("dialog", {
      name: "Confirm Move to Recycle Bin",
    });
    expect(dialog).toBeInTheDocument();

    fireEvent.click(
      within(dialog).getByRole("button", { name: "Move to Recycle Bin" }),
    );

    await waitFor(() => {
      expect(ipc.executeCleanup).toHaveBeenCalledWith({
        scanId: "scan-ui-1",
        mode: "recycleBin",
        selectedItemIds: ["junk-1"],
        duplicateKeepOverrides: undefined,
      });
    });
  });

  it("opens Recycle Bin confirmation from compact selection action bar", async () => {
    const ipc = createMockIpc();
    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-ui-1",
            scanResult: SAMPLE_SCAN_RESULT,
            selectedIds: ["junk-1"],
            focusedItemId: "junk-1",
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    const compactBar = screen.getByRole("region", {
      name: "Selected cleanup summary",
    });
    fireEvent.click(
      within(compactBar).getByRole("button", { name: "Move to Recycle Bin" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Confirm Move to Recycle Bin" }),
    ).toBeInTheDocument();
  });

  it("renders_folder_map_tab_and_drills_down_with_breadcrumbs", async () => {
    const scanWithRoot: ScanResultPayload = {
      ...SAMPLE_SCAN_RESULT,
      folderMapRoot: {
        rootNodeId: "root",
        rootLabel: "Scan Cepat",
        rootPath: "C:\\Users\\Demo",
        totalBytes: 1_000_000_000,
        totalItems: 42,
        isVirtualQuickRoot: false,
      },
    };

    const getFolderChildren = vi.fn().mockImplementation(async (req) => {
      if (req.nodeId === "root") {
        return {
          currentNode: {
            nodeId: "root",
            name: "Demo",
            path: "C:\\Users\\Demo",
            sizeBytes: 1_000_000_000,
            itemCount: 42,
            isVirtualRoot: false,
          },
          breadcrumbs: [
            { nodeId: "root", label: "Demo", path: "C:\\Users\\Demo" },
          ],
          children: [
            {
              item: {
                id: "fm-videos",
                path: "C:\\Users\\Demo\\Videos",
                displayName: "Videos",
                parentDir: "C:\\Users\\Demo",
                isDirectory: true,
                sizeBytes: 700_000_000,
                modifiedUnixSec: 1_700_000_000,
                category: "folderMap",
                safetyLevel: "checkFirst",
                defaultChecked: false,
                explanation: {
                  headline: "Folder media pengguna",
                  detail: "Periksa isi folder sebelum menghapus.",
                  ruleCode: "SR-FM-FOLDER",
                  isCloudSynced: false,
                  requiresAdminToClean: false,
                  canOpenUninstaller: false,
                },
              },
              nodeId: "node-videos",
              hasChildren: true,
              itemCount: 15,
              sharePercent: 70,
              containsLockedDescendant: false,
              isDevArtifact: false,
              isSyntheticSummary: false,
            },
          ],
          totalChildrenCount: 1,
        };
      }

      return {
        currentNode: {
          nodeId: "node-videos",
          name: "Videos",
          path: "C:\\Users\\Demo\\Videos",
          sizeBytes: 700_000_000,
          itemCount: 15,
          isVirtualRoot: false,
        },
        breadcrumbs: [
          { nodeId: "root", label: "Demo", path: "C:\\Users\\Demo" },
          {
            nodeId: "node-videos",
            label: "Videos",
            path: "C:\\Users\\Demo\\Videos",
          },
        ],
        children: [
          {
            item: {
              id: "fm-clip",
              path: "C:\\Users\\Demo\\Videos\\clip.mp4",
              displayName: "clip.mp4",
              parentDir: "C:\\Users\\Demo\\Videos",
              isDirectory: false,
              sizeBytes: 700_000_000,
              modifiedUnixSec: 1_700_000_000,
              category: "folderMap",
              safetyLevel: "checkFirst",
              defaultChecked: false,
              explanation: {
                headline: "File video berukuran besar",
                detail: "Pastikan video ini sudah tidak diperlukan.",
                ruleCode: "SR-FM-FILE",
                isCloudSynced: false,
                requiresAdminToClean: false,
                canOpenUninstaller: false,
              },
            },
            nodeId: "node-clip",
            hasChildren: false,
            itemCount: 1,
            sharePercent: 100,
            containsLockedDescendant: false,
            isDevArtifact: false,
            isSyntheticSummary: false,
          },
        ],
        totalChildrenCount: 1,
      };
    });

    const ipc = createMockIpc({ getFolderChildren });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-ui-1",
            scanResult: scanWithRoot,
            selectedIds: [],
            focusedItemId: null,
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Folder Map" }));

    await waitFor(() => {
      expect(getFolderChildren).toHaveBeenCalledWith(
        expect.objectContaining({ scanId: "scan-ui-1", nodeId: "root" }),
      );
    });

    expect(screen.getByText("Visual Folder Map")).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: /Open folder Videos/i }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: /Open folder Videos/i }),
    );

    await waitFor(() => {
      expect(getFolderChildren).toHaveBeenCalledWith(
        expect.objectContaining({ scanId: "scan-ui-1", nodeId: "node-videos" }),
      );
    });

    const ledger = screen.getByRole("region", { name: "Folder Map" });
    expect(within(ledger).getByText("clip.mp4")).toBeInTheDocument();

    // Backspace outside input drills back up to parent
    fireEvent.keyDown(window, { key: "Backspace" });

    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Open folder Videos/i }),
      ).toBeInTheDocument();
    });

    // Drill down again, then click breadcrumb button to return directly to root
    fireEvent.click(
      screen.getByRole("button", { name: /Open folder Videos/i }),
    );
    await waitFor(() => {
      expect(within(ledger).getByText("clip.mp4")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("button", { name: "Demo" }));
    await waitFor(() => {
      expect(
        screen.getByRole("button", { name: /Open folder Videos/i }),
      ).toBeInTheDocument();
    });
  });

  it("excludes focused item from SafetyPanel and saves it to settings", async () => {
    const updateSettings = vi.fn().mockImplementation(async (s) => s);
    const ipc = createMockIpc({ updateSettings });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-ui-1",
            scanResult: SAMPLE_SCAN_RESULT,
            focusedItemId: "junk-1",
            selectedIds: ["junk-1"],
          },
        }}
      />,
    );

    const excludeBtn = screen.getByRole("button", {
      name: "Exclude from Scan",
    });
    fireEvent.click(excludeBtn);

    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          excludedPaths: [SAMPLE_SCAN_RESULT.junkItems[0].path],
        }),
      );
      expect(
        screen.getByText(/Added to Exclusion List/i),
      ).toBeInTheDocument();
    });
  });
});
