//! ラインの撤去。

use serde::Serialize;

use crate::line::LineId;
use crate::state::{Game, GameError, Phase};

/// 撤去を指示した結果。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "snake_case")]
pub enum Removal {
    /// その場で完了した。
    Completed,
    /// 搬送中の物資が流れ切るのを待っている。
    Draining,
}

impl Game {
    /// ラインの撤去を指示する。搬送中の物資があれば、流れ切るまで待つ。
    pub fn remove(&mut self, id: LineId) -> Result<Removal, GameError> {
        if self.phase != Phase::Playing {
            return Err(GameError::NotPlaying);
        }
        let line = self
            .lines
            .iter_mut()
            .find(|line| line.id == id)
            .ok_or(GameError::UnknownLine)?;
        if line.draining {
            return Err(GameError::AlreadyRemoving);
        }
        line.draining = true;
        let removal = if line.items.is_empty() {
            Removal::Completed
        } else {
            Removal::Draining
        };
        let from = line.from.clone();
        self.reset_dispatch_order(&from);
        self.finish_removals();
        Ok(removal)
    }

    /// 流れ切った撤去中のラインを取り除き、消費した残量を全額返す。
    pub(crate) fn finish_removals(&mut self) {
        let stock = &mut self.conveyor_stock;
        self.lines.retain(|line| {
            let finished = line.draining && line.items.is_empty();
            if finished {
                *stock += line.cost;
            }
            !finished
        });
    }
}

#[cfg(test)]
mod tests;
