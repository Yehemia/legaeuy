import { SafetyStatusIcon } from "./components/icons/SelaruangIcons";
import { AppShell } from "./components/layout/AppShell";
import type { ScanItem } from "./ipc/types";
import {
  AppStoreProvider,
  getEffectiveKeptItemId,
  useAppStore,
  type AppStoreProviderProps,
} from "./state/appStore";
import {
  formatBytes,
  formatDeleteModeLabel,
  formatPercent,
  formatSafetyLabel,
  formatUnixTimestamp,
  matchesSearchQuery,
} from "./utils/format";

function FindingRowItem({
  item,
  extraLabel,
}: {
  item: ScanItem;
  extraLabel?: string;
}) {
  const { state, focusItem, toggleSelectItem, isItemSelectable } =
    useAppStore();
  const isFocused = state.focusedItemId === item.id;
  const isSelected = state.selectedIds.includes(item.id);
  const selectable = isSelected || isItemSelectable(item.id);

  const badgeClass =
    item.safetyLevel === "safeToDelete"
      ? "safety-badge--safe"
      : item.safetyLevel === "checkFirst"
        ? "safety-badge--check"
        : "safety-badge--locked";

  return (
    <li
      className={`finding-row${isFocused ? " finding-row--focused" : ""}`}
    >
      <input
        type="checkbox"
        className="sr-checkbox"
        aria-label={`Pilih ${item.displayName}`}
        checked={isSelected}
        disabled={!selectable}
        onChange={() => toggleSelectItem(item.id)}
      />

      <button
        type="button"
        className="finding-row__select-btn"
        onClick={() => focusItem(item.id)}
      >
        <span className="finding-row__name">
          {item.displayName}
          {extraLabel ? ` (${extraLabel})` : ""}
        </span>
        <span className="finding-row__path">{item.parentDir || item.path}</span>
      </button>

      <span className={`safety-badge ${badgeClass}`}>
        <SafetyStatusIcon level={item.safetyLevel} />
        {formatSafetyLabel(item.safetyLevel, item.explanation.ruleCode)}
      </span>

      <span className="finding-row__size num-tabular">
        {formatBytes(item.sizeBytes)}
      </span>
    </li>
  );
}

