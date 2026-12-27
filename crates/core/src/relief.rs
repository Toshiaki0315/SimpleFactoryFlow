//! 引いたラインの効果。送り元の滞留が減ったかを見る。
//!
//! 画面が手応えを示すための記録で、進行には影響しない。

use crate::node::NodeId;
use crate::state::Game;
use crate::step::{TICK_SECONDS, has_passed};

/// 引いたラインの効果を見ている途中の様子。
#[derive(Debug, Clone, Copy, PartialEq)]
pub(crate) struct ReliefWatch {
    /// 引いたときの保管数。
    stored: usize,
    /// 引いてからの時間（秒）。
    elapsed: f64,
}

impl Game {
    /// ラインを引いた送り元の滞留を、見始める。たまっていなければ何もしない。
    pub(crate) fn watch_relief(&mut self, from: &NodeId) {
        let min = self.balance.relief_min_stored as usize;
        for node in self.nodes.iter_mut().filter(|node| node.id == *from) {
            let stored = node.stored();
            if stored >= min {
                node.relief = Some(ReliefWatch {
                    stored,
                    elapsed: 0.0,
                });
            }
        }
    }

    /// 見ている滞留を1刻み進め、規定の割合まで減っていれば、効いた回数に数える。
    pub(crate) fn update_relief(&mut self) {
        for node in &mut self.nodes {
            let Some(mut watch) = node.relief.take() else {
                continue;
            };
            watch.elapsed += TICK_SECONDS;
            if node.stored() as f64 <= watch.stored as f64 * self.balance.relief_ratio {
                node.relieved += 1;
            } else if !has_passed(watch.elapsed, self.balance.relief_seconds) {
                node.relief = Some(watch);
            }
        }
    }
}

#[cfg(test)]
mod tests;
