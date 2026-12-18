import { useEffect, useState, type FormEvent } from "react";

import { useAppStore } from "../../state/appStore";

export function SettingsView() {
  const { state, updateTheme, saveSettings } = useAppStore();

  const [minLargeMb, setMinLargeMb] = useState(() =>
    Math.max(10, Math.round(state.settings.minLargeFileBytes / (1024 * 1024))),
  );
  const [minDupKb, setMinDupKb] = useState(() =>
    Math.max(4, Math.round(state.settings.minDuplicateBytes / 1024)),
  );
  const [savedNotice, setSavedNotice] = useState<string | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);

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
    </div>
  );
}
