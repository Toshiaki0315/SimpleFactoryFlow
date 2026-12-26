//! Tauri アプリの組み立て。

/// アプリを起動し、ウィンドウが閉じられるまで待つ。
pub fn run() -> tauri::Result<()> {
    tauri::Builder::default().run(tauri::generate_context!())
}
