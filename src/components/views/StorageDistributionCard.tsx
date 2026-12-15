import type { ScanResultPayload } from "../../ipc/types";
import type { NavTab } from "../../state/appStore";
import { formatBytes, formatPercent } from "../../utils/format";

export interface StorageDistributionCardProps {
  result: ScanResultPayload;
  onSelectTab: (tab: NavTab) => void;
}

export function StorageDistributionCard({
  result,
  onSelectTab,
}: StorageDistributionCardProps) {
  const junkBytes = result.junkItems.reduce((sum, i) => sum + i.sizeBytes, 0);
  const duplicateBytes = result.duplicateGroups.reduce(
    (sum, g) => sum + g.reclaimableBytes,
    0,
  );
  const largeSafeOrCheckBytes = result.largeAndAppItems
    .filter((i) => i.safetyLevel !== "locked")
    .reduce((sum, i) => sum + i.sizeBytes, 0);

  const totalBytes = junkBytes + duplicateBytes + largeSafeOrCheckBytes;

  const segments: Array<{
    tab: NavTab;
    label: string;
    bytes: number;
    countLabel: string;
    barClass: string;
  }> = [
    {
      tab: "junk",
      label: "File Sampah",
      bytes: junkBytes,
      countLabel: `${result.junkItems.length} item`,
      barClass: "dist-segment--junk",
    },
    {
      tab: "duplicates",
      label: "File Duplikat",
      bytes: duplicateBytes,
      countLabel: `${result.duplicateGroups.length} grup`,
      barClass: "dist-segment--duplicate",
    },
    {
      tab: "largeAndApps",
      label: "File Besar & Sisa Aplikasi",
      bytes: largeSafeOrCheckBytes,
      countLabel: `${result.largeAndAppItems.length} item`,
      barClass: "dist-segment--large",
    },
  ];

  return (
    <section
      className="surface-card dist-card"
      aria-label="Distribusi potensi ruang lega per kategori"
    >
      <div className="dist-card__header">
        <h3 className="section-heading">
          Dari mana potensi ruang lega berasal?
        </h3>
        <span className="dist-card__total num-tabular">
          Total temuan dapat ditinjau: {formatBytes(totalBytes)}
        </span>
      </div>

      {totalBytes > 0 ? (
        <div
          className="dist-bar"
          role="img"
          aria-label={`Distribusi ruang: File Sampah ${formatPercent(junkBytes, totalBytes)}, File Duplikat ${formatPercent(duplicateBytes, totalBytes)}, File Besar ${formatPercent(largeSafeOrCheckBytes, totalBytes)}`}
        >
          {segments.map((seg) => {
            if (seg.bytes <= 0) {
              return null;
            }
            const widthPct = Math.max(4, (seg.bytes / totalBytes) * 100);
            return (
              <div
                key={seg.tab}
                className={`dist-segment ${seg.barClass}`}
                style={{ width: `${widthPct}%` }}
              />
            );
          })}
        </div>
      ) : (
        <p className="hero-summary__subtext" style={{ margin: 0 }}>
          Tidak ditemukan tumpukan sampah atau duplikat baru pada area yang
          dipindai.
        </p>
      )}

      <div className="category-links">
        {segments.map((seg) => (
          <button
            key={seg.tab}
            type="button"
            className="category-jump-btn"
            onClick={() => onSelectTab(seg.tab)}
          >
            <span className="category-jump-btn__top">
              <span
                className={`legend-swatch ${seg.barClass}`}
                aria-hidden="true"
              />
              <span className="category-jump-btn__label">{seg.label}</span>
            </span>
            <span className="category-jump-btn__size num-tabular">
              {formatBytes(seg.bytes)}
            </span>
            <span className="category-jump-btn__meta num-tabular">
              {seg.countLabel}
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
