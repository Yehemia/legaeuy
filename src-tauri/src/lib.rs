#![warn(clippy::all)]

pub mod classifier;
pub mod commands;
pub mod models;
pub mod scanner;
pub mod storage;

use commands::AppState;
use storage::local_store::LocalStore;

#[cfg_attr(mobile, tauri::mobile_entry_point)]
pub fn run() {
    let store = LocalStore::from_system_default()
        .expect("Failed to locate Windows LOCALAPPDATA directory for Selaruang");

    tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState::new(store))
        .invoke_handler(tauri::generate_handler![
            commands::get_drives_overview,
            commands::get_settings,
            commands::update_settings,
            commands::get_cleanup_history,
        ])
        .run(tauri::generate_context!())
        .expect("error while running Selaruang application");
}
