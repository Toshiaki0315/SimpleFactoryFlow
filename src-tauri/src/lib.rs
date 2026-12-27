//! Tauri アプリの組み立て。

mod clock;
mod commands;
mod lock;
mod session;
mod storage;

use std::error::Error;
use std::sync::Arc;

use factory_core::config::GameConfig;
use factory_core::difficulty::Difficulty;
use tauri::Manager;

use session::Session;
use storage::Storage;

/// アプリを起動し、ウィンドウが閉じられるまで待つ。
pub fn run() -> Result<(), Box<dyn Error>> {
    let configs = Difficulty::ALL
        .into_iter()
        .map(GameConfig::embedded)
        .collect::<Result<_, _>>()?;
    tauri::Builder::default()
        .setup(|app| {
            let storage = Arc::new(Storage::open(&app.path().app_data_dir()?));
            app.manage(Arc::clone(&storage));
            app.manage(Session::new(configs, storage));
            Ok(())
        })
        .invoke_handler(commands::handler())
        .run(tauri::generate_context!())?;
    Ok(())
}
