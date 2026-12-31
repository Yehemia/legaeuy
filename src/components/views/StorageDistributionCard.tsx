import { useI18n } from "../../i18n";
import type { ScanResultPayload } from "../../ipc/types";
import type { NavTab } from "../../state/appStore";
import { formatPercent } from "../../utils/format";
import { ChevronRightIcon } from "../icons/LegaEuyIcons";

export interface StorageDistributionCardProps {
  result: ScanResultPayload;
  onSelectTab: (tab: NavTab) => void;
}

export function StorageDistributionCard({
  result,
  onSelectTab,
}: StorageDistributionCardProps) {
  const { lang, t, formatBytes } = useI18n();
  const isId = lang === "id";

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
      label: t.overview.categoryJunk,
      bytes: junkBytes,
      barClass: "dist-segment--junk",
    },
    {
      id: "duplicate",
      label: t.overview.categoryDuplicates,
      bytes: duplicateBytes,
      barClass: "dist-segment--duplicate",
    },
    {
      id: "large",
      label: t.overview.categoryLarge,
      bytes: largeReviewableBytes,
      barClass: "dist-segment--large",
    },
    {
      id: "apps",
      label: t.safety.labels.activeApp,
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
      label: t.nav.junk.label,
      bytes: junkBytes,
      countLabel: t.common.items(result.junkItems.length),
      statusHint: isId ? "Tercentang otomatis" : "Safe items auto-checked",
      barClass: "dist-segment--junk",
    },
    {
      tab: "duplicates",
      label: t.nav.duplicates.label,
      bytes: duplicateBytes,
      countLabel: t.common.groups(result.duplicateGroups.length),
      statusHint: isId ? "Perlu tinjauan" : "Review first",
      barClass: "dist-segment--duplicate",
    },
    {
      tab: "largeAndApps",
      label: t.nav.largeAndApps.label,
      bytes: largeReviewableBytes,
      countLabel: t.common.items(result.largeAndAppItems.length),
      statusHint: isId ? "Perlu tinjauan" : "Review first",
      barClass: "dist-segment--large",
    },
  ];

  return (
    <section
      className="surface-card dist-card"
      aria-label={t.overview.distributionHeading}
    >
      <div className="dist-card__header">
        <h2 className="section-heading">{t.overview.distributionHeading}</h2>
        <span className="dist-card__total num-tabular">
          {formatBytes(reviewableTotalBytes)}
        </span>
      </div>

      {fullDistributionBytes > 0 ? (
        <>
          <div
            className="well-box dist-bar"
            role="img"
            aria-label={`${t.overview.distributionHeading}: ${t.overview.categoryJunk} ${formatPercent(junkBytes, fullDistributionBytes)}, ${t.overview.categoryDuplicates} ${formatPercent(duplicateBytes, fullDistributionBytes)}, ${t.overview.categoryLarge} ${formatPercent(largeReviewableBytes, fullDistributionBytes)}, ${t.safety.labels.activeApp} ${formatPercent(lockedAppsBytes, fullDistributionBytes)}`}
          >
            {barSegments.map((seg) => {
              if (seg.bytes <= 0) {
                return null;
              }
              return (
                <div
                  key={seg.id}
                  className={`dist-segment ${seg.barClass}`}
                  style={{ flexGrow: seg.bytes }}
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
        <p className="hero-summary__subtext">{t.junk.emptyClean}</p>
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
            <span className="category-jump-btn__footer">
              <span className="category-jump-btn__meta">{card.statusHint}</span>
              <ChevronRightIcon
                size={14}
                className="category-jump-btn__chevron"
              />
            </span>
          </button>
        ))}
      </div>
    </section>
  );
}
