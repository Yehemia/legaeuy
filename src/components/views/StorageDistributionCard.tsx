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
  const largeReviewableBytes = result.largeAndAppItems
    .filter((i) => i.safetyLevel !== "locked")
    .reduce((sum, i) => sum + i.sizeBytes, 0);
  const lockedAppsBytes = result.largeAndAppItems
    .filter((i) => i.safetyLevel === "locked")
    .reduce((sum, i) => sum + i.sizeBytes, 0);

  const reviewableTotalBytes =
    junkBytes + duplicateBytes + largeReviewableBytes;
  const fullDistributionBytes = reviewableTotalBytes + lockedAppsBytes;

  const barSegments: Array<{
    id: string;
    label: string;
    bytes: number;
    barClass: string;
  }> = [
    {
      id: "junk",
      label: "File Sampah",
      bytes: junkBytes,
      barClass: "dist-segment--junk",
    },
    {
      id: "duplicate",
      label: "File Duplikat",
      bytes: duplicateBytes,
      barClass: "dist-segment--duplicate",
    },
    {
      id: "large",
      label: "File Besar & Unduhan",
      bytes: largeReviewableBytes,
      barClass: "dist-segment--large",
    },
    {
      id: "apps",
      label: "Aplikasi Terkunci",
      bytes: lockedAppsBytes,
      barClass: "dist-segment--apps",
    },
  ];

  const jumpCards: Array<{
    tab: NavTab;
    label: string;
    bytes: number;
    countLabel: string;
    statusHint: string;
    barClass: string;
  }> = [
    {
      tab: "junk",
      label: "File Sampah",
      bytes: junkBytes,
      countLabel: `${result.junkItems.length} item`,
      statusHint: "Tercentang otomatis",
      barClass: "dist-segment--junk",
    },
    {
      tab: "duplicates",
      label: "File Duplikat",
      bytes: duplicateBytes,
      countLabel: `${result.duplicateGroups.length} grup`,
      statusHint: "Perlu tinjauan",
      barClass: "dist-segment--duplicate",
    },
    {
      tab: "largeAndApps",
      label: "File Besar & Sisa Aplikasi",
      bytes: largeReviewableBytes,
      countLabel: `${result.largeAndAppItems.length} item`,
      statusHint: "Perlu tinjauan",
      barClass: "dist-segment--large",
    },
  ];

  return (
    <section
      className="surface-card dist-card"
      aria-label="Distribusi potensi ruang lega per kategori"
    >
      <div className="dist-card__header">
        <h2 className="section-heading">
          Dari mana potensi ruang lega berasal?
        </h2>
        <span className="dist-card__total num-tabular">
          Total temuan dapat ditinjau: {formatBytes(reviewableTotalBytes)}
        </span>
      </div>

      {fullDistributionBytes > 0 ? (
        <>
          <div
            className="well-box dist-bar"
            role="img"
            aria-label={`Distribusi ruang: File Sampah ${formatPercent(junkBytes, fullDistributionBytes)}, File Duplikat ${formatPercent(duplicateBytes, fullDistributionBytes)}, File Besar ${formatPercent(largeReviewableBytes, fullDistributionBytes)}, Aplikasi Terkunci ${formatPercent(lockedAppsBytes, fullDistributionBytes)}`}
          >
            {barSegments.map((seg) => {
              if (seg.bytes <= 0) {
                return null;
              }
              const widthPct = Math.max(
                4,
                (seg.bytes / fullDistributionBytes) * 100,
              );
              return (
                <div
                  key={seg.id}
                  className={`dist-segment ${seg.barClass}`}
                  style={{ width: `${widthPct}%` }}
                />
              );
            })}
          </div>

          <div className="dist-legend-row num-tabular">
            {barSegments.map((seg) =>
              seg.bytes > 0 ? (
                <span key={seg.id} className="dist-legend-item">
                  <span
                    className={`legend-swatch ${seg.barClass}`}
                    aria-hidden="true"
                  />
                  <span>
                    {seg.label} ({formatPercent(seg.bytes, fullDistributionBytes)}
                    )
                  </span>
                </span>
              ) : null,
            )}
          </div>
        </>
      ) : (
        <p className="hero-summary__subtext">
          Tidak ditemukan tumpukan sampah atau duplikat baru pada area yang
          dipindai.
        </p>
      )}

      <div className="category-links">
        {jumpCards.map((card) => (
          <button
            key={card.tab}
            type="button"
            className="category-jump-btn"
            onClick={() => onSelectTab(card.tab)}
          >
            <span
              className={`category-jump-btn__bar ${card.barClass}`}
              aria-hidden="true"
            />
            <span className="category-jump-btn__top">
              <span className="category-jump-btn__label">{card.label}</span>
              <span className="category-jump-btn__meta num-tabular">
                {card.countLabel}
              </span>
            </span>
            <span className="category-jump-btn__size num-tabular">
              {formatBytes(card.bytes)}
            </span>
            <span className="category-jump-btn__meta">{card.statusHint}</span>
          </button>
        ))}
      </div>
    </section>
  );
}
