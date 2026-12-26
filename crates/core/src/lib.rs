//! Simple Factory Flow のゲームルール。
//!
//! Tauri・時刻・ファイル・乱数の外部状態には依存させない。

pub mod config;
mod dispatch;
mod ending;
pub mod item;
pub mod line;
pub mod node;
pub mod removal;
pub mod state;
pub mod step;

#[cfg(test)]
mod tests;
