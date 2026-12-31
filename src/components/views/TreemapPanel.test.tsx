import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { FolderMapEntry, SafetyLevel } from "../../ipc/types";
import { TreemapPanel } from "./TreemapPanel";

function makeEntry(
  id: string,
  sizeBytes: number,
  options?: {
    safetyLevel?: SafetyLevel;
    ruleCode?: string;
    hasChildren?: boolean;
  },
): FolderMapEntry {
  const safetyLevel = options?.safetyLevel ?? "checkFirst";
  const ruleCode = options?.ruleCode ?? "SR-MAP-FOLDER";
  const hasChildren = options?.hasChildren ?? true;

  return {
    item: {
      id,
      path: `C:\\Test\\${id}`,
      displayName: id,
      parentDir: "C:\\Test",
      isDirectory: hasChildren,
      sizeBytes,
      modifiedUnixSec: 1_700_000_000,
      category: "folderMap",
      safetyLevel,
      explanation: {
        headline: "Penjelasan folder",
        detail: "Detail folder",
        ruleCode,
        isCloudSynced: false,
        requiresAdminToClean: false,
        canOpenUninstaller: false,
      },
      defaultChecked: false,
    },
    nodeId: `node-${id}`,
    hasChildren,
    itemCount: 1,
    sharePercent: 0,
    containsLockedDescendant: false,
    isDevArtifact: false,
    isSyntheticSummary: false,
  };
}

