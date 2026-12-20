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

/// Synchronizes native OS window frame theme (titlebar) with the active LegaEuy theme.
pub(crate) fn apply_native_window_theme(window: &WebviewWindow, theme: ThemeMode) {
    let native_theme = match theme {
        ThemeMode::DarkLiquidGlass => Theme::Dark,
        ThemeMode::CleanAiryLight => Theme::Light,
    };
    let _ = window.set_theme(Some(native_theme));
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
                apply_native_window_theme(&window, initial_theme);
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            commands::get_drives_overview,
            commands::start_scan,
            commands::cancel_scan,
            commands::get_folder_children,
            commands::execute_cleanup,
            commands::open_in_explorer,
            commands::open_windows_uninstall,
            commands::get_cleanup_history,
            commands::clear_cleanup_history,
            commands::get_settings,
            commands::update_settings,
        ])
        .run(tauri::generate_context!())
        .expect("error while running LegaEuy application");
}
