import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";
import {
  ChevronRightIcon,
  DuplicatesIcon,
  FolderEntryIcon,
  FolderMapIcon,
  JunkIcon,
  LargeAppsIcon,
  RefreshIcon,
  SafetyStatusIcon,
  ScanActionIcon,
} from "../icons/LegaEuyIcons";
import { SafetyBadge } from "../shared/SafetyBadge";
import { ScanActivityPanel } from "../shared/ScanActivityPanel";
import { DriveRingCard } from "./DriveRingCard";
import { StorageDistributionCard } from "./StorageDistributionCard";

export interface OverviewViewProps {
  onOpenTargetPicker: () => void;
}

function formatDurationMs(durationMs: number, isId: boolean): string {
  const msUnit = isId ? "mdtk" : "ms";
  const secUnit = isId ? "dtk" : "s";
  if (!Number.isFinite(durationMs) || durationMs <= 0) {
    return `< 1 ${msUnit}`;
  }
  if (durationMs < 1000) {
    return `${Math.round(durationMs)} ${msUnit}`;
  }
  return `${(durationMs / 1000).toFixed(1)} ${secUnit}`;
}

export function OverviewView({ onOpenTargetPicker }: OverviewViewProps) {
  const {
    state,
    setActiveTab,
    focusItem,
    setInspectorOpen,
    startScan,
    refreshDrivesAndHistory,
  } = useAppStore();
  const { lang, t, formatBytes } = useI18n();
  const isId = lang === "id";

  const isScanning = state.scanStatus === "scanning";
  const hasDrives = state.drives.length > 0;
  const primaryDrive = state.drives[0];

  const totalFreeAcrossDrives = state.drives.reduce(
    (sum, drive) => sum + drive.availableBytes,
    0,
  );
  const totalCapacityAcrossDrives = state.drives.reduce(
    (sum, drive) => sum + drive.totalBytes,
    0,
  );

  const topReviewItems = state.scanResult
    ? [
        ...state.scanResult.junkItems,
        ...state.scanResult.largeAndAppItems,
      ]
        .sort((a, b) => b.sizeBytes - a.sizeBytes)
        .slice(0, 6)
    : [];

  const previewItem =
    topReviewItems.find((item) => item.id === state.focusedItemId) ??
    topReviewItems[0] ??
    null;

  const junkBytes = state.scanResult
    ? state.scanResult.junkItems.reduce((sum, i) => sum + i.sizeBytes, 0)
    : 0;
  const duplicateBytes = state.scanResult
    ? state.scanResult.duplicateGroups.reduce(
        (sum, g) => sum + g.reclaimableBytes,
        0,
      )
    : 0;
  const largeReviewableBytes = state.scanResult
    ? state.scanResult.largeAndAppItems
        .filter((i) => i.safetyLevel !== "locked")
        .reduce((sum, i) => sum + i.sizeBytes, 0)
    : 0;
  const lockedAppsBytes = state.scanResult
    ? state.scanResult.largeAndAppItems
        .filter((i) => i.safetyLevel === "locked")
        .reduce((sum, i) => sum + i.sizeBytes, 0)
    : 0;
  const fullDistributionBytes =
    junkBytes + duplicateBytes + largeReviewableBytes + lockedAppsBytes;

  const safetyGuarantees: Array<{
    id: string;
    level: "safeToDelete" | "locked" | "checkFirst";
    title: string;
    detail: string;
  }> = isId
    ? [
        {
          id: "allowlist",
          level: "safeToDelete",
          title: "Daftar putih cache ketat",
          detail:
            "Cookies, sesi login, dan password browser tidak pernah disentuh.",
        },
        {
          id: "locked",
          level: "locked",
          title: "Sistem & aplikasi aktif terkunci",
          detail:
            "Folder Windows dan program terpasang di Program Files selalu dilindungi.",
        },
        {
          id: "recycle",
          level: "checkFirst",
          title: "Masuk Recycle Bin secara default",
          detail:
            "Setiap file dijelaskan dalam bahasa sehari-hari sebelum dipindahkan.",
        },
      ]
    : [
        {
          id: "allowlist",
          level: "safeToDelete",
          title: "Strict cache allowlist",
          detail:
            "Browser cookies, open sessions, and saved logins are never touched.",
        },
        {
          id: "locked",
          level: "locked",
          title: "Windows & active apps locked",
          detail:
            "System directories and installed programs stay protected automatically.",
        },
        {
          id: "recycle",
          level: "checkFirst",
          title: "Recycle Bin by default",
          detail:
            "Every item is explained in plain language before anything moves.",
        },
      ];

  const quickAreas = [
    {
      tab: "junk" as const,
      icon: <JunkIcon size={17} />,
      label: t.nav.junk.label,
      desc: isId
        ? "Temp Windows, crash dump, shader GPU, dan cache aplikasi terverifikasi."
        : "Windows temp files, crash dumps, GPU shaders, and allowlisted caches.",
    },
    {
      tab: "duplicates" as const,
      icon: <DuplicatesIcon size={17} />,
      label: t.nav.duplicates.label,
      desc: isId
        ? "Pencocokan isi identik BLAKE3 sambil menjaga minimal satu salinan asli."
        : "Exact BLAKE3 content matches keeping at least one original copy safe.",
    },
    {
      tab: "largeAndApps" as const,
      icon: <LargeAppsIcon size={17} />,
      label: t.nav.largeAndApps.label,
      desc: isId
        ? "File besar, installer Downloads, dan sisa folder aplikasi dengan program aktif terkunci."
        : "Large files, Downloads installers, and app leftovers with active programs locked.",
    },
    {
      tab: "folderMap" as const,
      icon: <FolderMapIcon size={17} />,
      label: t.nav.folderMap.label,
      desc: isId
        ? "Treemap visual interaktif dan daftar folder untuk melacak pemakaian ruang."
        : "Interactive visual treemap and folder ledger to trace disk usage.",
    },
  ];

  return (
    <div className="workspace-stack">
      <h1 className="sr-only">{t.nav.overview.label}</h1>

      {state.isLoadingInitial ? (
        <section className="surface-card overview-status-card" role="status">
          <span className="scan-phase-indicator" aria-hidden="true" />
          <p className="overview-status-card__text">
            {isId
              ? "Memuat informasi drive dan pengaturan lokal LegaEuy..."
              : "Loading drive details and local LegaEuy settings..."}
          </p>
        </section>
      ) : null}

      {state.initialError ? (
        <section className="surface-card overview-error-card" role="alert">
          <h2 className="section-heading">
            {isId
              ? "Gagal membaca info penyimpanan"
              : "Failed to read storage info"}
          </h2>
          <p className="hero-summary__subtext">{state.initialError}</p>
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => void refreshDrivesAndHistory()}
          >
            <RefreshIcon size={15} />
            <span>{isId ? "Muat Ulang" : "Reload"}</span>
          </button>
        </section>
      ) : null}

      {isScanning ? (
        <ScanActivityPanel />
      ) : state.scanStatus === "error" && state.scanError ? (
        <section
          className="surface-card surface-card--panel overview-hero-card overview-hero-card--error"
          role="alert"
        >
          <div className="overview-hero-card__top">
            <h2 className="hero-summary__title">
              {t.overview.quickErrorPrefix}
            </h2>
            <p className="hero-summary__subtext">{state.scanError.message}</p>
          </div>
          <div className="well-box scan-path-well mono-path">
            {state.scanError.targetPath}
          </div>
          <div className="action-row">
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void startScan("quick")}
            >
              <RefreshIcon size={15} />
              <span>{t.common.retry}</span>
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={onOpenTargetPicker}
            >
              <FolderEntryIcon size={16} />
              <span>{t.common.chooseOtherLocation}</span>
            </button>
          </div>
        </section>
      ) : state.scanResult ? (
        <section className="overview-hero-deck">
          <div className="overview-hero-deck__lead">
            <h2 className="hero-summary__display num-tabular">
              {t.overview.heroTitleScanned(
                formatBytes(state.scanResult.totalSafeReclaimableBytes),
              )}
            </h2>
            <span className="hero-accent-rule" aria-hidden="true" />
            <p className="hero-summary__subtext">
              {t.overview.totalSafeNote}{" "}
              <span className="num-tabular">
                ({formatDurationMs(state.scanResult.durationMs, isId)})
              </span>
            </p>
            <div className="action-row overview-hero-deck__actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startScan("quick")}
              >
                <ScanActionIcon size={16} />
                <span>{t.overview.rescanQuick}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onOpenTargetPicker}
              >
                <FolderEntryIcon size={16} />
                <span>{t.overview.chooseDriveOrFolder}</span>
              </button>
            </div>
          </div>

          <div className="surface-card surface-card--panel overview-readiness">
            <div className="overview-readiness__head">
              <span className="overview-readiness__label">
                {t.overview.distributionHeading}
              </span>
              <strong className="overview-readiness__total num-tabular">
                {formatBytes(junkBytes + duplicateBytes + largeReviewableBytes)}
              </strong>
            </div>

            {fullDistributionBytes > 0 ? (
              <div className="well-box dist-bar" aria-hidden="true">
                {junkBytes > 0 ? (
                  <div
                    className="dist-segment dist-segment--junk"
                    style={{ flexGrow: junkBytes }}
                  />
                ) : null}
                {duplicateBytes > 0 ? (
                  <div
                    className="dist-segment dist-segment--duplicate"
                    style={{ flexGrow: duplicateBytes }}
                  />
                ) : null}
                {largeReviewableBytes > 0 ? (
                  <div
                    className="dist-segment dist-segment--large"
                    style={{ flexGrow: largeReviewableBytes }}
                  />
                ) : null}
                {lockedAppsBytes > 0 ? (
                  <div
                    className="dist-segment dist-segment--apps"
                    style={{ flexGrow: lockedAppsBytes }}
                  />
                ) : null}
              </div>
            ) : null}

            <dl className="overview-readiness__stats num-tabular">
              <div>
                <dt>{t.overview.categoryJunk}</dt>
                <dd>{formatBytes(junkBytes)}</dd>
              </div>
              <div>
                <dt>{t.overview.categoryDuplicates}</dt>
                <dd>{formatBytes(duplicateBytes)}</dd>
              </div>
              <div>
                <dt>{t.overview.categoryLarge}</dt>
                <dd>{formatBytes(largeReviewableBytes)}</dd>
              </div>
            </dl>
          </div>
        </section>
      ) : (
        <section className="overview-hero-deck">
          <div className="overview-hero-deck__lead">
            <h2 className="hero-summary__display">
              {t.overview.heroTitleEmpty}
            </h2>
            <span className="hero-accent-rule" aria-hidden="true" />
            <p className="hero-summary__subtext">
              {primaryDrive
                ? isId
                  ? `Drive ${primaryDrive.mountPoint} menyisakan ${formatBytes(primaryDrive.availableBytes)} dari ${formatBytes(primaryDrive.totalBytes)}. ${t.overview.heroSubtitleEmpty}`
                  : `Drive ${primaryDrive.mountPoint} has ${formatBytes(primaryDrive.availableBytes)} free of ${formatBytes(primaryDrive.totalBytes)}. ${t.overview.heroSubtitleEmpty}`
                : t.overview.heroSubtitleEmpty}
            </p>
            <div className="action-row overview-hero-deck__actions">
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startScan("quick")}
              >
                <ScanActionIcon size={16} />
                <span>{t.overview.runQuickScan}</span>
              </button>
              <button
                type="button"
                className="btn btn-secondary"
                onClick={onOpenTargetPicker}
              >
                <FolderEntryIcon size={16} />
                <span>{t.overview.chooseDriveOrFolder}</span>
              </button>
            </div>
          </div>

          <div className="surface-card surface-card--panel overview-readiness">
            {hasDrives ? (
              <div className="overview-readiness__head">
                <span className="overview-readiness__label">
                  {t.overview.drivesHeading}
                </span>
                <span className="status-tag num-tabular">
                  {t.overview.driveAvailable(
                    formatBytes(totalFreeAcrossDrives),
                  )}{" "}
                  / {formatBytes(totalCapacityAcrossDrives)}
                </span>
              </div>
            ) : (
              <div className="overview-readiness__head">
                <span className="overview-readiness__label">
                  {isId ? "Jaminan Keamanan Offline" : "Offline Safety Rules"}
                </span>
                <span className="status-tag">
                  {isId ? "Offline lokal" : "Local only"}
                </span>
              </div>
            )}

            <ul className="overview-guarantee-list">
              {safetyGuarantees.map((item) => (
                <li key={item.id} className="overview-guarantee-item">
                  <span
                    className={`overview-guarantee-item__icon overview-guarantee-item__icon--${item.level}`}
                    aria-hidden="true"
                  >
                    <SafetyStatusIcon level={item.level} size={15} />
                  </span>
                  <div className="overview-guarantee-item__copy">
                    <span className="overview-guarantee-item__title">
                      {item.title}
                    </span>
                    <span className="overview-guarantee-item__detail">
                      {item.detail}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {!state.scanResult ? (
        <div className="overview-lower-asymmetric">
          <section
            className="drive-rack"
            aria-label={t.overview.drivesHeading}
          >
            <div className="drive-rack__header">
              <h2 className="section-heading">{t.overview.drivesHeading}</h2>
              {hasDrives ? (
                <span className="status-tag num-tabular">
                  {state.drives.length}
                </span>
              ) : null}
            </div>

            {hasDrives ? (
              <div className="drive-rack__list">
                {state.drives.map((drive) => (
                  <DriveRingCard
                    key={drive.mountPoint}
                    drive={drive}
                    isScanning={isScanning}
                    onScanDrive={(mountPoint) =>
                      void startScan("deepDrive", mountPoint)
                    }
                  />
                ))}
              </div>
            ) : (
              <div className="surface-card drive-empty-card">
                <h3 className="drive-card__name">
                  {isId
                    ? "Siap memindai drive Windows kamu"
                    : "Ready to inspect local Windows drives"}
                </h3>
                <p className="drive-empty-card__body">
                  {isId
                    ? "Daftar kapasitas drive NTFS/FAT lokal tampil otomatis saat dijalankan di aplikasi desktop LegaEuy. Kamu juga dapat memilih folder tertentu untuk diperiksa."
                    : "Live NTFS drive capacities appear automatically in the LegaEuy Windows desktop app. You can also pick a specific drive or folder to scan."}
                </p>
                <div className="action-row">
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={onOpenTargetPicker}
                  >
                    <FolderEntryIcon size={15} />
                    <span>{t.overview.chooseDriveOrFolder}</span>
                  </button>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => void refreshDrivesAndHistory()}
                  >
                    <RefreshIcon size={14} />
                    <span>{isId ? "Deteksi Ulang Drive" : "Refresh Drives"}</span>
                  </button>
                </div>
              </div>
            )}
          </section>

          <section
            className="surface-card overview-quick-list-card"
            aria-label={
              isId ? "Area pemeriksaan cepat" : "Quick inspection areas"
            }
          >
            <div className="overview-quick-list-card__head">
              <h2 className="section-heading">
                {isId ? "Area pemeriksaan" : "Inspection areas"}
              </h2>
            </div>
            <ul className="overview-quick-list">
              {quickAreas.map((area) => (
                <li key={area.tab}>
                  <button
                    type="button"
                    className="overview-quick-row"
                    onClick={() => setActiveTab(area.tab)}
                  >
                    <span className="overview-quick-row__icon" aria-hidden="true">
                      {area.icon}
                    </span>
                    <span className="overview-quick-row__copy">
                      <span className="overview-quick-row__title">
                        {area.label}
                      </span>
                      <span className="overview-quick-row__desc">
                        {area.desc}
                      </span>
                    </span>
                    <ChevronRightIcon
                      size={15}
                      className="category-jump-btn__chevron"
                    />
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
      ) : (
        <>
          {hasDrives ? (
            <section
              className="drive-rack"
              aria-label={t.overview.drivesHeading}
            >
              <div className="drive-rack__header">
                <h2 className="section-heading">{t.overview.drivesHeading}</h2>
                <span className="status-tag num-tabular">
                  {state.drives.length}
                </span>
              </div>
              <div className="drive-rack__list">
                {state.drives.map((drive) => (
                  <DriveRingCard
                    key={drive.mountPoint}
                    drive={drive}
                    isScanning={isScanning}
                    onScanDrive={(mountPoint) =>
                      void startScan("deepDrive", mountPoint)
                    }
                  />
                ))}
              </div>
            </section>
          ) : null}

          <StorageDistributionCard
            result={state.scanResult}
            onSelectTab={setActiveTab}
          />

          {topReviewItems.length > 0 ? (
            <div className="overview-split-bottom">
              <section
                className="ledger-sheet ledger-sheet--auto"
                aria-label={t.overview.reviewChecklistHeading}
              >
                <div className="ledger-sheet__header-bar">
                  <h2 className="section-heading">
                    {t.overview.reviewChecklistHeading}
                  </h2>
                  <button
                    type="button"
                    className="btn btn-ghost btn-sm"
                    onClick={() => setActiveTab("largeAndApps")}
                  >
                    {isId ? "Lihat Semua" : "View All"}
                  </button>
                </div>
                <ul className="finding-list">
                  {topReviewItems.map((item) => {
                    const isFocused = previewItem?.id === item.id;
                    return (
                      <li
                        key={item.id}
                        className={`finding-row finding-row--compact${isFocused ? " finding-row--focused" : ""}`}
                      >
                        <button
                          type="button"
                          className="finding-row__select-btn"
                          aria-pressed={isFocused}
                          onClick={() => focusItem(item.id)}
                        >
                          <span className="finding-row__name">
                            {item.displayName}
                          </span>
                          <span
                            className="finding-row__path"
                            title={item.path}
                          >
                            {item.parentDir || item.path}
                          </span>
                        </button>
                        <SafetyBadge
                          level={item.safetyLevel}
                          ruleCode={item.explanation.ruleCode}
                        />
                        <span className="finding-row__size num-tabular">
                          {formatBytes(item.sizeBytes)}
                        </span>
                      </li>
                    );
                  })}
                </ul>
              </section>

              {previewItem ? (
                <aside className="surface-card overview-inline-dossier">
                  <div className="overview-inline-dossier__top">
                    <SafetyBadge
                      level={previewItem.safetyLevel}
                      ruleCode={previewItem.explanation.ruleCode}
                    />
                    <span className="safety-panel__size-chip num-tabular">
                      {formatBytes(previewItem.sizeBytes)}
                    </span>
                  </div>
                  <h3 className="overview-inline-dossier__name">
                    {previewItem.displayName}
                  </h3>
                  <div className="well-box overview-inline-dossier__path mono-path">
                    {previewItem.path}
                  </div>
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm btn-block"
                    onClick={() => {
                      focusItem(previewItem.id);
                      setInspectorOpen(true);
                    }}
                  >
                    {isId
                      ? "Buka Detail Keamanan"
                      : "Inspect Full Safety Dossier"}
                  </button>
                </aside>
              ) : null}
            </div>
          ) : null}
        </>
      )}
    </div>
  );
}
