//! 週末カイゼン。

use serde::{Deserialize, Serialize};

use crate::node::NodeKind;
use crate::state::{Game, GameError, Phase};

/// 週末カイゼンの種類。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "snake_case")]
pub enum Upgrade {
    /// コンベア増強。
    ConveyorStock,
    /// 高速コンベア。
    ExpressBelt,
    /// 工程スピードUP。
    ProcessBoost,
    /// 一時保管バッファ増設。
    BufferExpand,
    /// 追加出荷トラック。
    ExtraTruck,
}

/// 抽選で提示する種類。コンベア増強は抽選せず、常に提示する。
const DRAWN: [Upgrade; 4] = [
    Upgrade::ExpressBelt,
    Upgrade::ProcessBoost,
    Upgrade::BufferExpand,
    Upgrade::ExtraTruck,
];
/// 工程スピードUPで速くなる工程。
pub(crate) const BOOSTED: [NodeKind; 3] =
    [NodeKind::Process, NodeKind::Assembly, NodeKind::Packing];
/// 抽選で提示する数。
const DRAWN_COUNT: usize = 2;

impl Game {
    /// 週末に提示しているカイゼン。プレイ中は空。
    pub fn offers(&self) -> &[Upgrade] {
        &self.offers
    }

    /// 提示されたカイゼンを1つ選び、次の週を始める。
    pub fn choose_upgrade(&mut self, upgrade: Upgrade) -> Result<(), GameError> {
        if self.phase != Phase::Upgrade {
            return Err(GameError::NotUpgrading);
        }
        if !self.offers.contains(&upgrade) {
            return Err(GameError::NotOffered);
        }
        self.offers.clear();
        self.apply_upgrade(upgrade);
        self.start_next_week();
        Ok(())
    }

    /// 週末に提示するカイゼンを決める。
    pub(crate) fn draw_offers(&mut self) {
        let mut pool = DRAWN.to_vec();
        self.offers = vec![Upgrade::ConveyorStock];
        for _ in 0..DRAWN_COUNT {
            let index = self.rng.below(pool.len());
            self.offers.push(pool.swap_remove(index));
        }
    }

    /// カイゼンの効果を加える。同じ種類を選ぶたびに重ねて効く。
    fn apply_upgrade(&mut self, upgrade: Upgrade) {
        let balance = &self.balance;
        match upgrade {
            Upgrade::ConveyorStock => self.conveyor_stock += balance.upgrade_conveyor_stock,
            Upgrade::ExpressBelt => {
                self.belt_speed *= balance.upgrade_belt_speed_multiplier;
                self.line_cost *= balance.upgrade_line_cost_multiplier;
                self.reprice_lines();
            }
            Upgrade::ProcessBoost => {
                for kind in BOOSTED {
                    *self.work_speed.get_mut(kind) *= balance.upgrade_process_speed_multiplier;
                }
            }
            Upgrade::BufferExpand => {
                self.bonus_cap += balance.upgrade_max_cap;
                for node in &mut self.nodes {
                    node.max_cap += balance.upgrade_max_cap;
                }
            }
            Upgrade::ExtraTruck => {
                self.work_speed.shipping += f64::from(balance.upgrade_trucks);
            }
        }
    }
}

#[cfg(test)]
mod tests;
