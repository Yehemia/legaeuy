import { describe, expect, it } from "vitest";
import { render, screen } from "@testing-library/react";

import App from "../App";
import { IPC_EVENTS } from "./client";
import { DEFAULT_USER_SETTINGS } from "./types";

describe("Fase 0 IPC contract and app shell baseline", () => {
  it("matches default settings thresholds from TDD", () => {
    expect(DEFAULT_USER_SETTINGS.theme).toBe("darkLiquidGlass");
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

  it("renders initial LegaEuy root component", () => {
    render(<App />);
    expect(
      screen.getByRole("navigation", { name: "Navigasi utama LegaEuy" }),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Ringkasan Penyimpanan" }),
    ).toBeInTheDocument();
  });
});
