//! スレッドの間で使う値のロック。

use std::sync::{Mutex, MutexGuard, PoisonError};

/// ロックを取る。ほかのスレッドが異常終了していても、続けて使う。
///
/// これが起こるのは開発版とテストだけ。配布版では、異常終了するとアプリごと終わる（`Cargo.toml` の `panic`）。
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
