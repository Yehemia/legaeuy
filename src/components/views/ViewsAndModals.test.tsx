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
        totalBytes: 512_000_000_000,
        availableBytes: 90_000_000_000,
        usedBytes: 422_000_000_000,
        fileSystem: "NTFS",
        isRemovable: false,
      },
    ]),
    startScan: vi.fn().mockResolvedValue({ scanId: "scan-f6" }),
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
      mode: "permanent",
      succeededCount: 1,
      reclaimedBytes: 150_000_000,
      timestampUnixSec: 1_700_000_900,
      skippedItems: [
        {
          path: "C:\\Users\\Demo\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Cache",
          displayName: "Cache Microsoft Edge",
          sizeBytes: 320_000_000,
          reasonCode: "browserRunning",
          userMessage:
            "Cache Microsoft Edge (320 MB) dilewati karena peramban masih terbuka.",
        },
      ],
    }),
    openInExplorer: vi.fn().mockResolvedValue(undefined),
    openWindowsUninstall: vi.fn().mockResolvedValue(undefined),
    getCleanupHistory: vi.fn().mockResolvedValue([
      {
        id: "hist-1",
        timestampUnixSec: 1_700_000_100,
        mode: "recycleBin",
        succeededCount: 4,
        reclaimedBytes: 210_000_000,
        skippedCount: 0,
      },
    ]),
    clearCleanupHistory: vi.fn().mockResolvedValue(undefined),
    getSettings: vi.fn().mockResolvedValue(DEFAULT_USER_SETTINGS),
    updateSettings: vi.fn().mockImplementation(async (settings) => settings),
    onScanProgress: vi.fn().mockImplementation(noopUnlisten),
    onScanCompleted: vi.fn().mockImplementation(noopUnlisten),
    onScanCancelled: vi.fn().mockImplementation(noopUnlisten),
    onScanError: vi.fn().mockImplementation(noopUnlisten),
    onCleanupProgress: vi.fn().mockImplementation(noopUnlisten),
    ...overrides,
  };
}

