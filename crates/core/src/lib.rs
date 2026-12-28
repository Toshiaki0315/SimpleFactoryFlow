//! Simple Factory Flow のゲームルール。
//!
//! Tauri・時刻・ファイル・乱数の外部状態には依存させない。

mod calendar;
mod challenge;
pub mod config;
pub mod difficulty;
mod dispatch;
mod ending;
pub mod item;
pub mod line;
pub mod node;
pub mod records;
mod relief;
pub mod removal;
mod rng;
pub mod snapshot;
pub mod spawn;
pub mod state;
pub mod step;
pub mod upgrade;

#[cfg(test)]
mod tests;
