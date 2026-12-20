import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";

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
  it("switches theme cleanly between darkLiquidGlass and cleanAiryLight", async () => {
    const ipc = createMockIpc();
    render(<App storeProps={{ ipc }} />);

    await waitFor(() => {
      expect(document.documentElement.dataset.theme).toBe("darkLiquidGlass");
    });

    const themeBtn = screen.getByRole("button", {
      name: /Ganti ke tema Warm Paper Light/i,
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
      screen.getByRole("button", { name: "File Besar & Aplikasi" }),
    );
    const appCheckbox = screen.getByRole("checkbox", { name: "Pilih Figma" });
    expect(appCheckbox).toBeDisabled();

    fireEvent.click(screen.getByRole("button", { name: /Figma/i }));

    expect(
      screen.getByText("Aplikasi aktif terdaftar di Windows"),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Buka Pengaturan Uninstall Windows" }),
    );
    expect(ipc.openWindowsUninstall).toHaveBeenCalledWith("Figma");

    fireEvent.click(screen.getByRole("button", { name: "Buka di Explorer" }));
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
      screen.getByPlaceholderText("Cari file atau aplikasi"),
    ).toHaveFocus();

    // Expand and collapse sidebar rail toggle
    const expandBtn = screen.getByRole("button", {
      name: "Lebarkan sidebar navigasi",
    });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(expandBtn);
    expect(
      screen.getByRole("button", { name: "Ciutkan sidebar navigasi" }),
    ).toHaveAttribute("aria-expanded", "true");

    // Open responsive SafetyPanel drawer and close with Escape
    const toggleBtn = screen.getByRole("button", { name: "Panel Keamanan" });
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

    fireEvent.click(
      screen.getByRole("button", { name: "Pindah ke Recycle Bin" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Konfirmasi Pindah ke Recycle Bin" }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Pindahkan ke Recycle Bin" }),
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

    fireEvent.click(
      screen.getByRole("button", { name: "Bersihkan ke Recycle Bin" }),
    );
    expect(
      screen.getByRole("dialog", { name: "Konfirmasi Pindah ke Recycle Bin" }),
    ).toBeInTheDocument();
  });
});