const RICH_SCAN_RESULT: ScanResultPayload = {
  scanId: "scan-f6",
  mode: "quick",
  durationMs: 310,
  totalSafeReclaimableBytes: 495_000_000,
  junkItems: [
    {
      id: "junk-edge",
      path: "C:\\Users\\Demo\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default\\Cache",
      displayName: "Cache Microsoft Edge",
      parentDir: "C:\\Users\\Demo\\AppData\\Local\\Microsoft\\Edge\\User Data\\Default",
      isDirectory: true,
      sizeBytes: 320_000_000,
      modifiedUnixSec: 1_700_000_000,
      category: "junk",
      safetyLevel: "safeToDelete",
      defaultChecked: true,
      associatedProcess: "msedge.exe",
      explanation: {
        headline: "Cache peramban aman dibersihkan",
        detail: "Hanya folder cache murni, cookie dan sesi login tidak disentuh.",
        ruleCode: "SR-JNK-BROWSER",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    },
    {
      id: "junk-temp-1",
      path: "C:\\Users\\Demo\\AppData\\Local\\Temp\\dump.tmp",
      displayName: "dump.tmp",
      parentDir: "C:\\Users\\Demo\\AppData\\Local\\Temp",
      isDirectory: false,
      sizeBytes: 25_000_000,
      modifiedUnixSec: 1_700_000_000,
      category: "junk",
      safetyLevel: "safeToDelete",
      defaultChecked: true,
      explanation: {
        headline: "File sementara berusia lebih dari 1 jam",
        detail: "Aman dibersihkan dan akan dibuat ulang bila diperlukan.",
        ruleCode: "SR-JNK-TEMP",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    },
  ],
  duplicateGroups: [
    {
      groupId: "dup-grp-1",
      contentHash: "a1b2c3d4e5f67890",
      fileSizeBytes: 50_000_000,
      reclaimableBytes: 50_000_000,
      keptItemId: "dup-orig",
      members: [
        {
          id: "dup-orig",
          path: "C:\\Users\\Demo\\Documents\\presentasi.pdf",
          displayName: "presentasi.pdf",
          parentDir: "C:\\Users\\Demo\\Documents",
          isDirectory: false,
          sizeBytes: 50_000_000,
          modifiedUnixSec: 1_700_000_000,
          category: "duplicate",
          safetyLevel: "safeToDelete",
          defaultChecked: false,
          explanation: {
            headline: "Salinan asli yang dipertahankan",
            detail: "Minimal satu salinan per grup selalu disimpan.",
            ruleCode: "SR-DUP-EXACT",
            isCloudSynced: false,
            requiresAdminToClean: false,
            canOpenUninstaller: false,
          },
        },
        {
          id: "dup-copy",
          path: "C:\\Users\\Demo\\Downloads\\presentasi (1).pdf",
          displayName: "presentasi (1).pdf",
          parentDir: "C:\\Users\\Demo\\Downloads",
          isDirectory: false,
          sizeBytes: 50_000_000,
          modifiedUnixSec: 1_700_000_200,
          category: "duplicate",
          safetyLevel: "safeToDelete",
          defaultChecked: false,
          explanation: {
            headline: "File duplikat identik 100%",
            detail: "Isi file cocok penuh dengan salinan asli berdasarkan BLAKE3.",
            ruleCode: "SR-DUP-EXACT",
            isCloudSynced: false,
            requiresAdminToClean: false,
            canOpenUninstaller: false,
          },
        },
      ],
    },
  ],
  largeAndAppItems: [
    {
      id: "large-installer",
      path: "C:\\Users\\Demo\\Downloads\\NodeSetup.msi",
      displayName: "NodeSetup.msi",
      parentDir: "C:\\Users\\Demo\\Downloads",
      isDirectory: false,
      sizeBytes: 150_000_000,
      modifiedUnixSec: 1_700_000_000,
      category: "largeAndApps",
      safetyLevel: "safeToDelete",
      defaultChecked: false,
      explanation: {
        headline: "Installer aplikasi yang sudah terpasang",
        detail: "Node.js sudah terpasang aktif di sistem.",
        owningAppName: "Node.js",
        ruleCode: "SR-DL-INSTALLED",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    },
    {
      id: "large-orphan",
      path: "C:\\Program Files\\OldSuite",
      displayName: "OldSuite",
      parentDir: "C:\\Program Files",
      isDirectory: true,
      sizeBytes: 210_000_000,
      modifiedUnixSec: 1_700_000_000,
      category: "largeAndApps",
      safetyLevel: "checkFirst",
      defaultChecked: false,
      explanation: {
        headline: "Folder sisa bekas uninstall",
        detail: "Tidak terdaftar di aplikasi aktif, memerlukan izin UAC.",
        ruleCode: "SR-ORP-PF",
        isCloudSynced: false,
        requiresAdminToClean: true,
        canOpenUninstaller: false,
      },
    },
    {
      id: "large-locked",
      path: "C:\\Program Files\\VSCode",
      displayName: "Visual Studio Code",
      parentDir: "C:\\Program Files",
      isDirectory: true,
      sizeBytes: 600_000_000,
      modifiedUnixSec: 1_700_000_000,
      category: "largeAndApps",
      safetyLevel: "locked",
      defaultChecked: false,
      explanation: {
        headline: "Aplikasi aktif terdaftar di Windows",
        detail: "Dikunci agar aplikasi tidak rusak.",
        owningAppName: "Visual Studio Code",
        ruleCode: "SR-APP-ACTIVE",
        isCloudSynced: false,
        requiresAdminToClean: true,
        canOpenUninstaller: true,
      },
    },
  ],
};

describe("Fase 6 views, virtualized list keyboard nav, and modals", () => {
  it("renders scanning and error states with real cancel and retry controls", async () => {
    const ipc = createMockIpc();
    const { unmount } = render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "scanning",
            activeScanId: "scan-live",
            scanProgress: {
              scanId: "scan-live",
              phase: "duplicates",
              currentPath: "C:\\Users\\Demo\\Downloads",
              scannedFilesCount: 142,
              discoveredBytes: 85_000_000,
              elapsedMs: 12_000,
              estimatedRemainingSec: 18,
              phaseProgressPercent: 64,
            },
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    expect(
      screen.getByText(/Mencocokkan File Duplikat \(BLAKE3\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Durasi 00:12/i)).toBeInTheDocument();
    expect(screen.getByText(/Estimasi sisa ~18 dtk \(64%\)/i)).toBeInTheDocument();
    expect(screen.getByRole("progressbar")).toHaveAttribute(
      "aria-valuenow",
      "64",
    );
    expect(screen.getByText("Membaca")).toBeInTheDocument();

    // Switching to another scan category tab while scanning keeps showing live scan progress
    fireEvent.click(screen.getByRole("button", { name: "File Sampah" }));
    expect(
      screen.getByText(/Mencocokkan File Duplikat \(BLAKE3\)/i),
    ).toBeInTheDocument();
    expect(screen.getByText("C:\\Users\\Demo\\Downloads")).toBeInTheDocument();
    expect(
      screen.queryByText(/Belum ada pemindaian aktif/i),
    ).not.toBeInTheDocument();

    // Switching to History while scanning shows the header scan rail cleanly
    fireEvent.click(screen.getByRole("button", { name: "Riwayat" }));
    expect(document.querySelector(".header-scan-rail")).toBeInTheDocument();

    const cancelButtons = screen.getAllByRole("button", {
      name: "Batalkan Scan",
    });
    fireEvent.click(cancelButtons[0]!);
    expect(ipc.cancelScan).toHaveBeenCalledWith("scan-live");

    unmount();

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "error",
            scanError: {
              scanId: "scan-err",
              targetPath: "E:\\",
              message: "Drive eksternal terputus saat pemindaian berlangsung.",
            },
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(
        screen.getByText(/Drive eksternal terputus saat pemindaian berlangsung/i),
      ).toBeInTheDocument();
    });
  });

  it("supports keyboard navigation in VirtualFileList and safety filter tabs in LargeAndAppsView", async () => {
    const ipc = createMockIpc();
    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: RICH_SCAN_RESULT,
            selectedIds: ["junk-edge"],
            focusedItemId: "junk-edge",
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    // Switch to Junk view and test ArrowDown + Space keyboard controls
    fireEvent.click(screen.getByRole("button", { name: "File Sampah" }));
    const firstRowBtn = screen.getByRole("button", {
      name: /Cache Microsoft Edge/i,
    });
    fireEvent.keyDown(firstRowBtn, { key: "ArrowDown" });
    expect(
      screen.getByText("File sementara berusia lebih dari 1 jam"),
    ).toBeInTheDocument();

    const secondRowBtn = screen.getByRole("button", { name: /dump\.tmp/i });
    fireEvent.keyDown(secondRowBtn, { key: " " });
    expect(
      screen.getByRole("checkbox", { name: "Pilih dump.tmp" }),
    ).toBeChecked();

    // Switch to Large & Apps and filter by Dikunci
    fireEvent.click(
      screen.getByRole("button", { name: "File Besar & Aplikasi" }),
    );
    fireEvent.click(screen.getByRole("tab", { name: /Dikunci/i }));
    expect(screen.getByText("Visual Studio Code")).toBeInTheDocument();
    expect(screen.queryByText("NodeSetup.msi")).not.toBeInTheDocument();
  });

  it("enforces duplicate last-copy guard and swaps kept original cleanly", async () => {
    const ipc = createMockIpc();
    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: RICH_SCAN_RESULT,
            selectedIds: [],
            focusedItemId: null,
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole("button", { name: "File Duplikat" }));

    const origCheckbox = screen.getByRole("checkbox", {
      name: /presentasi\.pdf dipertahankan sebagai salinan asli/i,
    });
    expect(origCheckbox).toBeDisabled();

    fireEvent.click(
      screen.getByRole("button", { name: "Pilih Semua Duplikat Ekstra" }),
    );
    const copyCheckbox = screen.getByRole("checkbox", {
      name: "Pilih salinan presentasi (1).pdf",
    });
    expect(copyCheckbox).toBeChecked();

    // Swap kept original to presentasi (1).pdf -> must uncheck and disable it
    fireEvent.click(screen.getByRole("button", { name: "Jadikan Asli" }));
    expect(
      screen.getByRole("checkbox", {
        name: /presentasi \(1\)\.pdf dipertahankan sebagai salinan asli/i,
      }),
    ).toBeDisabled();

    // Unlocking the original lets the user select every copy and warns in confirm modal
    fireEvent.click(
      screen.getByRole("button", { name: "Buka kunci salinan asli" }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Pilih semua salinan" }),
    );
    expect(
      screen.getByRole("checkbox", {
        name: /Pilih salinan asli presentasi \(1\)\.pdf/i,
      }),
    ).toBeChecked();

    fireEvent.click(
      screen.getByRole("button", { name: "Pindah ke Recycle Bin" }),
    );
    expect(
      screen.getByText(/Hapus Penuh Grup Duplikat:/i),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Pindahkan ke Recycle Bin" }),
    );
    await waitFor(() => {
      expect(ipc.executeCleanup).toHaveBeenCalledWith(
        expect.objectContaining({
          allowDeleteAllDuplicateGroupIds: ["dup-grp-1"],
          selectedItemIds: expect.arrayContaining(["dup-orig", "dup-copy"]),
        }),
      );
    });
  });

  it("shows cross-category permanent modal with UAC notice and renders partial skip report", async () => {
    const ipc = createMockIpc();
    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: RICH_SCAN_RESULT,
            selectedIds: ["junk-edge", "large-orphan"],
            focusedItemId: "large-orphan",
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    fireEvent.click(screen.getByRole("button", { name: "Hapus Permanen..." }));

    const confirmDialog = screen.getByRole("dialog", {
      name: "Konfirmasi Hapus Permanen",
    });
    expect(confirmDialog).toBeInTheDocument();
    expect(
      screen.getByText(/Peringatan Penghapusan Permanen:/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/jendela persetujuan Administrator \(UAC\)/i),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Hapus Permanen Sekarang" }),
    );

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", {
          name: /Laporan Pembersihan \(Hapus Permanen\)/i,
        }),
      ).toBeInTheDocument();
    });

    expect(
      screen.getByText(/dilewati karena peramban masih terbuka/i),
    ).toBeInTheDocument();

    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  });

  it("opens ScanTargetDialog for deep drive and custom folder scans, and saves settings", async () => {
    const ipc = createMockIpc();
    const pickDirectory = vi.fn().mockResolvedValue("D:\\ProyekVideo");

    render(<App storeProps={{ ipc }} onPickDirectory={pickDirectory} />);

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    // Open target dialog from header and verify Tab focus trap + Escape focus restoration (R-32)
    const openPickerBtn = screen.getAllByRole("button", {
      name: "Pilih Drive / Folder",
    })[0]!;
    openPickerBtn.focus();
    fireEvent.click(openPickerBtn);
    const targetDialog = screen.getByRole("dialog", {
      name: "Pilih Drive atau Folder untuk Dipindai",
    });
    expect(targetDialog).toBeInTheDocument();

    const closeIconBtn = screen.getByRole("button", {
      name: "Tutup dialog pilih target pemindaian",
    });
    const footerCloseBtn = screen.getByRole("button", { name: "Tutup" });
    expect(document.activeElement).toBe(closeIconBtn);

    // Shift+Tab from first focusable wraps to last focusable inside modal
    fireEvent.keyDown(window, { key: "Tab", shiftKey: true });
    expect(document.activeElement).toBe(footerCloseBtn);

    // Tab from last focusable wraps back to first focusable inside modal
    fireEvent.keyDown(window, { key: "Tab" });
    expect(document.activeElement).toBe(closeIconBtn);

    // Escape closes dialog and restores focus to trigger button
    fireEvent.keyDown(window, { key: "Escape" });
    expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
    expect(document.activeElement).toBe(openPickerBtn);

    // Re-open target dialog and trigger custom folder scan
    fireEvent.click(openPickerBtn);
    expect(
      screen.getByRole("dialog", {
        name: "Pilih Drive atau Folder untuk Dipindai",
      }),
    ).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Pilih Folder Kustom..." }),
    );
    await waitFor(() => {
      expect(ipc.startScan).toHaveBeenCalledWith({
        mode: "customFolder",
        targetPath: "D:\\ProyekVideo",
        minLargeFileBytes: DEFAULT_USER_SETTINGS.minLargeFileBytes,
        minDuplicateBytes: DEFAULT_USER_SETTINGS.minDuplicateBytes,
      });
    });

    // Check History view displays loaded session
    fireEvent.click(screen.getByRole("button", { name: "Riwayat" }));
    expect(screen.getByText(/4 berhasil/i)).toBeInTheDocument();

    // Check Settings view saves threshold changes
    fireEvent.click(screen.getByRole("button", { name: "Pengaturan" }));
    fireEvent.change(
      screen.getByLabelText("Ukuran minimum File Besar (MB)"),
      { target: { value: "250" } },
    );
    fireEvent.click(
      screen.getByRole("button", { name: "Simpan Ambang Batas" }),
    );
    await waitFor(() => {
      expect(ipc.updateSettings).toHaveBeenCalledWith({
        ...DEFAULT_USER_SETTINGS,
        minLargeFileBytes: 250 * 1024 * 1024,
      });
    });
  });

  it("virtualizes large item lists (> 50 rows) without mounting every DOM node", async () => {
    const ipc = createMockIpc();
    const manyJunkItems = Array.from({ length: 120 }, (_, i) => ({
      id: `bulk-${i}`,
      path: `C:\\Users\\Demo\\AppData\\Local\\Temp\\file-${i}.tmp`,
      displayName: `file-${i}.tmp`,
      parentDir: "C:\\Users\\Demo\\AppData\\Local\\Temp",
      isDirectory: false,
      sizeBytes: 1_000_000,
      modifiedUnixSec: 1_700_000_000,
      category: "junk" as const,
      safetyLevel: "safeToDelete" as const,
      defaultChecked: true,
      explanation: {
        headline: "File sementara aman dihapus",
        detail: "Aman dibersihkan.",
        ruleCode: "SR-JNK-TEMP",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    }));

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "junk",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-bulk",
            scanResult: {
              scanId: "scan-bulk",
              mode: "quick",
              durationMs: 120,
              junkItems: manyJunkItems,
              duplicateGroups: [],
              largeAndAppItems: [],
              totalSafeReclaimableBytes: 120_000_000,
            },
            selectedIds: manyJunkItems.map((i) => i.id),
            focusedItemId: "bulk-0",
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    const renderedCheckboxes = screen.getAllByRole("checkbox");
    expect(renderedCheckboxes.length).toBeGreaterThan(0);
    expect(renderedCheckboxes.length).toBeLessThan(40);
  });

  it("paginates and filters large duplicate group lists (> 20 groups) without mounting all cards", async () => {
    const ipc = createMockIpc();
    const manyDuplicateGroups = Array.from({ length: 45 }, (_, i) => {
      const sizeBytes = i < 5 ? 15_000_000 : 200_000;
      return {
        groupId: `dup-bulk-${i}`,
        contentHash: `hash-${i}`,
        fileSizeBytes: sizeBytes,
        reclaimableBytes: sizeBytes,
        keptItemId: `orig-${i}`,
        members: [
          {
            id: `orig-${i}`,
            path: `C:\\Users\\Demo\\Documents\\file-${i}.bin`,
            displayName: `file-${i}.bin`,
            parentDir: "C:\\Users\\Demo\\Documents",
            isDirectory: false,
            sizeBytes,
            modifiedUnixSec: 1_700_000_000,
            category: "duplicate" as const,
            safetyLevel: "safeToDelete" as const,
            defaultChecked: false,
            explanation: {
              headline: "Salinan asli yang dipertahankan",
              detail: "Minimal satu salinan per grup selalu disimpan.",
              ruleCode: "SR-DUP-ORIGINAL",
              isCloudSynced: false,
              requiresAdminToClean: false,
              canOpenUninstaller: false,
            },
          },
          {
            id: `copy-${i}`,
            path: `C:\\Users\\Demo\\Downloads\\file-${i} (1).bin`,
            displayName: `file-${i} (1).bin`,
            parentDir: "C:\\Users\\Demo\\Downloads",
            isDirectory: false,
            sizeBytes,
            modifiedUnixSec: 1_700_000_100,
            category: "duplicate" as const,
            safetyLevel: "safeToDelete" as const,
            defaultChecked: false,
            explanation: {
              headline: "File duplikat identik 100%",
              detail: "Isi file cocok penuh berdasarkan BLAKE3.",
              ruleCode: "SR-DUP-EXTRA",
              isCloudSynced: false,
              requiresAdminToClean: false,
              canOpenUninstaller: false,
            },
          },
        ],
      };
    });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "duplicates",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-dup-bulk",
            scanResult: {
              scanId: "scan-dup-bulk",
              mode: "quick",
              durationMs: 120,
              junkItems: [],
              duplicateGroups: manyDuplicateGroups,
              largeAndAppItems: [],
              totalSafeReclaimableBytes: 0,
            },
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    // Only 20 groups mounted on page 1 (instead of all 45)
    expect(screen.getByText(/Halaman 1 dari 3/i)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Jadikan Asli" })).toHaveLength(
      20,
    );

    // Select extra copies on page 1 only -> 20 selected
    fireEvent.click(
      screen.getByRole("button", { name: "Pilih Ekstra Halaman Ini" }),
    );
    expect(
      screen.getByText(/20 item terpilih lintas kategori/i),
    ).toBeInTheDocument();

    // Navigate to page 3 -> remaining 5 groups
    fireEvent.click(screen.getByRole("button", { name: "Berikutnya" }));
    expect(screen.getByText(/Halaman 2 dari 3/i)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Berikutnya" }));
    expect(screen.getByText(/Halaman 3 dari 3/i)).toBeInTheDocument();
    expect(screen.getAllByRole("button", { name: "Jadikan Asli" })).toHaveLength(
      5,
    );

    // Filter >= 10 MB narrows to 5 large groups on 1 page
    fireEvent.click(screen.getByRole("tab", { name: />= 10 MB/i }));
    expect(screen.getAllByRole("button", { name: "Jadikan Asli" })).toHaveLength(
      5,
    );
    expect(screen.queryByText(/Halaman 1 dari/i)).not.toBeInTheDocument();
  });

  it("renders 6 junk filter tabs with dev cache note and opt-in selection", async () => {
    const ipc = createMockIpc();
    const scanResult: ScanResultPayload = {
      ...RICH_SCAN_RESULT,
      junkItems: [
        ...RICH_SCAN_RESULT.junkItems,
        {
          id: "junk-discord",
          path: "C:\\Users\\Demo\\AppData\\Roaming\\discord\\Cache",
          displayName: "Cache Discord",
          parentDir: "C:\\Users\\Demo\\AppData\\Roaming\\discord",
          isDirectory: true,
          sizeBytes: 80_000_000,
          modifiedUnixSec: 1_700_000_000,
          category: "junk",
          safetyLevel: "safeToDelete",
          defaultChecked: true,
          associatedProcess: "Discord.exe",
          explanation: {
            headline: "Cache Discord aman dibersihkan",
            detail: "Tidak menyentuh sesi login Discord.",
            ruleCode: "SR-JNK-APP-DISCORD",
            isCloudSynced: false,
            requiresAdminToClean: false,
            canOpenUninstaller: false,
          },
        },
        {
          id: "junk-npm",
          path: "C:\\Users\\Demo\\AppData\\Local\\npm-cache\\_cacache",
          displayName: "_cacache",
          parentDir: "C:\\Users\\Demo\\AppData\\Local\\npm-cache",
          isDirectory: true,
          sizeBytes: 350_000_000,
          modifiedUnixSec: 1_700_000_000,
          category: "junk",
          safetyLevel: "safeToDelete",
          defaultChecked: false,
          explanation: {
            headline: "Cache paket npm",
            detail: "Paket akan diunduh ulang saat dibutuhkan.",
            ruleCode: "SR-JNK-DEV-NPM",
            isCloudSynced: false,
            requiresAdminToClean: false,
            canOpenUninstaller: false,
          },
        },
      ],
    };

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "junk",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult,
            selectedIds: [],
            focusedItemId: null,
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    // Verify all 6 rule-code-based filter tabs exist
    expect(screen.getByRole("tab", { name: /Semua/i })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /Cache Browser/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /Cache Aplikasi/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /Cache Developer/i }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /File Sementara & Sistem/i }),
    ).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Cache GPU/i })).toBeInTheDocument();

    // Selecting all safe junk must NOT check SR-JNK-DEV-NPM
    fireEvent.click(
      screen.getByRole("button", { name: "Pilih Semua Sampah Aman" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Pilih Cache Microsoft Edge" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Pilih _cacache" }),
    ).not.toBeChecked();

    // Cache Aplikasi separates Discord from Cache Browser even with associatedProcess
    fireEvent.click(screen.getByRole("tab", { name: /Cache Browser/i }));
    expect(screen.getByText("Cache Microsoft Edge")).toBeInTheDocument();
    expect(screen.queryByText("Cache Discord")).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("tab", { name: /Cache Aplikasi/i }));
    expect(screen.getByText("Cache Discord")).toBeInTheDocument();

    // Cache Developer tab shows note and allows one-click opt-in
    fireEvent.click(screen.getByRole("tab", { name: /Cache Developer/i }));
    expect(
      screen.getByText(/Cache developer tidak dicentang otomatis/i),
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole("button", { name: "Pilih Aman di Filter (1)" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Pilih _cacache" }),
    ).toBeChecked();
  });

  it("excludes dev caches from Pilih Aman di Filter outside the Cache Developer tab", async () => {
    const ipc = createMockIpc();
    const scanResult: ScanResultPayload = {
      ...RICH_SCAN_RESULT,
      junkItems: [
        {
          id: "junk-chrome-cache",
          path: "C:\\Users\\Demo\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache\\Cache_Data",
          displayName: "Chrome Cache",
          parentDir:
            "C:\\Users\\Demo\\AppData\\Local\\Google\\Chrome\\User Data\\Default\\Cache",
          isDirectory: true,
          sizeBytes: 120_000_000,
          modifiedUnixSec: 1_700_000_000,
          category: "junk",
          safetyLevel: "safeToDelete",
          defaultChecked: true,
          associatedProcess: "chrome.exe",
          explanation: {
            headline: "Cache Chrome aman dibersihkan",
            detail: "Cookie dan sesi login tidak disentuh.",
            ruleCode: "SR-JNK-CHROME",
            isCloudSynced: false,
            requiresAdminToClean: false,
            canOpenUninstaller: false,
          },
        },
        {
          id: "junk-npm-cache",
          path: "C:\\Users\\Demo\\AppData\\Local\\npm-cache\\_cacache",
          displayName: "npm-cache",
          parentDir: "C:\\Users\\Demo\\AppData\\Local\\npm-cache",
          isDirectory: true,
          sizeBytes: 350_000_000,
          modifiedUnixSec: 1_700_000_000,
          category: "junk",
          safetyLevel: "safeToDelete",
          defaultChecked: false,
          explanation: {
            headline: "Cache paket npm",
            detail: "Paket akan diunduh ulang saat dibutuhkan.",
            ruleCode: "SR-JNK-DEV-NPM",
            isCloudSynced: false,
            requiresAdminToClean: false,
            canOpenUninstaller: false,
          },
        },
      ],
    };

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "junk",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult,
            selectedIds: [],
            focusedItemId: null,
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    const searchInput = screen.getByRole("searchbox");
    fireEvent.change(searchInput, { target: { value: "cache" } });

    // On Semua tab, only the defaultChecked Chrome cache counts and gets selected.
    fireEvent.click(
      screen.getByRole("button", { name: "Pilih Aman di Filter (1)" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Pilih Chrome Cache" }),
    ).toBeChecked();
    expect(
      screen.getByRole("checkbox", { name: "Pilih npm-cache" }),
    ).not.toBeChecked();

    // On Cache Developer tab, npm-cache counts and gets selected on explicit click.
    fireEvent.click(screen.getByRole("tab", { name: /Cache Developer/i }));
    fireEvent.click(
      screen.getByRole("button", { name: "Pilih Aman di Filter (1)" }),
    );
    expect(
      screen.getByRole("checkbox", { name: "Pilih npm-cache" }),
    ).toBeChecked();
  });

  it("shows Peta Folder chip and requires explicit confirmation for threatened duplicate groups", async () => {
    const ipc = createMockIpc();
    const folderItem = {
      id: "fm-demo-root",
      path: "C:\\Users\\Demo",
      displayName: "Demo",
      parentDir: "C:\\Users",
      isDirectory: true,
      sizeBytes: 500_000_000,
      modifiedUnixSec: 1_700_000_000,
      category: "folderMap" as const,
      safetyLevel: "checkFirst" as const,
      defaultChecked: false,
      explanation: {
        headline: "Folder pengguna",
        detail: "Folder induk berisi file pengguna.",
        ruleCode: "SR-FM-FOLDER",
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
    };

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: RICH_SCAN_RESULT,
            folderMapItemsById: { "fm-demo-root": folderItem },
            selectedIds: ["fm-demo-root"],
            focusedItemId: "fm-demo-root",
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getDrivesOverview).toHaveBeenCalled();
    });

    // SafetyPanel footer shows Peta Folder chip
    expect(screen.getByText("Peta Folder: 1")).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Pindah ke Recycle Bin" }),
    );

    const dialog = screen.getByRole("dialog", {
      name: "Konfirmasi Pindah ke Recycle Bin",
    });
    expect(dialog).toBeInTheDocument();
    expect(
      screen.getByText(/presentasi\.pdf \(2 salinan\)/i),
    ).toBeInTheDocument();

    const submitBtn = screen.getByRole("button", {
      name: "Pindahkan ke Recycle Bin",
    });
    expect(submitBtn).toBeDisabled();

    const confirmCheckbox = screen.getByRole("checkbox", {
      name: /Saya mengerti dan menyetujui penghapusan seluruh salinan/i,
    });
    fireEvent.click(confirmCheckbox);
    expect(submitBtn).not.toBeDisabled();

    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(ipc.executeCleanup).toHaveBeenCalledWith(
        expect.objectContaining({
          scanId: "scan-f6",
          mode: "recycleBin",
          selectedItemIds: ["fm-demo-root"],
          allowDeleteAllDuplicateGroupIds: ["dup-grp-1"],
        }),
      );
    });
  });

  it("syncs_treemap_and_ledger_focus_with_safety_panel_and_disables_locked_parent", async () => {
    const scanWithRoot: ScanResultPayload = {
      ...RICH_SCAN_RESULT,
      folderMapRoot: {
        rootNodeId: "root",
        rootLabel: "C:\\",
        rootPath: "C:\\",
        totalBytes: 2_000_000_000,
        totalItems: 20,
        isVirtualQuickRoot: false,
      },
    };

    const getFolderChildren = vi.fn().mockResolvedValue({
      currentNode: {
        nodeId: "root",
        name: "C:\\",
        path: "C:\\",
        sizeBytes: 2_000_000_000,
        itemCount: 20,
        isVirtualRoot: false,
      },
      breadcrumbs: [{ nodeId: "root", label: "C:\\", path: "C:\\" }],
      children: [
        {
          item: {
            id: "fm-parent-locked",
            path: "C:\\MixedFolder",
            displayName: "MixedFolder",
            parentDir: "C:\\",
            isDirectory: true,
            sizeBytes: 1_200_000_000,
            modifiedUnixSec: 1_700_000_000,
            category: "folderMap",
            safetyLevel: "checkFirst",
            defaultChecked: false,
            explanation: {
              headline: "Folder induk berisi item terkunci",
              detail: "Tidak dapat dicentang langsung karena berisi file sistem atau aplikasi aktif.",
              ruleCode: "SR-FM-LOCKED-PARENT",
              isCloudSynced: false,
              requiresAdminToClean: false,
              canOpenUninstaller: false,
            },
          },
          nodeId: "node-mixed",
          hasChildren: true,
          itemCount: 12,
          sharePercent: 60,
          containsLockedDescendant: true,
          isDevArtifact: false,
          isSyntheticSummary: false,
        },
        {
          item: {
            id: "fm-dev-modules",
            path: "C:\\node_modules",
            displayName: "node_modules",
            parentDir: "C:\\",
            isDirectory: true,
            sizeBytes: 800_000_000,
            modifiedUnixSec: 1_700_000_000,
            category: "folderMap",
            safetyLevel: "checkFirst",
            defaultChecked: false,
            explanation: {
              headline: "Folder dependensi proyek Node.js",
              detail: "Dapat dipasang ulang lewat npm install jika diperlukan.",
              ruleCode: "SR-FM-DEV",
              isCloudSynced: false,
              requiresAdminToClean: false,
              canOpenUninstaller: false,
            },
          },
          nodeId: "node-modules",
          hasChildren: true,
          itemCount: 8,
          sharePercent: 40,
          containsLockedDescendant: false,
          isDevArtifact: true,
          isSyntheticSummary: false,
        },
      ],
      totalChildrenCount: 2,
    });

    const ipc = createMockIpc({ getFolderChildren });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "folderMap",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: scanWithRoot,
            selectedIds: [],
            focusedItemId: null,
          },
        }}
      />,
    );

    const ledger = screen.getByRole("region", { name: "Daftar isi folder" });
    await waitFor(() => {
      expect(within(ledger).getByText("MixedFolder")).toBeInTheDocument();
    });

    const lockedParentCheckbox = screen.getByRole("checkbox", {
      name: "Pilih MixedFolder",
    });
    expect(lockedParentCheckbox).toBeDisabled();

    const devCheckbox = screen.getByRole("checkbox", {
      name: "Pilih node_modules",
    });
    expect(devCheckbox).not.toBeDisabled();
    expect(screen.getByText("Folder Proyek/Dev")).toBeInTheDocument();

    // Clicking treemap tile updates SafetyPanel
    fireEvent.click(screen.getByRole("button", { name: /MixedFolder,/i }));
    expect(
      screen.getByText("Folder induk berisi item terkunci"),
    ).toBeInTheDocument();

    // Clicking ledger row updates SafetyPanel to dev folder
    fireEvent.click(
      screen.getByRole("button", { name: /node_modules.*Folder Proyek\/Dev/i }),
    );
    expect(
      screen.getByText("Folder dependensi proyek Node.js"),
    ).toBeInTheDocument();
  });

  it("ignores_stale_ipc_response_on_rapid_drill_down", async () => {
    const scanWithRoot: ScanResultPayload = {
      ...RICH_SCAN_RESULT,
      folderMapRoot: {
        rootNodeId: "root",
        rootLabel: "Root",
        rootPath: "C:\\",
        totalBytes: 1_000_000_000,
        totalItems: 2,
        isVirtualQuickRoot: false,
      },
    };

    let resolveFirst!: (val: unknown) => void;
    let resolveSecond!: (val: unknown) => void;

    const getFolderChildren = vi.fn().mockImplementation((req) => {
      if (req.nodeId === "root") {
        return Promise.resolve({
          currentNode: {
            nodeId: "root",
            name: "Root",
            path: "C:\\",
            sizeBytes: 1_000_000_000,
            itemCount: 2,
            isVirtualRoot: false,
          },
          breadcrumbs: [{ nodeId: "root", label: "Root", path: "C:\\" }],
          children: [
            {
              item: {
                id: "fm-a",
                path: "C:\\Alpha",
                displayName: "Alpha",
                parentDir: "C:\\",
                isDirectory: true,
                sizeBytes: 500_000_000,
                modifiedUnixSec: 1_700_000_000,
                category: "folderMap",
                safetyLevel: "checkFirst",
                defaultChecked: false,
                explanation: {
                  headline: "Folder Alpha",
                  detail: "Detail Alpha",
                  ruleCode: "SR-FM-FOLDER",
                  isCloudSynced: false,
                  requiresAdminToClean: false,
                  canOpenUninstaller: false,
                },
              },
              nodeId: "node-alpha",
              hasChildren: true,
              itemCount: 1,
              sharePercent: 50,
              containsLockedDescendant: false,
              isDevArtifact: false,
              isSyntheticSummary: false,
            },
            {
              item: {
                id: "fm-b",
                path: "C:\\Beta",
                displayName: "Beta",
                parentDir: "C:\\",
                isDirectory: true,
                sizeBytes: 500_000_000,
                modifiedUnixSec: 1_700_000_000,
                category: "folderMap",
                safetyLevel: "checkFirst",
                defaultChecked: false,
                explanation: {
                  headline: "Folder Beta",
                  detail: "Detail Beta",
                  ruleCode: "SR-FM-FOLDER",
                  isCloudSynced: false,
                  requiresAdminToClean: false,
                  canOpenUninstaller: false,
                },
              },
              nodeId: "node-beta",
              hasChildren: true,
              itemCount: 1,
              sharePercent: 50,
              containsLockedDescendant: false,
              isDevArtifact: false,
              isSyntheticSummary: false,
            },
          ],
          totalChildrenCount: 2,
        });
      }
      if (req.nodeId === "node-alpha") {
        return new Promise((resolve) => {
          resolveFirst = resolve;
        });
      }
      return new Promise((resolve) => {
        resolveSecond = resolve;
      });
    });

    const ipc = createMockIpc({ getFolderChildren });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "folderMap",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: scanWithRoot,
          },
        }}
      />,
    );

    const ledger = screen.getByRole("region", { name: "Daftar isi folder" });
    await waitFor(() => {
      expect(within(ledger).getByText("Alpha")).toBeInTheDocument();
      expect(within(ledger).getByText("Beta")).toBeInTheDocument();
    });

    fireEvent.click(
      screen.getByRole("button", { name: /Masuk ke folder Alpha/i }),
    );
    fireEvent.click(
      screen.getByRole("button", { name: /Masuk ke folder Beta/i }),
    );

    // Resolve second request BEFORE first request
    resolveSecond({
      currentNode: {
        nodeId: "node-beta",
        name: "Beta",
        path: "C:\\Beta",
        sizeBytes: 500_000_000,
        itemCount: 1,
        isVirtualRoot: false,
      },
      breadcrumbs: [
        { nodeId: "root", label: "Root", path: "C:\\" },
        { nodeId: "node-beta", label: "Beta", path: "C:\\Beta" },
      ],
      children: [
        {
          item: {
            id: "fm-beta-file",
            path: "C:\\Beta\\beta-only.bin",
            displayName: "beta-only.bin",
            parentDir: "C:\\Beta",
            isDirectory: false,
            sizeBytes: 500_000_000,
            modifiedUnixSec: 1_700_000_000,
            category: "folderMap",
            safetyLevel: "checkFirst",
            defaultChecked: false,
            explanation: {
              headline: "File Beta",
              detail: "Detail Beta",
              ruleCode: "SR-FM-FILE",
              isCloudSynced: false,
              requiresAdminToClean: false,
              canOpenUninstaller: false,
            },
          },
          nodeId: "node-beta-file",
          hasChildren: false,
          itemCount: 1,
          sharePercent: 100,
          containsLockedDescendant: false,
          isDevArtifact: false,
          isSyntheticSummary: false,
        },
      ],
      totalChildrenCount: 1,
    });

    await waitFor(() => {
      expect(within(ledger).getByText("beta-only.bin")).toBeInTheDocument();
    });

    // Now resolve the stale first request; UI must NOT regress to Alpha
    resolveFirst({
      currentNode: {
        nodeId: "node-alpha",
        name: "Alpha",
        path: "C:\\Alpha",
        sizeBytes: 500_000_000,
        itemCount: 1,
        isVirtualRoot: false,
      },
      breadcrumbs: [
        { nodeId: "root", label: "Root", path: "C:\\" },
        { nodeId: "node-alpha", label: "Alpha", path: "C:\\Alpha" },
      ],
      children: [
        {
          item: {
            id: "fm-alpha-stale",
            path: "C:\\Alpha\\alpha-stale.bin",
            displayName: "alpha-stale.bin",
            parentDir: "C:\\Alpha",
            isDirectory: false,
            sizeBytes: 500_000_000,
            modifiedUnixSec: 1_700_000_000,
            category: "folderMap",
            safetyLevel: "checkFirst",
            defaultChecked: false,
            explanation: {
              headline: "File Alpha",
              detail: "Detail Alpha",
              ruleCode: "SR-FM-FILE",
              isCloudSynced: false,
              requiresAdminToClean: false,
              canOpenUninstaller: false,
            },
          },
          nodeId: "node-alpha-file",
          hasChildren: false,
          itemCount: 1,
          sharePercent: 100,
          containsLockedDescendant: false,
          isDevArtifact: false,
          isSyntheticSummary: false,
        },
      ],
      totalChildrenCount: 1,
    });

    await waitFor(() => {
      expect(within(ledger).getByText("beta-only.bin")).toBeInTheDocument();
    });
    expect(within(ledger).queryByText("alpha-stale.bin")).not.toBeInTheDocument();
  });

  it("shows_duplicate_override_checkbox_in_confirm_modal_for_folder_selection", async () => {
    const scanWithRoot: ScanResultPayload = {
      ...RICH_SCAN_RESULT,
      folderMapRoot: {
        rootNodeId: "root",
        rootLabel: "Users",
        rootPath: "C:\\Users",
        totalBytes: 500_000_000,
        totalItems: 1,
        isVirtualQuickRoot: false,
      },
    };

    const getFolderChildren = vi.fn().mockResolvedValue({
      currentNode: {
        nodeId: "root",
        name: "Users",
        path: "C:\\Users",
        sizeBytes: 500_000_000,
        itemCount: 1,
        isVirtualRoot: false,
      },
      breadcrumbs: [{ nodeId: "root", label: "Users", path: "C:\\Users" }],
      children: [
        {
          item: {
            id: "fm-demo-dir",
            path: "C:\\Users\\Demo",
            displayName: "Demo",
            parentDir: "C:\\Users",
            isDirectory: true,
            sizeBytes: 500_000_000,
            modifiedUnixSec: 1_700_000_000,
            category: "folderMap",
            safetyLevel: "checkFirst",
            defaultChecked: false,
            explanation: {
              headline: "Folder pengguna",
              detail: "Berisi seluruh salinan grup duplikat presentasi.pdf.",
              ruleCode: "SR-FM-FOLDER",
              isCloudSynced: false,
              requiresAdminToClean: false,
              canOpenUninstaller: false,
            },
          },
          nodeId: "node-demo",
          hasChildren: true,
          itemCount: 10,
          sharePercent: 100,
          containsLockedDescendant: false,
          isDevArtifact: false,
          isSyntheticSummary: false,
        },
      ],
      totalChildrenCount: 1,
    });

    const ipc = createMockIpc({ getFolderChildren });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "folderMap",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: scanWithRoot,
            selectedIds: [],
            focusedItemId: null,
          },
        }}
      />,
    );

    const ledger = screen.getByRole("region", { name: "Daftar isi folder" });
    await waitFor(() => {
      expect(within(ledger).getByText("Demo")).toBeInTheDocument();
    });

    fireEvent.click(screen.getByRole("checkbox", { name: "Pilih Demo" }));
    fireEvent.click(
      screen.getByRole("button", { name: "Pindah ke Recycle Bin" }),
    );

    const submitBtn = screen.getByRole("button", {
      name: "Pindahkan ke Recycle Bin",
    });
    expect(submitBtn).toBeDisabled();

    fireEvent.click(
      screen.getByRole("checkbox", {
        name: /Saya mengerti dan menyetujui penghapusan seluruh salinan/i,
      }),
    );
    expect(submitBtn).not.toBeDisabled();
  });

  it("resets isLoadingMore when navigating to another folder while append is pending", async () => {
    const scanWithRoot: ScanResultPayload = {
      ...RICH_SCAN_RESULT,
      folderMapRoot: {
        rootNodeId: "root",
        rootLabel: "Root",
        rootPath: "C:\\",
        totalBytes: 2_000_000_000,
        totalItems: 2,
        isVirtualQuickRoot: false,
      },
    };

    let resolveStaleAppend!: (val: unknown) => void;

    const getFolderChildren = vi.fn().mockImplementation((req) => {
      if (req.nodeId === "root" && (req.offset ?? 0) === 0) {
        return Promise.resolve({
          currentNode: {
            nodeId: "root",
            name: "Root",
            path: "C:\\",
            sizeBytes: 2_000_000_000,
            itemCount: 2,
            isVirtualRoot: false,
          },
          breadcrumbs: [{ nodeId: "root", label: "Root", path: "C:\\" }],
          children: [
            {
              item: {
                id: "fm-sub",
                path: "C:\\SubFolder",
                displayName: "SubFolder",
                parentDir: "C:\\",
                isDirectory: true,
                sizeBytes: 1_500_000_000,
                modifiedUnixSec: 1_700_000_000,
                category: "folderMap",
                safetyLevel: "checkFirst",
                defaultChecked: false,
                explanation: {
                  headline: "SubFolder",
                  detail: "SubFolder berisi banyak file.",
                  ruleCode: "SR-FM-FOLDER",
                  isCloudSynced: false,
                  requiresAdminToClean: false,
                  canOpenUninstaller: false,
                },
              },
              nodeId: "node-sub",
              hasChildren: true,
              itemCount: 5,
              sharePercent: 100,
              containsLockedDescendant: false,
              isDevArtifact: false,
              isSyntheticSummary: false,
            },
          ],
          totalChildrenCount: 2,
        });
      }

      if (req.nodeId === "root" && (req.offset ?? 0) > 0) {
        return new Promise((resolve) => {
          resolveStaleAppend = resolve;
        });
      }

      return Promise.resolve({
        currentNode: {
          nodeId: "node-sub",
          name: "SubFolder",
          path: "C:\\SubFolder",
          sizeBytes: 1_500_000_000,
          itemCount: 5,
          isVirtualRoot: false,
        },
        breadcrumbs: [
          { nodeId: "root", label: "Root", path: "C:\\" },
          { nodeId: "node-sub", label: "SubFolder", path: "C:\\SubFolder" },
        ],
        children: [
          {
            item: {
              id: "fm-sub-file-1",
              path: "C:\\SubFolder\\first.bin",
              displayName: "first.bin",
              parentDir: "C:\\SubFolder",
              isDirectory: false,
              sizeBytes: 500_000_000,
              modifiedUnixSec: 1_700_000_000,
              category: "folderMap",
              safetyLevel: "checkFirst",
              defaultChecked: false,
              explanation: {
                headline: "File pertama",
                detail: "Detail file pertama.",
                ruleCode: "SR-FM-FILE",
                isCloudSynced: false,
                requiresAdminToClean: false,
                canOpenUninstaller: false,
              },
            },
            nodeId: "node-sub-file-1",
            hasChildren: false,
            itemCount: 1,
            sharePercent: 50,
            containsLockedDescendant: false,
            isDevArtifact: false,
            isSyntheticSummary: false,
          },
        ],
        totalChildrenCount: 5,
      });
    });

    const ipc = createMockIpc({ getFolderChildren });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "folderMap",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: scanWithRoot,
          },
        }}
      />,
    );

    const ledger = screen.getByRole("region", { name: "Daftar isi folder" });
    await waitFor(() => {
      expect(within(ledger).getByText("SubFolder")).toBeInTheDocument();
    });

    // Trigger "Muat lebih banyak" on root (remains pending)
    fireEvent.click(screen.getByRole("button", { name: "Muat lebih banyak" }));
    expect(screen.getByRole("button", { name: "Memuat..." })).toBeDisabled();

    // Navigate into SubFolder while root append is still in-flight
    fireEvent.click(
      screen.getByRole("button", { name: /Masuk ke folder SubFolder/i }),
    );

    await waitFor(() => {
      expect(within(ledger).getByText("first.bin")).toBeInTheDocument();
    });

    // New folder's "Muat lebih banyak" button MUST be enabled, not stuck loading
    const loadMoreBtn = screen.getByRole("button", {
      name: "Muat lebih banyak",
    });
    expect(loadMoreBtn).not.toBeDisabled();

    // Late resolution of superseded root append must not corrupt SubFolder
    resolveStaleAppend({
      currentNode: {
        nodeId: "root",
        name: "Root",
        path: "C:\\",
        sizeBytes: 2_000_000_000,
        itemCount: 2,
        isVirtualRoot: false,
      },
      breadcrumbs: [{ nodeId: "root", label: "Root", path: "C:\\" }],
      children: [
        {
          item: {
            id: "fm-stale-root-page",
            path: "C:\\stale-page.bin",
            displayName: "stale-page.bin",
            parentDir: "C:\\",
            isDirectory: false,
            sizeBytes: 100_000_000,
            modifiedUnixSec: 1_700_000_000,
            category: "folderMap",
            safetyLevel: "checkFirst",
            defaultChecked: false,
            explanation: {
              headline: "Stale page item",
              detail: "Should be ignored.",
              ruleCode: "SR-FM-FILE",
              isCloudSynced: false,
              requiresAdminToClean: false,
              canOpenUninstaller: false,
            },
          },
          nodeId: "node-stale-page",
          hasChildren: false,
          itemCount: 1,
          sharePercent: 5,
          containsLockedDescendant: false,
          isDevArtifact: false,
          isSyntheticSummary: false,
        },
      ],
      totalChildrenCount: 2,
    });

    await waitFor(() => {
      expect(within(ledger).getByText("first.bin")).toBeInTheDocument();
    });
    expect(
      within(ledger).queryByText("stale-page.bin"),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Muat lebih banyak" }),
    ).not.toBeDisabled();
  });

  it("focuses the 13th entry by descending size when clicking Lainnya while sorted nameAsc", async () => {
    const scanWithRoot: ScanResultPayload = {
      ...RICH_SCAN_RESULT,
      folderMapRoot: {
        rootNodeId: "root",
        rootLabel: "Root",
        rootPath: "C:\\",
        totalBytes: 20_000_000_000,
        totalItems: 14,
        isVirtualQuickRoot: false,
      },
    };

    // Build 14 items where alphabetical order differs from descending size order.
    // The 13th item by descending size is "item-rank-13" (size 200 MB),
    // whereas the 13th item alphabetically would be "zeta-largest-01".
    const specs = [
      { name: "zeta-largest-01", size: 2_000_000_000 },
      { name: "yankee-02", size: 1_900_000_000 },
      { name: "xray-03", size: 1_800_000_000 },
      { name: "whiskey-04", size: 1_700_000_000 },
      { name: "victor-05", size: 1_600_000_000 },
      { name: "uniform-06", size: 1_500_000_000 },
      { name: "tango-07", size: 1_400_000_000 },
      { name: "sierra-08", size: 1_300_000_000 },
      { name: "romeo-09", size: 1_200_000_000 },
      { name: "quebec-10", size: 1_100_000_000 },
      { name: "papa-11", size: 1_000_000_000 },
      { name: "oscar-12", size: 900_000_000 },
      { name: "alpha-rank-13", size: 200_000_000 },
      { name: "bravo-rank-14", size: 100_000_000 },
    ];

    const children = specs.map((spec) => ({
      item: {
        id: `fm-${spec.name}`,
        path: `C:\\${spec.name}.bin`,
        displayName: `${spec.name}.bin`,
        parentDir: "C:\\",
        isDirectory: false,
        sizeBytes: spec.size,
        modifiedUnixSec: 1_700_000_000,
        category: "folderMap" as const,
        safetyLevel: "checkFirst" as const,
        defaultChecked: false,
        explanation: {
          headline: `Headline ${spec.name}`,
          detail: `Detail ${spec.name}`,
          ruleCode: "SR-FM-FILE",
          isCloudSynced: false,
          requiresAdminToClean: false,
          canOpenUninstaller: false,
        },
      },
      nodeId: `node-${spec.name}`,
      hasChildren: false,
      itemCount: 1,
      sharePercent: 1,
      containsLockedDescendant: false,
      isDevArtifact: false,
      isSyntheticSummary: false,
    }));

    const ipc = createMockIpc({
      getFolderChildren: vi.fn().mockResolvedValue({
        currentNode: {
          nodeId: "root",
          name: "Root",
          path: "C:\\",
          sizeBytes: 20_000_000_000,
          itemCount: 14,
          isVirtualRoot: false,
        },
        breadcrumbs: [{ nodeId: "root", label: "Root", path: "C:\\" }],
        children,
        totalChildrenCount: 14,
      }),
    });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "folderMap",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: scanWithRoot,
          },
        }}
      />,
    );

    const ledger = screen.getByRole("region", { name: "Daftar isi folder" });
    await waitFor(() => {
      expect(within(ledger).getByText("alpha-rank-13.bin")).toBeInTheDocument();
    });

    // Switch sort to Nama (A-Z)
    const sortSelect = screen.getByLabelText("Urutkan");
    fireEvent.change(sortSelect, { target: { value: "nameAsc" } });
    expect(sortSelect).toHaveValue("nameAsc");

    // Click "Lainnya" tile in TreemapPanel
    fireEvent.click(screen.getByRole("button", { name: /Lainnya, 2 item,/i }));

    await waitFor(() => {
      expect(sortSelect).toHaveValue("sizeDesc");
      expect(screen.getByText("Headline alpha-rank-13")).toBeInTheDocument();
    });

    const targetRowBtn = within(ledger).getByRole("button", {
      name: /alpha-rank-13\.bin/i,
    });
    expect(targetRowBtn).toHaveAttribute("aria-pressed", "true");
    expect(document.activeElement).toBe(targetRowBtn);
  });

  it("paginates loaded folder map rows at 15 items with expand and collapse controls", async () => {
    const scanWithRoot: ScanResultPayload = {
      ...RICH_SCAN_RESULT,
      folderMapRoot: {
        rootNodeId: "root",
        rootLabel: "C:\\Users\\Demo",
        rootPath: "C:\\Users\\Demo",
        totalBytes: 35_000_000,
        totalItems: 35,
        isVirtualQuickRoot: true,
      },
    };

    const manyEntries = Array.from({ length: 35 }, (_, idx) => {
      const rank = String(idx + 1).padStart(2, "0");
      return {
        item: {
          id: `fm-page-${rank}`,
          path: `C:\\Users\\Demo\\file-${rank}.bin`,
          displayName: `file-${rank}.bin`,
          parentDir: "C:\\Users\\Demo",
          isDirectory: false,
          sizeBytes: (35 - idx) * 1_000_000,
          modifiedUnixSec: 1_700_000_000,
          category: "folderMap" as const,
          safetyLevel: "checkFirst" as const,
          explanation: {
            headline: `Headline file-${rank}`,
            detail: "Detail file",
            ruleCode: "SR-FM-FILE",
            isCloudSynced: false,
            requiresAdminToClean: false,
            canOpenUninstaller: false,
          },
          defaultChecked: false,
        },
        nodeId: `node-page-${rank}`,
        hasChildren: false,
        itemCount: 1,
        sharePercent: 2.8,
        containsLockedDescendant: false,
        isDevArtifact: false,
        isSyntheticSummary: false,
      };
    });

    const ipc = createMockIpc({
      getFolderChildren: vi.fn().mockResolvedValue({
        currentNode: {
          nodeId: "root",
          name: "C:\\Users\\Demo",
          path: "C:\\Users\\Demo",
          sizeBytes: 35_000_000,
          itemCount: 35,
          isVirtualRoot: true,
        },
        breadcrumbs: [
          { nodeId: "root", label: "C:\\Users\\Demo", path: "C:\\Users\\Demo" },
        ],
        children: manyEntries,
        totalChildrenCount: 35,
      }),
    });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "folderMap",
            isLoadingInitial: false,
            scanStatus: "results",
            activeScanId: "scan-f6",
            scanResult: scanWithRoot,
          },
        }}
      />,
    );

    const ledger = screen.getByRole("region", { name: "Daftar isi folder" });
    await waitFor(() => {
      expect(within(ledger).getByText("file-01.bin")).toBeInTheDocument();
    });

    expect(within(ledger).getByText("file-15.bin")).toBeInTheDocument();
    expect(within(ledger).queryByText("file-16.bin")).not.toBeInTheDocument();
    expect(
      within(ledger).getByText("Menampilkan 15 dari 35 entri"),
    ).toBeInTheDocument();

    fireEvent.click(
      within(ledger).getByRole("button", { name: "Tampilkan 15 lagi" }),
    );
    expect(within(ledger).getByText("file-30.bin")).toBeInTheDocument();
    expect(within(ledger).queryByText("file-31.bin")).not.toBeInTheDocument();
    expect(
      within(ledger).getByText("Menampilkan 30 dari 35 entri"),
    ).toBeInTheDocument();

    fireEvent.click(
      within(ledger).getByRole("button", { name: "Ringkas ke 15" }),
    );
    expect(within(ledger).queryByText("file-16.bin")).not.toBeInTheDocument();
  });

  it("manages excluded paths in SettingsView and removes saved items", async () => {
    let savedSettings = {
      ...DEFAULT_USER_SETTINGS,
      excludedPaths: ["D:\\Skripsi", "C:\\Users\\Demo\\DataRiset"],
    };
    const updateSettings = vi.fn().mockImplementation(async (s) => {
      savedSettings = s;
      return s;
    });
    const ipc = createMockIpc({
      getSettings: vi.fn().mockImplementation(async () => savedSettings),
      updateSettings,
    });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "settings",
            isLoadingInitial: false,
            settings: savedSettings,
          },
        }}
      />,
    );

    const section = screen.getByRole("region", { name: "Daftar Pengecualian" });
    await waitFor(() => {
      expect(within(section).getByText("D:\\Skripsi")).toBeInTheDocument();
    });
    expect(
      within(section).getByText("C:\\Users\\Demo\\DataRiset"),
    ).toBeInTheDocument();

    // Flush mount INIT_LOADED before mutating settings
    await waitFor(() => {
      expect(ipc.getSettings).toHaveBeenCalledTimes(1);
    });

    fireEvent.click(
      within(section).getByRole("button", {
        name: "Hapus pengecualian D:\\Skripsi",
      }),
    );

    await waitFor(() => {
      expect(updateSettings).toHaveBeenCalledWith(
        expect.objectContaining({
          excludedPaths: ["C:\\Users\\Demo\\DataRiset"],
        }),
      );
      expect(within(section).queryByText("D:\\Skripsi")).not.toBeInTheDocument();
    });
  });

  it("renders history category chips, tolerates legacy entries, and confirms before clearing", async () => {
    const initialHistory = [
      {
        id: "hist-new",
        timestampUnixSec: 1_700_000_500,
        mode: "recycleBin" as const,
        succeededCount: 5,
        reclaimedBytes: 1_500_000_000,
        skippedCount: 0,
        categoryBreakdown: {
          junkBytes: 1_000_000_000,
          junkCount: 3,
          duplicateBytes: 500_000_000,
          duplicateCount: 2,
          largeAndAppsBytes: 0,
          largeAndAppsCount: 0,
          folderMapBytes: 0,
          folderMapCount: 0,
        },
      },
      {
        id: "hist-legacy",
        timestampUnixSec: 1_700_000_100,
        mode: "permanent" as const,
        succeededCount: 2,
        reclaimedBytes: 250_000_000,
        skippedCount: 0,
      },
    ];
    const clearCleanupHistory = vi.fn().mockResolvedValue(undefined);
    const ipc = createMockIpc({
      getCleanupHistory: vi.fn().mockResolvedValue(initialHistory),
      clearCleanupHistory,
    });

    render(
      <App
        storeProps={{
          ipc,
          initialState: {
            activeTab: "history",
            isLoadingInitial: false,
            history: initialHistory,
          },
        }}
      />,
    );

    await waitFor(() => {
      expect(ipc.getCleanupHistory).toHaveBeenCalledTimes(1);
    });
    expect(screen.getByText(/Sampah:/)).toBeInTheDocument();
    expect(screen.getByText(/Duplikat:/)).toBeInTheDocument();
    expect(screen.queryByText(/File Besar:/)).not.toBeInTheDocument();
    expect(screen.getByText(/2 \/ 100 sesi tersimpan/i)).toBeInTheDocument();

    fireEvent.click(
      screen.getByRole("button", { name: "Hapus Semua Riwayat" }),
    );
    expect(clearCleanupHistory).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole("button", { name: "Konfirmasi Hapus" }));
    await waitFor(() => {
      expect(clearCleanupHistory).toHaveBeenCalledTimes(1);
      expect(
        screen.getByText("Belum ada riwayat pembersihan"),
      ).toBeInTheDocument();
    });
  });
});
