import { describe, expect, it } from "vitest";

import type { ScanItem, SkipReasonCode, SkippedCleanupItem } from "../ipc/types";
import { en } from "./en";
import {
  ALL_KNOWN_RULE_CODES,
  localizeExplanation,
  localizeFolderNodeLabel,
  localizeSkippedReason,
} from "./explanations";
import { id } from "./id";

function makeSampleItem(ruleCode: string): ScanItem {
  return {
    id: `test-${ruleCode}`,
    path: `C:\\Test\\${ruleCode}`,
    displayName: "sample-item",
    parentDir: "C:\\Test",
    isDirectory: true,
    sizeBytes: 4096,
    modifiedUnixSec: 1_700_000_000,
    category: "junk",
    safetyLevel: "checkFirst",
    explanation: {
      headline: "fallback headline",
      detail: "fallback detail",
      owningAppName: "Demo App",
      ruleCode,
      isCloudSynced: false,
      requiresAdminToClean: false,
      canOpenUninstaller: false,
    },
    defaultChecked: false,
    associatedProcess: ruleCode.startsWith("SR-JNK-") ? "demo.exe" : undefined,
  };
}

describe("i18n dictionaries and rule explanations", () => {
  it("provides non-empty EN and ID explanations for every known SR-* rule without em dashes", () => {
    for (const ruleCode of ALL_KNOWN_RULE_CODES) {
      const item = makeSampleItem(ruleCode);
      const enText = localizeExplanation(item, "en");
      const idText = localizeExplanation(item, "id");

      expect(enText.headline.length, `en headline for ${ruleCode}`).toBeGreaterThan(0);
      expect(enText.detail.length, `en detail for ${ruleCode}`).toBeGreaterThan(0);
      expect(idText.headline.length, `id headline for ${ruleCode}`).toBeGreaterThan(0);
      expect(idText.detail.length, `id detail for ${ruleCode}`).toBeGreaterThan(0);

      expect(enText.headline).not.toContain("\u2014");
      expect(enText.detail).not.toContain("\u2014");
      expect(idText.headline).not.toContain("\u2014");
      expect(idText.detail).not.toContain("\u2014");

      expect(enText.headline).not.toBe("fallback headline");
      expect(idText.headline).not.toBe("fallback headline");
    }
  });

  it("localizes all 6 SkipReasonCode values in both EN and ID", () => {
    const reasons: SkipReasonCode[] = [
      "browserRunning",
      "fileInUse",
      "uacCancelled",
      "permissionDenied",
      "notFound",
      "excludedByUser",
    ];
    for (const reasonCode of reasons) {
      const skipped: SkippedCleanupItem = {
        path: "C:\\Test\\item",
        displayName: "item",
        sizeBytes: 1024,
        reasonCode,
        userMessage: "fallback",
      };
      const enMsg = localizeSkippedReason(skipped, "en");
      const idMsg = localizeSkippedReason(skipped, "id");
      expect(enMsg).not.toBe("fallback");
      expect(idMsg).not.toBe("fallback");
      expect(enMsg).not.toContain("\u2014");
      expect(idMsg).not.toContain("\u2014");
    }
  });

  it("localizes virtual root and synthetic OS node labels", () => {
    expect(
      localizeFolderNodeLabel("Area Scan Cepat", { isVirtualQuickRoot: true }, "en"),
    ).toBe("Quick Scan Areas");
    expect(
      localizeFolderNodeLabel("Area Scan Cepat", { isVirtualQuickRoot: true }, "id"),
    ).toBe("Area Scan Cepat");
    expect(
      localizeFolderNodeLabel(
        "Area Sistem Windows & Terproteksi",
        { isSyntheticSummary: true },
        "en",
      ),
    ).toBe("Windows System & Protected Area");
  });

  it("keeps EN and ID dictionary sections aligned with zero em dashes", () => {
    expect(Object.keys(id).sort()).toEqual(Object.keys(en).sort());
    const combined = JSON.stringify({ en, id });
    expect(combined).not.toContain("\u2014");
  });
});
