import type { DeleteMode, SafetyLevel, ScanItem } from "../ipc/types";

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

export function formatBytes(bytes: number): string {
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
  return `${value.toLocaleString("id-ID", {
    minimumFractionDigits: 0,
    maximumFractionDigits: digits,
  })} ${UNITS[unitIndex]}`;
}

export function formatUnixTimestamp(unixSec: number): string {
  if (!Number.isFinite(unixSec) || unixSec <= 0) {
    return "-";
  }
  const date = new Date(unixSec * 1000);
  return date.toLocaleString("id-ID", {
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
): string {
  if (level === "safeToDelete") {
    return "Aman Dihapus";
  }
  if (level === "checkFirst") {
    return "Cek Dulu";
  }
  if (ruleCode === "SR-TREE-CONTAINS-LOCKED") {
    return "Berisi Terkunci";
  }
  if (ruleCode?.startsWith("SR-SYS-")) {
    return "Sistem Dikunci";
  }
  return "Aplikasi Aktif";
}

export function formatDeleteModeLabel(mode: DeleteMode): string {
  return mode === "recycleBin" ? "Recycle Bin" : "Hapus Permanen";
}

export function matchesSearchQuery(item: ScanItem, rawQuery: string): boolean {
  const query = rawQuery.trim().toLowerCase();
  if (!query) {
    return true;
  }

  return (
    item.displayName.toLowerCase().includes(query) ||
    item.path.toLowerCase().includes(query) ||
    (item.explanation.owningAppName?.toLowerCase().includes(query) ?? false) ||
    item.explanation.headline.toLowerCase().includes(query)
  );
}
