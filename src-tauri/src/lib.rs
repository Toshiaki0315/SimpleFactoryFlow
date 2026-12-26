//! Tauri アプリの組み立て。

mod clock;
mod commands;
mod session;

use std::error::Error;

use factory_core::config::GameConfig;

use session::Session;

/// アプリを起動し、ウィンドウが閉じられるまで待つ。
pub fn run() -> Result<(), Box<dyn Error>> {
    tauri::Builder::default()
        .manage(Session::new(GameConfig::embedded()?))
        .invoke_handler(commands::handler())
        .run(tauri::generate_context!())?;
    Ok(())
}
