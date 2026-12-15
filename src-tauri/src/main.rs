#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

fn main() {
    if let Some(exit_code) = selaruang_lib::cleaner::elevated_worker::maybe_run_from_cli_args() {
        std::process::exit(exit_code);
    }
    selaruang_lib::run();
}
