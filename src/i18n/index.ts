import { useMemo } from "react";

import type {
  DeleteMode,
  LanguageMode,
  SafetyLevel,
  ScanItem,
  SkippedCleanupItem,
} from "../ipc/types";
import { useOptionalAppStore } from "../state/appStore";
import {
  formatBytes,
  formatDeleteModeLabel,
  formatSafetyLabel,
  formatUnixTimestamp,
} from "../utils/format";
import { en, type TranslationDict } from "./en";
import {
  localizeExplanation,
  localizeFolderNodeLabel,
  localizeSkippedReason,
} from "./explanations";
import { id } from "./id";

export type { LanguageMode, TranslationDict };
export {
  localizeExplanation,
  localizeFolderNodeLabel,
  localizeSkippedReason,
};

export function getDict(lang: LanguageMode | undefined): TranslationDict {
  return lang === "id" ? id : en;
}

export function useI18n() {
  const ctx = useOptionalAppStore();
  const lang: LanguageMode = ctx?.state.settings.language === "id" ? "id" : "en";

  return useMemo(() => {
    const t = getDict(lang);
    return {
      lang,
      t,
      formatBytes: (bytes: number) => formatBytes(bytes, lang),
      formatUnixTimestamp: (unixSec: number) =>
        formatUnixTimestamp(unixSec, lang),
      formatSafetyLabel: (level: SafetyLevel, ruleCode?: string) =>
        formatSafetyLabel(level, ruleCode, lang),
      formatDeleteModeLabel: (mode: DeleteMode) =>
        formatDeleteModeLabel(mode, lang),
      localizeExplanation: (item: ScanItem) => localizeExplanation(item, lang),
      localizeSkippedReason: (skipped: SkippedCleanupItem) =>
        localizeSkippedReason(skipped, lang),
      localizeFolderNodeLabel: (
        label: string,
        flags: { isVirtualQuickRoot?: boolean; isSyntheticSummary?: boolean },
      ) => localizeFolderNodeLabel(label, flags, lang),
    };
  }, [lang]);
}