function WorkspaceContent() {
  const {
    state,
    setActiveTab,
    startScan,
    cancelActiveScan,
    dismissCleanupReport,
    updateTheme,
    saveSettings,
    refreshDrivesAndHistory,
  } = useAppStore();

  const renderCleanupReport = () => {
    if (!state.lastCleanupReport) {
      return null;
    }
    const report = state.lastCleanupReport;
    return (
      <section
        className="surface-card report-banner"
        aria-label="Laporan hasil pembersihan"
      >
        <div className="report-banner__top">
          <div>
            <strong>
              Pembersihan selesai ({formatDeleteModeLabel(report.mode)})
            </strong>
            <p className="hero-summary__subtext num-tabular">
              Berhasil memproses {report.succeededCount} item dan melegakan{" "}
              {formatBytes(report.reclaimedBytes)}.
            </p>
          </div>
          <button
            type="button"
            className="btn btn-ghost"
            onClick={dismissCleanupReport}
          >
            Tutup Laporan
          </button>
        </div>

        {report.skippedItems.length > 0 ? (
          <div>
            <p style={{ margin: "0 0 8px", fontSize: "0.875rem" }}>
              Item yang dilewati ({report.skippedItems.length}):
            </p>
            <ul className="finding-list">
              {report.skippedItems.map((skipped) => (
                <li key={skipped.path} className="surface-card">
                  <strong>{skipped.displayName}</strong>{" "}
                  <span className="num-tabular">
                    ({formatBytes(skipped.sizeBytes)})
                  </span>
                  <div className="finding-row__path">{skipped.userMessage}</div>
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    );
  };

  if (state.activeTab === "settings") {
    const minLargeMb = Math.max(
      1,
      Math.round(state.settings.minLargeFileBytes / (1024 * 1024)),
    );
    const minDupKb = Math.max(
      1,
      Math.round(state.settings.minDuplicateBytes / 1024),
    );

    return (
      <div className="workspace-stack">
        <section className="surface-card settings-group">
          <h3 style={{ margin: 0 }}>Tema Tampilan</h3>
          <p className="hero-summary__subtext" style={{ marginTop: 0 }}>
            Pilih tema yang paling nyaman untuk layar laptop kamu. Kedua tema
            sudah diuji kontras WCAG AA.
          </p>
          <div className="theme-choice-row">
            <button
              type="button"
              className={
                state.settings.theme === "darkLiquidGlass"
                  ? "btn btn-primary"
                  : "btn btn-secondary"
              }
              aria-pressed={state.settings.theme === "darkLiquidGlass"}
              onClick={() => void updateTheme("darkLiquidGlass")}
            >
              Focused Dark Liquid Glass
            </button>
            <button
              type="button"
              className={
                state.settings.theme === "cleanAiryLight"
                  ? "btn btn-primary"
                  : "btn btn-secondary"
              }
              aria-pressed={state.settings.theme === "cleanAiryLight"}
              onClick={() => void updateTheme("cleanAiryLight")}
            >
              Clean Airy Light
            </button>
          </div>
        </section>

        <section className="surface-card settings-group">
          <h3 style={{ margin: 0 }}>Ambang Batas Pemindaian</h3>
          <label className="settings-label" htmlFor="min-large-mb">
            Ukuran minimum File Besar (MB)
            <input
              id="min-large-mb"
              type="number"
              min={10}
              max={10240}
              className="settings-input num-tabular"
              value={minLargeMb}
              onChange={(event) => {
                const nextMb = Math.max(10, Number(event.target.value) || 100);
                void saveSettings({
                  ...state.settings,
                  minLargeFileBytes: nextMb * 1024 * 1024,
                });
              }}
            />
          </label>

          <label className="settings-label" htmlFor="min-dup-kb">
            Ukuran minimum File Duplikat (KB)
            <input
              id="min-dup-kb"
              type="number"
              min={4}
              max={102400}
              className="settings-input num-tabular"
              value={minDupKb}
              onChange={(event) => {
                const nextKb = Math.max(4, Number(event.target.value) || 64);
                void saveSettings({
                  ...state.settings,
                  minDuplicateBytes: nextKb * 1024,
                });
              }}
            />
          </label>
        </section>
      </div>
    );
  }

  if (state.activeTab === "history") {
    return (
      <div className="workspace-stack">
        {state.history.length === 0 ? (
          <section className="surface-card">
            <h3 style={{ marginTop: 0 }}>Belum ada riwayat pembersihan</h3>
            <p className="hero-summary__subtext">
              Setiap sesi pembersihan yang kamu jalankan dicatat secara lokal di
              perangkat ini tanpa dikirim ke server mana pun.
            </p>
          </section>
        ) : (
          <ul className="finding-list">
            {state.history.map((entry) => (
              <li key={entry.id} className="surface-card">
                <div className="drive-card__top">
                  <strong>{formatDeleteModeLabel(entry.mode)}</strong>
                  <span className="num-tabular">
                    {formatUnixTimestamp(entry.timestampUnixSec)}
                  </span>
                </div>
                <p className="hero-summary__subtext num-tabular">
                  {formatBytes(entry.reclaimedBytes)} dilegakan dari{" "}
                  {entry.succeededCount} item
                  {entry.skippedCount > 0
                    ? `, ${entry.skippedCount} dilewati`
                    : ""}
                  .
                </p>
              </li>
            ))}
          </ul>
        )}
      </div>
    );
  }

  if (state.activeTab !== "overview") {
    if (!state.scanResult) {
      return (
        <div className="workspace-stack">
          <section className="surface-card">
            <h3 style={{ marginTop: 0 }}>Belum ada pemindaian aktif</h3>
            <p className="hero-summary__subtext">
              Jalankan Scan Cepat terlebih dahulu untuk memeriksa temuan pada
              kategori ini.
            </p>
            <div style={{ marginTop: "16px" }}>
              <button
                type="button"
                className="btn btn-primary"
                onClick={() => void startScan("quick")}
              >
                Jalankan Scan Cepat
              </button>
            </div>
          </section>
        </div>
      );
    }

    if (state.activeTab === "junk") {
      const items = state.scanResult.junkItems.filter((item) =>
        matchesSearchQuery(item, state.searchQuery),
      );
      return (
        <div className="workspace-stack">
          {renderCleanupReport()}
          {items.length === 0 ? (
            <section className="surface-card">
              <p style={{ margin: 0 }}>
                Tidak ditemukan file sampah yang cocok pada area yang dipindai.
              </p>
            </section>
          ) : (
            <ul className="finding-list">
              {items.map((item) => (
                <FindingRowItem key={item.id} item={item} />
              ))}
            </ul>
          )}
        </div>
      );
    }

    if (state.activeTab === "duplicates") {
      const groups = state.scanResult.duplicateGroups.filter((group) =>
        group.members.some((member) =>
          matchesSearchQuery(member, state.searchQuery),
        ),
      );
      return (
        <div className="workspace-stack">
          {renderCleanupReport()}
          {groups.length === 0 ? (
            <section className="surface-card">
              <p style={{ margin: 0 }}>
                Tidak ditemukan kelompok file duplikat yang cocok.
              </p>
            </section>
          ) : (
            groups.map((group) => {
              const keptId = getEffectiveKeptItemId(
                group,
                state.duplicateKeepOverrides,
              );
              return (
                <section key={group.groupId} className="surface-card">
                  <div
                    className="drive-card__top"
                    style={{ marginBottom: "12px" }}
                  >
                    <strong>
                      {group.members.length} salinan identik (
                      <span className="num-tabular">
                        {formatBytes(group.fileSizeBytes)}
                      </span>{" "}
                      per file)
                    </strong>
                    <span className="drive-card__fs num-tabular">
                      Hemat hingga {formatBytes(group.reclaimableBytes)}
                    </span>
                  </div>
                  <ul className="finding-list">
                    {group.members.map((member) => (
                      <FindingRowItem
                        key={member.id}
                        item={member}
                        extraLabel={
                          member.id === keptId ? "Disimpan (Asli)" : undefined
                        }
                      />
                    ))}
                  </ul>
                </section>
              );
            })
          )}
        </div>
      );
    }

    const largeItems = state.scanResult.largeAndAppItems.filter((item) =>
      matchesSearchQuery(item, state.searchQuery),
    );
    return (
      <div className="workspace-stack">
        {renderCleanupReport()}
        {largeItems.length === 0 ? (
          <section className="surface-card">
            <p style={{ margin: 0 }}>
              Tidak ditemukan file besar atau folder aplikasi yang cocok.
            </p>
          </section>
        ) : (
          <ul className="finding-list">
            {largeItems.map((item) => (
              <FindingRowItem key={item.id} item={item} />
            ))}
          </ul>
        )}
      </div>
    );
  }

  // Overview Tab (4 UI States: Loading, Scanning, Error, Empty / Results)
  return (
    <div className="workspace-stack">
      {renderCleanupReport()}

      {state.isLoadingInitial ? (
        <section className="surface-card" role="status">
          <p style={{ margin: 0 }}>
            Memuat informasi drive dan pengaturan lokal Selaruang...
          </p>
        </section>
      ) : null}

      {state.initialError ? (
        <section className="surface-card" role="alert">
          <h3 style={{ marginTop: 0 }}>Gagal membaca info penyimpanan</h3>
          <p className="hero-summary__subtext">{state.initialError}</p>
          <div style={{ marginTop: "12px" }}>
            <button
              type="button"
              className="btn btn-secondary"
              onClick={() => void refreshDrivesAndHistory()}
            >
              Muat Ulang
            </button>
          </div>
        </section>
      ) : null}

      {state.scanStatus === "scanning" ? (
        <section
          className="surface-card surface-card--panel"
          role="status"
          aria-live="polite"
        >
          <div className="hero-summary">
            <div>
              <p className="hero-summary__eyebrow">
                Memindai: {state.scanProgress?.phase ?? "Menyiapkan pemindai"}
              </p>
              <p className="hero-summary__metric num-tabular">
                {formatBytes(state.scanProgress?.discoveredBytes ?? 0)}
              </p>
              <p className="hero-summary__subtext num-tabular">
                {state.scanProgress?.scannedFilesCount ?? 0} file telah
                diperiksa.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-danger"
              onClick={() => void cancelActiveScan()}
            >
              Batalkan Scan
            </button>
          </div>
          {state.scanProgress?.currentPath ? (
            <p className="mono-path" style={{ marginTop: "12px", marginBottom: 0 }}>
              {state.scanProgress.currentPath}
            </p>
          ) : null}
        </section>
      ) : state.scanStatus === "error" && state.scanError ? (
        <section className="surface-card surface-card--panel" role="alert">
          <h3 style={{ marginTop: 0 }}>Pemindaian tidak dapat diselesaikan</h3>
          <p className="hero-summary__subtext">{state.scanError.message}</p>
          <p className="mono-path">{state.scanError.targetPath}</p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => void startScan("quick")}
          >
            Ulangi Scan Cepat
          </button>
        </section>
      ) : state.scanResult ? (
        <section className="surface-card surface-card--panel">
          <div className="hero-summary">
            <div>
              <p className="hero-summary__eyebrow">
                Potensi ruang aman untuk dilegakan
              </p>
              <p className="hero-summary__metric num-tabular">
                {formatBytes(state.scanResult.totalSafeReclaimableBytes)}
              </p>
              <p className="hero-summary__subtext">
                Hanya File Sampah berstatus Aman Dihapus yang tercentang
                otomatis. File Duplikat serta File Besar & Aplikasi menunggu
                tinjauan kamu.
              </p>
            </div>
          </div>

          <div className="category-links" style={{ marginTop: "20px" }}>
            <button
              type="button"
              className="category-jump-btn"
              onClick={() => setActiveTab("junk")}
            >
              <span className="category-jump-btn__label">File Sampah</span>
              <span className="category-jump-btn__meta num-tabular">
                {state.scanResult.junkItems.length} temuan
              </span>
            </button>
            <button
              type="button"
              className="category-jump-btn"
              onClick={() => setActiveTab("duplicates")}
            >
              <span className="category-jump-btn__label">File Duplikat</span>
              <span className="category-jump-btn__meta num-tabular">
                {state.scanResult.duplicateGroups.length} grup identik
              </span>
            </button>
            <button
              type="button"
              className="category-jump-btn"
              onClick={() => setActiveTab("largeAndApps")}
            >
              <span className="category-jump-btn__label">
                File Besar & Aplikasi
              </span>
              <span className="category-jump-btn__meta num-tabular">
                {state.scanResult.largeAndAppItems.length} temuan
              </span>
            </button>
          </div>
        </section>
      ) : (
        <section className="surface-card surface-card--panel">
          <div className="hero-summary">
            <div>
              <p className="hero-summary__eyebrow">Status Pemindaian</p>
              <h3 style={{ margin: 0, fontSize: "1.25rem" }}>
                Belum ada pemindaian aktif
              </h3>
              <p className="hero-summary__subtext">
                Jalankan Scan Cepat untuk memeriksa Downloads, file sementara,
                cache browser aman, dan sisa aplikasi.
              </p>
            </div>
            <button
              type="button"
              className="btn btn-primary"
              onClick={() => void startScan("quick")}
            >
              Jalankan Scan Cepat
            </button>
          </div>
        </section>
      )}

      {state.drives.length > 0 ? (
        <section aria-label="Kondisi drive penyimpanan">
          <h3 style={{ margin: "0 0 12px", fontSize: "1rem" }}>
            Kondisi Drive Saat Ini
          </h3>
          <div className="drive-grid">
            {state.drives.map((drive) => {
              const usedRatio =
                drive.totalBytes > 0
                  ? Math.min(100, (drive.usedBytes / drive.totalBytes) * 100)
                  : 0;
              return (
                <article
                  key={drive.mountPoint}
                  className="surface-card drive-card"
                >
                  <div className="drive-card__top">
                    <h4 className="drive-card__name">
                      {drive.label
                        ? `${drive.label} (${drive.mountPoint})`
                        : drive.mountPoint}
                    </h4>
                    <span className="drive-card__fs">{drive.fileSystem}</span>
                  </div>
                  <div
                    className="meter-track"
                    role="progressbar"
                    aria-label={`Penggunaan drive ${drive.mountPoint}`}
                    aria-valuenow={Math.round(usedRatio)}
                    aria-valuemin={0}
                    aria-valuemax={100}
                  >
                    <div
                      className="meter-fill"
                      style={{ width: `${usedRatio}%` }}
                    />
                  </div>
                  <div className="drive-card__stats num-tabular">
                    <span>
                      Terpakai {formatPercent(drive.usedBytes, drive.totalBytes)}
                    </span>
                    <span>Sisa {formatBytes(drive.availableBytes)}</span>
                  </div>
                </article>
              );
            })}
          </div>
        </section>
      ) : null}
    </div>
  );
}

export interface AppProps {
  storeProps?: Omit<AppStoreProviderProps, "children">;
}

export default function App({ storeProps }: AppProps) {
  return (
    <AppStoreProvider {...storeProps}>
      <AppShell>
        <WorkspaceContent />
      </AppShell>
    </AppStoreProvider>
  );
}
