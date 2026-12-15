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
        <h3 className="section-heading">Tema Tampilan</h3>
        <p className="view-toolbar__sub">
          Pilih tema yang paling nyaman dilihat. Kedua tema memenuhi standar
          kontras WCAG AA untuk seluruh teks dan indikator keamanan.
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
            <span className="theme-choice-card__title">
              Focused Dark Liquid Glass
            </span>
            <span className="theme-choice-card__desc">
              Dasar grafit gelap dengan aksen Clear Teal dan tepi kaca bening.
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
            <span className="theme-choice-card__title">Clean Airy Light</span>
            <span className="theme-choice-card__desc">
              Kanvas terang bersih dengan kontras teks gelap untuk ruangan
              terang.
            </span>
          </button>
        </div>
      </section>

      <form
        className="surface-card settings-group"
        onSubmit={(event) => void handleSaveThresholds(event)}
      >
        <h3 className="section-heading">Ambang Batas Pemindaian</h3>
        <p className="view-toolbar__sub">
          Perubahan ambang batas berlaku pada sesi pemindaian berikutnya.
        </p>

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
