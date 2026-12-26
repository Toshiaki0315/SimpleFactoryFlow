//! スレッドの間で使う値のロック。

use std::sync::{Mutex, MutexGuard, PoisonError};

/// ロックを取る。ほかのスレッドが異常終了していても、続けて使う。
pub fn lock<T>(mutex: &Mutex<T>) -> MutexGuard<'_, T> {
    mutex.lock().unwrap_or_else(PoisonError::into_inner)
}
