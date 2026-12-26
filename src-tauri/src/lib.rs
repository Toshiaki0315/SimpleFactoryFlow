//! Tauri アプリの組み立て。

mod clock;
mod commands;
mod lock;
mod session;
mod storage;

use std::error::Error;
use std::sync::Arc;

use factory_core::config::GameConfig;
use tauri::Manager;

use session::Session;
use storage::Storage;

/// アプリを起動し、ウィンドウが閉じられるまで待つ。
pub fn run() -> Result<(), Box<dyn Error>> {
    let config = GameConfig::embedded()?;
    tauri::Builder::default()
        .setup(|app| {
            let storage = Arc::new(Storage::open(&app.path().app_data_dir()?));
            app.manage(Arc::clone(&storage));
            app.manage(Session::new(config, storage));
            Ok(())
        })
        .invoke_handler(commands::handler())
        .run(tauri::generate_context!())?;
    Ok(())
}
