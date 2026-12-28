//! 限界に挑戦。クリアのあとも同じ工場を続け、パンクするまでの出荷数を競う。

use crate::state::{Game, GameError, Phase};

impl Game {
    /// クリアしたときの状態のまま、ゲームを続ける。以後はクリアにならず、パンクするまで終わらない。
    pub fn start_challenge(&mut self) -> Result<(), GameError> {
        if self.phase != Phase::Clear {
            return Err(GameError::NotCleared);
        }
        // クリアの直前に詰まっていても、始めた途端に終わらないようにする
        for node in &mut self.nodes {
            node.overflow = 0.0;
            node.warned = false;
        }
        self.challenging = true;
        self.phase = Phase::Playing;
        Ok(())
    }

    /// 限界に挑戦しているか。パンクしたあとも `true` のまま。
    pub fn is_challenging(&self) -> bool {
        self.challenging
    }

    /// 仕入れの間隔の下限（秒）。挑戦の間は、いつかは必ずパンクする短さまで下げる。
    pub(crate) fn supply_interval_min(&self) -> f64 {
        if self.challenging {
            self.balance.challenge_supply_interval_min
        } else {
            self.balance.supply_interval_min
        }
    }
}

#[cfg(test)]
mod tests;
