//! 過密ゲージと終了条件。

use crate::node::Node;
use crate::state::{Game, Phase};
use crate::step::{TICK_SECONDS, has_passed};

impl Game {
    /// 出荷数が目標に達していれば、クリアにする。
    pub(crate) fn check_clear(&mut self) {
        if self.shipped_count >= self.stage.target_shipped {
            self.phase = Phase::Clear;
        }
    }

    /// 過密ゲージを1刻み進め、満了したらゲームオーバーにする。
    pub(crate) fn update_overflow(&mut self) {
        let duration = self.balance.overflow_duration;
        let rise = TICK_SECONDS / duration;
        let fall = TICK_SECONDS * self.balance.overflow_cooldown_rate / duration;
        for node in &mut self.nodes {
            if !node.is_full() {
                node.overflow = (node.overflow - fall).max(0.0);
                continue;
            }
            node.overflow += rise;
            if has_passed(node.overflow * duration, duration) {
                node.overflow = 1.0;
                self.phase = Phase::GameOver;
                // 残りのノードは進めず、原因を1つに決める
                return;
            }
        }
    }

    /// ゲームオーバーの原因になったノード。
    pub fn overflowed_node(&self) -> Option<&Node> {
        self.nodes.iter().find(|node| node.overflow >= 1.0)
    }
}

#[cfg(test)]
mod tests;
