//! ゲームの進行と記録のうち、アプリと Web 版に共通の部分。
//!
//! 時刻の取得、スレッドやタイマー、保存先への読み書きは、使う側が受け持つ。

pub mod clock;
pub mod ledger;
pub mod play;
