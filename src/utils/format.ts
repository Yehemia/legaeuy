import type {
  DeleteMode,
  LanguageMode,
  SafetyLevel,
  ScanItem,
} from "../ipc/types";
import { localizeExplanation } from "../i18n/explanations";

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatBytes(
  bytes: number,
  lang: LanguageMode = "en",
): string {
  if (!Number.isFinite(bytes) || bytes <= 0) {
    return "0 B";
  }

  let value = bytes;
  let unitIndex = 0;
  while (value >= 1024 && unitIndex < UNITS.length - 1) {
    value /= 1024;
    unitIndex += 1;
  }

  if (unitIndex === 0) {
    return `${Math.round(value)} B`;
  }

  const digits = value >= 100 ? 0 : value >= 10 ? 1 : 2;
  const locale = lang === "id" ? "id-ID" : "en-US";
  return `${value.toLocaleString(locale, {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  })} ${UNITS[unitIndex]}`;
}

export function formatUnixTimestamp(
  unixSec: number,
  lang: LanguageMode = "en",
): string {
  if (!Number.isFinite(unixSec) || unixSec <= 0) {
    return "-";
  }
  const date = new Date(unixSec * 1000);
  const locale = lang === "id" ? "id-ID" : "en-US";
  return date.toLocaleString(locale, {
    day: "2-digit",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatPercent(part: number, total: number): string {
  if (!Number.isFinite(part) || !Number.isFinite(total) || total <= 0) {
    return "0%";
  }
  const pct = Math.min(100, Math.max(0, (part / total) * 100));
  return `${Math.round(pct)}%`;
}

export function formatSafetyLabel(
  level: SafetyLevel,
  ruleCode?: string,
  lang: LanguageMode = "en",
): string {
  const isEn = lang !== "id";
  if (level === "safeToDelete") {
    return isEn ? "Safe to Delete" : "Aman Dihapus";
  }
  if (level === "checkFirst") {
    return isEn ? "Check First" : "Cek Dulu";
  }
  if (ruleCode === "SR-TREE-CONTAINS-LOCKED") {
    return isEn ? "Contains Locked" : "Berisi Terkunci";
  }
  if (ruleCode?.startsWith("SR-SYS-")) {
    return isEn ? "System Locked" : "Sistem Dikunci";
  }
  return isEn ? "Active App" : "Aplikasi Aktif";
}

export function formatDeleteModeLabel(
  mode: DeleteMode,
  lang: LanguageMode = "en",
): string {
  if (mode === "recycleBin") {
    return "Recycle Bin";
  }
  return lang === "id" ? "Hapus Permanen" : "Permanent Delete";
}

export function matchesSearchQuery(
  item: ScanItem,
  rawQuery: string,
  lang: LanguageMode = "en",
): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return true;
  }

  const localized = localizeExplanation(item, lang);
  return (
    item.displayName.toLowerCase().includes(query) ||
    item.path.toLowerCase().includes(query) ||
    (item.explanation.owningAppName?.toLowerCase().includes(query) ?? false) ||
    item.explanation.headline.toLowerCase().includes(query) ||
    localized.headline.toLowerCase().includes(query)
  );
}
