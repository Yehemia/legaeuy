#![warn(clippy::all)]

pub mod classifier;
pub mod cleaner;
pub mod commands;
pub mod models;
pub mod scanner;
pub mod storage;

use commands::AppState;
use models::ThemeMode;
use storage::local_store::LocalStore;
use tauri::{Manager, Theme, WebviewWindow};

/// Applies native OS window theme and Windows Acrylic backdrop to the main window.
/// Failures on unsupported OS versions are ignored so the app falls back to CSS styling.
pub(crate) fn apply_window_glass_theme(window: &WebviewWindow, theme: ThemeMode) {
    let native_theme = match theme {
        ThemeMode::DarkLiquidGlass => Theme::Dark,
        ThemeMode::CleanAiryLight => Theme::Light,
    };
    let _ = window.set_theme(Some(native_theme));

    #[cfg(target_os = "windows")]
    {
        use tauri::window::{Effect, EffectsBuilder};
        use windows::Win32::Foundation::HWND;
        use windows::Win32::Graphics::Dwm::DwmExtendFrameIntoClientArea;
        use windows::Win32::UI::Controls::MARGINS;

        if let Ok(raw_hwnd) = window.hwnd() {
            let margins = MARGINS {
                cxLeftWidth: -1,
                cxRightWidth: -1,
                cyTopHeight: -1,
                cyBottomHeight: -1,
            };
            // SAFETY: `raw_hwnd` is a valid top-level window handle owned by the Tauri
            // main window, and `DwmExtendFrameIntoClientArea` only reads `margins`
            // synchronously for the duration of the call.
            unsafe {
                let _ = DwmExtendFrameIntoClientArea(HWND(raw_hwnd.0), &margins);
            }
        }

        let _ = window.set_effects(EffectsBuilder::new().effect(Effect::Acrylic).build());
    }
}

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = LocalStore::from_system_default()
        .expect("Failed to locate Windows LOCALAPPDATA directory for LegaEuy");
    let initial_theme = store.load_settings().unwrap_or_default().theme;

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new(store))
        .setup(move |app| {
            if let Some(window) = app.get_webview_window("main") {
                apply_window_glass_theme(&window, initial_theme);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_drives_overview,
            commands::start_scan,
            commands::cancel_scan,
            commands::execute_cleanup,
            commands::open_in_explorer,
            commands::open_windows_uninstall,
            commands::get_cleanup_history,
            commands::get_settings,
            commands::update_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LegaEuy application");
}