describe("TreemapPanel", () => {
  it("toggles collapse state with accessible aria-expanded button", () => {
    const onToggleCollapse = vi.fn();
    const entries = [makeEntry("Games", 500_000_000)];

    const { rerender } = render(
      <TreemapPanel
        entries={entries}
        focusedItemId={null}
        isCollapsed={false}
        onToggleCollapse={onToggleCollapse}
        onFocusEntry={vi.fn()}
        onDrillDown={vi.fn()}
        onFocusOthers={vi.fn()}
      />,
    );

    expect(screen.getByText("Visual Folder Map")).toBeInTheDocument();
    const toggleBtn = screen.getByRole("button", { name: "Hide Map" });
    expect(toggleBtn).toHaveAttribute("aria-expanded", "true");
    expect(screen.getByRole("group")).toBeInTheDocument();

    fireEvent.click(toggleBtn);
    expect(onToggleCollapse).toHaveBeenCalledTimes(1);

    rerender(
      <TreemapPanel
        entries={entries}
        focusedItemId={null}
        isCollapsed={true}
        onToggleCollapse={onToggleCollapse}
        onFocusEntry={vi.fn()}
        onDrillDown={vi.fn()}
        onFocusOthers={vi.fn()}
      />,
    );

    const expandBtn = screen.getByRole("button", { name: "Show Map" });
    expect(expandBtn).toHaveAttribute("aria-expanded", "false");
    expect(screen.queryByRole("group")).not.toBeInTheDocument();
  });

  it("focuses entry on click and drills down on double-click or Enter when hasChildren", () => {
    const folderEntry = makeEntry("Videos", 800_000_000, {
      safetyLevel: "safeToDelete",
      hasChildren: true,
    });
    const leafEntry = makeEntry("Archive.zip", 200_000_000, {
      safetyLevel: "locked",
      ruleCode: "SR-SYS-LOCKED",
      hasChildren: false,
    });

    const onFocusEntry = vi.fn();
    const onDrillDown = vi.fn();

    render(
      <TreemapPanel
        entries={[folderEntry, leafEntry]}
        focusedItemId="Videos"
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
        onFocusEntry={onFocusEntry}
        onDrillDown={onDrillDown}
        onFocusOthers={vi.fn()}
      />,
    );

    const folderBtn = screen.getByRole("button", { name: /Videos,/i });
    const leafBtn = screen.getByRole("button", { name: /Archive\.zip,/i });

    expect(folderBtn).toHaveClass("treemap-tile--focused");
    expect(folderBtn).toHaveAttribute("aria-pressed", "true");
    expect(leafBtn).toHaveClass("treemap-tile--locked");
    expect(leafBtn).toHaveAttribute("aria-label", expect.stringContaining("System Locked"));

    fireEvent.click(folderBtn);
    expect(onFocusEntry).toHaveBeenCalledWith(folderEntry);

    fireEvent.doubleClick(folderBtn);
    expect(onDrillDown).toHaveBeenCalledWith(folderEntry);

    fireEvent.keyDown(folderBtn, { key: "Enter" });
    expect(onDrillDown).toHaveBeenCalledTimes(2);

    // Leaf tile should not trigger drill-down
    fireEvent.doubleClick(leafBtn);
    fireEvent.keyDown(leafBtn, { key: "Enter" });
    expect(onDrillDown).toHaveBeenCalledTimes(2);
  });

  it("hides secondary text and tiny labels on small tiles while keeping aria-label and handles Others click", () => {
    const entries = [
      makeEntry("GiantFolder", 10_000_000_000),
      ...Array.from({ length: 14 }, (_, idx) =>
        makeEntry(`Tiny-${idx + 1}`, 1_024),
      ),
    ];
    const onFocusOthers = vi.fn();

    render(
      <TreemapPanel
        entries={entries}
        focusedItemId={null}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
        onFocusEntry={vi.fn()}
        onDrillDown={vi.fn()}
        onFocusOthers={onFocusOthers}
      />,
    );

    // GiantFolder is ~100% width and height so its label & safety badge are visible
    const giantBtn = screen.getByRole("button", { name: /GiantFolder,/i });
    expect(giantBtn.textContent).toContain("GiantFolder");
    expect(giantBtn.textContent).toContain("Check First");

    // Tiny tiles and Others bucket are < 8% wide so visible inner text is hidden, but aria-label/title remain
    const othersBtn = screen.getByRole("button", { name: /Others, 3 item,/i });
    expect(othersBtn).toHaveAttribute("title", expect.stringContaining("Others, 3 item"));
    expect(othersBtn.textContent).toBe("");

    fireEvent.click(othersBtn);
    expect(onFocusOthers).toHaveBeenCalledTimes(1);
  });

  it("renders empty state when no positive-byte entries exist", () => {
    render(
      <TreemapPanel
        entries={[makeEntry("Empty", 0)]}
        focusedItemId={null}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
        onFocusEntry={vi.fn()}
        onDrillDown={vi.fn()}
        onFocusOthers={vi.fn()}
      />,
    );

    expect(
      screen.getByText(/This folder is empty/i),
    ).toBeInTheDocument();
  });

  it("distinguishes contains-locked folders from hard-locked system folders and omits aria-pressed on Lainnya", () => {
    const appData = makeEntry("AppData\\Local", 120_000_000_000, {
      safetyLevel: "locked",
      ruleCode: "SR-TREE-CONTAINS-LOCKED",
      hasChildren: true,
    });
    appData.containsLockedDescendant = true;

    const programFiles = makeEntry("Program Files", 25_000_000_000, {
      safetyLevel: "locked",
      ruleCode: "SR-APP-PF",
      hasChildren: true,
    });

    const entries = [
      appData,
      programFiles,
      ...Array.from({ length: 12 }, (_, idx) =>
        makeEntry(`Item-${idx + 1}`, 1_000_000_000),
      ),
    ];

    render(
      <TreemapPanel
        entries={entries}
        focusedItemId={null}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
        onFocusEntry={vi.fn()}
        onDrillDown={vi.fn()}
        onFocusOthers={vi.fn()}
      />,
    );

    const appDataBtn = screen.getByRole("button", { name: /AppData\\Local,/i });
    expect(appDataBtn).toHaveClass("treemap-tile--contains-locked");
    expect(appDataBtn).not.toHaveClass("treemap-tile--locked");
    expect(appDataBtn).toHaveAttribute(
      "aria-label",
      expect.stringContaining("Contains Locked"),
    );

    const pfBtn = screen.getByRole("button", { name: /Program Files,/i });
    expect(pfBtn).toHaveClass("treemap-tile--locked");
    expect(pfBtn).toHaveAttribute(
      "aria-label",
      expect.stringContaining("Active App"),
    );

    const othersBtn = screen.getByRole("button", { name: /Others, 2 item,/i });
    expect(othersBtn).not.toHaveAttribute("aria-pressed");
    expect(othersBtn).toHaveAttribute("aria-label", expect.stringContaining("%"));
  });

  it("shows focused selection strip with Open Folder and Inspect Details quick actions", () => {
    const folderEntry = makeEntry("AppData\\Local", 117_000_000_000, {
      safetyLevel: "locked",
      ruleCode: "SR-TREE-CONTAINS-LOCKED",
      hasChildren: true,
    });
    folderEntry.containsLockedDescendant = true;
    const leafEntry = makeEntry("Installer.iso", 8_000_000_000, {
      safetyLevel: "checkFirst",
      hasChildren: false,
    });

    const onDrillDown = vi.fn();
    const onInspectEntry = vi.fn();

    const { rerender } = render(
      <TreemapPanel
        entries={[folderEntry, leafEntry]}
        focusedItemId={null}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
        onFocusEntry={vi.fn()}
        onDrillDown={onDrillDown}
        onFocusOthers={vi.fn()}
        onInspectEntry={onInspectEntry}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Open Folder" }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("button", { name: "Inspect Details" }),
    ).not.toBeInTheDocument();

    rerender(
      <TreemapPanel
        entries={[folderEntry, leafEntry]}
        focusedItemId={folderEntry.item.id}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
        onFocusEntry={vi.fn()}
        onDrillDown={onDrillDown}
        onFocusOthers={vi.fn()}
        onInspectEntry={onInspectEntry}
      />,
    );

    const openBtn = screen.getByRole("button", { name: "Open Folder" });
    const inspectBtn = screen.getByRole("button", { name: "Inspect Details" });

    fireEvent.click(openBtn);
    expect(onDrillDown).toHaveBeenCalledWith(folderEntry);

    fireEvent.click(inspectBtn);
    expect(onInspectEntry).toHaveBeenCalledWith(folderEntry);

    // Leaf file should hide Open Folder while keeping Inspect Details
    rerender(
      <TreemapPanel
        entries={[folderEntry, leafEntry]}
        focusedItemId={leafEntry.item.id}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
        onFocusEntry={vi.fn()}
        onDrillDown={onDrillDown}
        onFocusOthers={vi.fn()}
        onInspectEntry={onInspectEntry}
      />,
    );

    expect(
      screen.queryByRole("button", { name: "Open Folder" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Inspect Details" }),
    ).toBeInTheDocument();
  });

  it("renders single-line micro layout on thin horizontal strips without leaving empty pills", () => {
    const entries = [
      makeEntry("CapCut", 29_000_000_000),
      makeEntry("npm-cache", 13_100_000_000),
      makeEntry("Android", 12_900_000_000),
      makeEntry("Google", 8_960_000_000),
      makeEntry("Programs", 8_570_000_000),
      makeEntry("Docker", 7_170_000_000),
      makeEntry("NetBeans", 7_100_000_000),
      makeEntry("Roblox", 6_100_000_000),
      makeEntry("Steam", 3_400_000_000),
      makeEntry("Discord", 3_100_000_000),
      makeEntry("Spotify", 2_800_000_000),
      makeEntry("Slack", 2_600_000_000),
      makeEntry("SmallA", 1_500_000_000),
      makeEntry("SmallB", 1_500_000_000),
    ];

    render(
      <TreemapPanel
        entries={entries}
        focusedItemId={null}
        isCollapsed={false}
        onToggleCollapse={vi.fn()}
        onFocusEntry={vi.fn()}
        onDrillDown={vi.fn()}
        onFocusOthers={vi.fn()}
      />,
    );

    const steamBtn = screen.getByRole("button", { name: /Steam,/i });
    expect(steamBtn).toHaveClass("treemap-tile--micro");
    expect(steamBtn.textContent).toContain("Steam");
  });
});
