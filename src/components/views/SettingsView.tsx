import { useEffect, useState, type FormEvent } from "react";

import { useAppStore } from "../../state/appStore";

export function SettingsView() {
  const {
    state,
    updateTheme,
    saveSettings,
    addExcludedPath,
    removeExcludedPath,
  } = useAppStore();

  const [minLargeMb, setMinLargeMb] = useState(() =>
    Math.max(10, Math.round(state.settings.minLargeFileBytes / (1024 * 1024))),
  );
  const [minDupKb, setMinDupKb] = useState(() =>
    Math.max(4, Math.round(state.settings.minDuplicateBytes / 1024)),
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [excludeNotice, setExcludeNotice] = useState<string | null>(null);
  const [excludeError, setExcludeError] = useState<string | null>(null);

  useEffect(() => {
    setMinLargeMb(
      Math.max(
        10,
        Math.round(state.settings.minLargeFileBytes / (1024 * 1024)),
      ),
    );
    setMinDupKb(
      Math.max(4, Math.round(state.settings.minDuplicateBytes / 1024)),
    );
  }, [state.settings.minDuplicateBytes, state.settings.minLargeFileBytes]);

  const handleSaveThresholds = async (event: FormEvent) => {
    event.preventDefault();
    setSavedNotice(null);
    setSaveError(null);

    const safeLargeMb = Math.min(10240, Math.max(10, Math.round(minLargeMb)));
    const safeDupKb = Math.min(102400, Math.max(4, Math.round(minDupKb)));

    try {
      await saveSettings({
        ...state.settings,
        minLargeFileBytes: safeLargeMb * 1024 * 1024,
        minDuplicateBytes: safeDupKb * 1024,
      });
      setSavedNotice("Pengaturan ambang batas berhasil disimpan secara lokal.");
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : "Gagal menyimpan pengaturan ke penyimpanan lokal.",
      );
    }
  };

  const handlePickExcluded = async (directory: boolean) => {
    setExcludeNotice(null);
    setExcludeError(null);
    const isTauri =
      typeof window !== "undefined" &&
      Boolean(
        (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__,
      );
    if (!isTauri) {
      setExcludeError(
        "Dialog pemilih folder atau file hanya tersedia saat LegaEuy berjalan di aplikasi desktop Windows.",
      );
      return;
    }

    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({
        directory,
        multiple: false,
        title: directory
          ? "Pilih folder untuk dikecualikan dari scan"
          : "Pilih file untuk dikecualikan dari scan",
      });
      if (typeof picked !== "string" || !picked.trim()) {
        return;
      }
      await addExcludedPath(picked);
      setExcludeNotice(
        "Jalur berhasil ditambahkan ke Daftar Pengecualian dan berlaku penuh pada scan berikutnya.",
      );
    } catch (error) {
      setExcludeError(
        error instanceof Error
          ? error.message
          : "Gagal menambahkan jalur ke Daftar Pengecualian.",
      );
    }
  };

  const handleRemoveExcluded = async (path: string) => {
    setExcludeNotice(null);
    setExcludeError(null);
    try {
      await removeExcludedPath(path);
      setExcludeNotice("Jalur dihapus dari Daftar Pengecualian.");
    } catch (error) {
      setExcludeError(
        error instanceof Error
          ? error.message
          : "Gagal menghapus jalur dari Daftar Pengecualian.",
      );
    }
  };

  const excludedPaths = state.settings.excludedPaths ?? [];

  return (
    <div className="workspace-stack">
      <section className="surface-card settings-group">
        <h2 className="section-heading">Tema Tampilan</h2>
        <p className="view-toolbar__sub">
          Pilih tema yang paling nyaman dilihat. Kedua tema menggunakan bidang
          matte solid yang memenuhi standar kontras WCAG AA.
        </p>

        <div className="theme-choice-grid">
          <button
            type="button"
            className={`theme-choice-card${
              state.settings.theme === "darkLiquidGlass"
                ? " theme-choice-card--active"
                : ""
            }`}
            aria-pressed={state.settings.theme === "darkLiquidGlass"}
            onClick={() => void updateTheme("darkLiquidGlass")}
          >
            <div
              className="theme-preview-swatch theme-preview-swatch--dark"
              aria-hidden="true"
            >
              <span
                className="theme-preview-dot"
                style={{ backgroundColor: "#2ac3a2" }}
              />
              <span className="theme-preview-lines">
                <span
                  className="theme-preview-line"
                  style={{ backgroundColor: "#f3f2ec", width: "68%" }}
                />
                <span
                  className="theme-preview-line"
                  style={{ backgroundColor: "#95a09b", width: "44%" }}
                />
              </span>
            </div>
            <span className="theme-choice-card__title">
              Mineral Studio Dark
            </span>
            <span className="theme-choice-card__desc">
              Kanvas mineral gelap tenang dengan aksen Botanical Jade dan Harbour
              Cobalt.
            </span>
          </button>

          <button
            type="button"
            className={`theme-choice-card${
              state.settings.theme === "cleanAiryLight"
                ? " theme-choice-card--active"
                : ""
            }`}
            aria-pressed={state.settings.theme === "cleanAiryLight"}
            onClick={() => void updateTheme("cleanAiryLight")}
          >
            <div
              className="theme-preview-swatch theme-preview-swatch--light"
              aria-hidden="true"
            >
              <span
                className="theme-preview-dot"
                style={{ backgroundColor: "#0d7a68" }}
              />
              <span className="theme-preview-lines">
                <span
                  className="theme-preview-line"
                  style={{ backgroundColor: "#1a1f1d", width: "68%" }}
                />
                <span
                  className="theme-preview-line"
                  style={{ backgroundColor: "#525c58", width: "44%" }}
                />
              </span>
            </div>
            <span className="theme-choice-card__title">Warm Paper Light</span>
            <span className="theme-choice-card__desc">
              Kertas hangat bersih dengan tinta gelap tajam untuk ruangan terang.
            </span>
          </button>
        </div>
      </section>

      <form
        className="surface-card settings-group"
        onSubmit={(event) => void handleSaveThresholds(event)}
      >
        <h2 className="section-heading">Ambang Batas Pemindaian</h2>
        <p className="view-toolbar__sub">
          Perubahan ambang batas berlaku pada sesi pemindaian berikutnya.
        </p>

        <div className="settings-thresholds-grid">
          <label className="settings-label" htmlFor="settings-min-large-mb">
            Ukuran minimum File Besar (MB)
            <input
              id="settings-min-large-mb"
              type="number"
              min={10}
              max={10240}
              className="settings-input num-tabular"
              value={minLargeMb}
              onChange={(event) => setMinLargeMb(Number(event.target.value))}
            />
          </label>

          <label className="settings-label" htmlFor="settings-min-dup-kb">
            Ukuran minimum File Duplikat (KB)
            <input
              id="settings-min-dup-kb"
              type="number"
              min={4}
              max={102400}
              className="settings-input num-tabular"
              value={minDupKb}
              onChange={(event) => setMinDupKb(Number(event.target.value))}
            />
          </label>
        </div>

        <div className="action-row">
          <button type="submit" className="btn btn-primary">
            Simpan Ambang Batas
          </button>
        </div>

        {savedNotice ? (
          <p className="settings-feedback" role="status">
            {savedNotice}
          </p>
        ) : null}

        {saveError ? (
          <div className="safety-panel__notice" role="alert">
            {saveError}
          </div>
        ) : null}
      </form>

      <section
        className="surface-card settings-group"
        aria-label="Daftar Pengecualian"
      >
        <div className="settings-exclude-header">
          <div>
            <h2 className="section-heading">Daftar Pengecualian</h2>
            <p className="view-toolbar__sub">
              Folder atau file di daftar ini dilewati sejak pemindaian dan tidak
              akan dihapus oleh LegaEuy. Perubahan berlaku penuh pada pemindaian
              berikutnya.
            </p>
          </div>
          <div className="action-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handlePickExcluded(true)}
            >
              Tambah Folder
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handlePickExcluded(false)}
            >
              Tambah File
            </button>
          </div>
        </div>

        {excludedPaths.length === 0 ? (
          <p className="settings-exclude-empty">
            Belum ada folder atau file yang dikecualikan. Kamu juga bisa memakai
            tombol &quot;Kecualikan dari Scan&quot; di Panel Keamanan saat
            menyorot item.
          </p>
        ) : (
          <ul className="settings-exclude-list">
            {excludedPaths.map((excludedPath) => (
              <li key={excludedPath} className="settings-exclude-row">
                <span className="mono-path settings-exclude-row__path">
                  {excludedPath}
                </span>
                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  aria-label={`Hapus pengecualian ${excludedPath}`}
                  onClick={() => void handleRemoveExcluded(excludedPath)}
                >
                  Hapus
                </button>
              </li>
            ))}
          </ul>
        )}

        {excludeNotice ? (
          <p className="settings-feedback" role="status">
            {excludeNotice}
          </p>
        ) : null}

        {excludeError ? (
          <div className="safety-panel__notice" role="alert">
            {excludeError}
          </div>
        ) : null}
      </section>
    </div>
  );
}
