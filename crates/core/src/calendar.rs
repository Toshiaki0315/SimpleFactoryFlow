//! 日・週の進行。

use crate::node::NodeKind;
use crate::state::{Game, Phase};
use crate::step::{TICK_SECONDS, has_passed};

impl Game {
    /// 何週目か。1 から始まる。
    pub fn week(&self) -> u32 {
        self.week
    }

    /// 週の何日目か。1 から始まる。
    pub fn day(&self) -> u32 {
        self.day
    }

    /// 今の日が、どこまで進んだか。0 から 1。週末は、最終日が終わったところなので 1。
    pub fn day_progress(&self) -> f64 {
        if self.phase == Phase::Upgrade {
            return 1.0;
        }
        (self.day_timer / self.balance.day_seconds).clamp(0.0, 1.0)
    }

    /// 日付を1刻み進め、週が終わったら週末カイゼンに入る。
    pub(crate) fn advance_day(&mut self) {
        self.day_timer += TICK_SECONDS;
        if !has_passed(self.day_timer, self.balance.day_seconds) {
            return;
        }
        self.day_timer -= self.balance.day_seconds;
        if self.day < self.balance.days_per_week {
            self.day += 1;
        } else {
            self.phase = Phase::Upgrade;
            self.draw_offers();
        }
    }

    /// 次の週を始める。残量と接続数の上限を支給し、すべての仕入れを速くする。
    pub(crate) fn start_next_week(&mut self) {
        self.phase = Phase::Playing;
        self.week += 1;
        self.day = 1;
        self.conveyor_stock += self.balance.weekly_conveyor_stock;
        self.max_connections += self.balance.weekly_max_connections;
        let shortest = self.supply_interval_min();
        let supplies = self.nodes.iter_mut().filter(|n| n.kind == NodeKind::Supply);
        for node in supplies {
            node.interval = (node.interval * self.stage.supply_weekly_factor).max(shortest);
        }
    }
}

#[cfg(test)]
mod tests;
