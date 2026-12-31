import { useEffect, useState, type FormEvent } from "react";

import { useI18n } from "../../i18n";
import { useAppStore } from "../../state/appStore";

export function SettingsView() {
  const {
    state,
    updateTheme,
    updateLanguage,
    saveSettings,
    addExcludedPath,
    removeExcludedPath,
  } = useAppStore();
  const { lang, t } = useI18n();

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
      setSavedNotice(t.settings.thresholdsSaved);
    } catch (error) {
      setSaveError(
        error instanceof Error
          ? error.message
          : t.settings.thresholdsErrorFallback,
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
      setExcludeError(t.common.desktopOnlyDialog);
      return;
    }

    try {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const picked = await open({
        directory,
        multiple: false,
        title: directory
          ? t.settings.pickFolderTitle
          : t.settings.pickFileTitle,
      });
      if (typeof picked !== "string" || !picked.trim()) {
        return;
      }
      await addExcludedPath(picked);
      setExcludeNotice(t.settings.excludeAdded);
    } catch (error) {
      setExcludeError(
        error instanceof Error
          ? error.message
          : t.settings.excludeAddErrorFallback,
      );
    }
  };

  const handleRemoveExcluded = async (path: string) => {
    setExcludeNotice(null);
    setExcludeError(null);
    try {
      await removeExcludedPath(path);
      setExcludeNotice(t.settings.excludeRemoved);
    } catch (error) {
      setExcludeError(
        error instanceof Error
          ? error.message
          : t.settings.excludeRemoveErrorFallback,
      );
    }
  };

  const excludedPaths = state.settings.excludedPaths ?? [];

  return (
    <div className="workspace-stack">
      <section
        className="surface-card settings-group"
        aria-label={t.settings.languageHeading}
      >
        <div className="settings-group__head">
          <h2 className="section-heading">{t.settings.languageHeading}</h2>
          <p className="view-toolbar__sub">{t.settings.languageSub}</p>
        </div>

        <div className="theme-choice-grid">
          <button
            type="button"
            className={`theme-choice-card${
              lang === "en" ? " theme-choice-card--active" : ""
            }`}
            aria-pressed={lang === "en"}
            onClick={() => void updateLanguage("en")}
          >
            <span className="theme-choice-card__header">
              <span className="theme-choice-card__title">
                {t.settings.langEnTitle}
              </span>
              {lang === "en" ? (
                <span
                  className="theme-choice-card__active-dot"
                  aria-hidden="true"
                />
              ) : null}
            </span>
            <span className="theme-choice-card__desc">
              {t.settings.langEnDesc}
            </span>
          </button>

          <button
            type="button"
            className={`theme-choice-card${
              lang === "id" ? " theme-choice-card--active" : ""
            }`}
            aria-pressed={lang === "id"}
            onClick={() => void updateLanguage("id")}
          >
            <span className="theme-choice-card__header">
              <span className="theme-choice-card__title">
                {t.settings.langIdTitle}
              </span>
              {lang === "id" ? (
                <span
                  className="theme-choice-card__active-dot"
                  aria-hidden="true"
                />
              ) : null}
            </span>
            <span className="theme-choice-card__desc">
              {t.settings.langIdDesc}
            </span>
          </button>
        </div>
      </section>

      <section className="surface-card settings-group">
        <div className="settings-group__head">
          <h2 className="section-heading">{t.settings.themeHeading}</h2>
          <p className="view-toolbar__sub">{t.settings.themeSub}</p>
        </div>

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
              <span className="theme-preview-dot theme-preview-dot--dark" />
              <span className="theme-preview-lines">
                <span className="theme-preview-line theme-preview-line--dark-primary" />
                <span className="theme-preview-line theme-preview-line--dark-muted" />
              </span>
            </div>
            <span className="theme-choice-card__header">
              <span className="theme-choice-card__title">
                {t.settings.themeDarkTitle}
              </span>
              {state.settings.theme === "darkLiquidGlass" ? (
                <span
                  className="theme-choice-card__active-dot"
                  aria-hidden="true"
                />
              ) : null}
            </span>
            <span className="theme-choice-card__desc">
              {t.settings.themeDarkDesc}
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
              <span className="theme-preview-dot theme-preview-dot--light" />
              <span className="theme-preview-lines">
                <span className="theme-preview-line theme-preview-line--light-primary" />
                <span className="theme-preview-line theme-preview-line--light-muted" />
              </span>
            </div>
            <span className="theme-choice-card__header">
              <span className="theme-choice-card__title">
                {t.settings.themeLightTitle}
              </span>
              {state.settings.theme === "cleanAiryLight" ? (
                <span
                  className="theme-choice-card__active-dot"
                  aria-hidden="true"
                />
              ) : null}
            </span>
            <span className="theme-choice-card__desc">
              {t.settings.themeLightDesc}
            </span>
          </button>
        </div>
      </section>

      <form
        className="surface-card settings-group"
        onSubmit={(event) => void handleSaveThresholds(event)}
      >
        <div className="settings-group__head">
          <h2 className="section-heading">{t.settings.thresholdsHeading}</h2>
          <p className="view-toolbar__sub">{t.settings.thresholdsSub}</p>
        </div>

        <div className="settings-thresholds-grid">
          <label className="settings-label" htmlFor="settings-min-large-mb">
            {t.settings.minLargeLabel}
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
            {t.settings.minDupLabel}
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
            {t.settings.saveThresholds}
          </button>
        </div>

        {savedNotice ? (
          <p className="settings-feedback" role="status">
            {savedNotice}
          </p>
        ) : null}

        {saveError ? (
          <div className="safety-panel__error" role="alert">
            {saveError}
          </div>
        ) : null}
      </form>

      <section
        className="surface-card settings-group"
        aria-label={t.settings.excludeHeading}
      >
        <div className="settings-exclude-header">
          <div className="settings-group__head">
            <h2 className="section-heading">{t.settings.excludeHeading}</h2>
            <p className="view-toolbar__sub">{t.settings.excludeSub}</p>
          </div>
          <div className="action-row">
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handlePickExcluded(true)}
            >
              {t.settings.addFolder}
            </button>
            <button
              type="button"
              className="btn btn-secondary btn-sm"
              onClick={() => void handlePickExcluded(false)}
            >
              {t.settings.addFile}
            </button>
          </div>
        </div>

        {excludedPaths.length === 0 ? (
          <p className="settings-exclude-empty">{t.settings.excludeEmpty}</p>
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
                  aria-label={t.settings.removeExcludeAria(excludedPath)}
                  onClick={() => void handleRemoveExcluded(excludedPath)}
                >
                  {t.common.remove}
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
          <div className="safety-panel__error" role="alert">
            {excludeError}
          </div>
        ) : null}
      </section>
    </div>
  );
}
