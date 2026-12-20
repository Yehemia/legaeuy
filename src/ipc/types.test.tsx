import { describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";

import App from "../App";
import { IPC_EVENTS, legaeuyIpc } from "./client";
import {
  DEFAULT_USER_SETTINGS,
  type FolderChildrenPayload,
  type GetFolderChildrenRequest,
} from "./types";

const invokeMock = vi.fn();

vi.mock("@tauri-apps/api/core", () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));

describe("Fase 0 IPC contract and app shell baseline", () => {
  it("matches default settings thresholds from TDD", () => {
    expect(DEFAULT_USER_SETTINGS.theme).toBe("darkLiquidGlass");
    expect(DEFAULT_USER_SETTINGS.language).toBe("en");
    expect(DEFAULT_USER_SETTINGS.minLargeFileBytes).toBe(104_857_600);
    expect(DEFAULT_USER_SETTINGS.minDuplicateBytes).toBe(65_536);
  });

  it("declares expected Tauri event channel names", () => {
    expect(IPC_EVENTS.SCAN_PROGRESS).toBe("scan://progress");
    expect(IPC_EVENTS.SCAN_COMPLETED).toBe("scan://completed");
    expect(IPC_EVENTS.SCAN_CANCELLED).toBe("scan://cancelled");
    expect(IPC_EVENTS.SCAN_ERROR).toBe("scan://error");
    expect(IPC_EVENTS.CLEANUP_PROGRESS).toBe("cleanup://progress");
  });

  it("invokes get_folder_children with the expected request payload", async () => {
    const request: GetFolderChildrenRequest = {
      scanId: "scan-fm-1",
      nodeId: "node-root",
      offset: 0,
      limit: 50,
    };
    const mockPayload: FolderChildrenPayload = {
      currentNode: {
        nodeId: "node-root",
        name: "C:\\Users\\Demo",
        path: "C:\\Users\\Demo",
        sizeBytes: 1_500_000_000,
        itemCount: 12,
        isVirtualRoot: false,
      },
      breadcrumbs: [
        { nodeId: "node-root", label: "Demo", path: "C:\\Users\\Demo" },
      ],
      children: [],
      totalChildrenCount: 0,
    };
    invokeMock.mockResolvedValueOnce(mockPayload);

    const result = await legaeuyIpc.getFolderChildren(request);

    expect(invokeMock).toHaveBeenCalledWith("get_folder_children", { request });
    expect(result).toEqual(mockPayload);
  });

  it("renders initial LegaEuy root component", () => {
    render(<App />);
    expect(
      screen.getByRole("navigation", { name: "LegaEuy primary navigation" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Overview" }),
    ).toBeInTheDocument();
  });
});
