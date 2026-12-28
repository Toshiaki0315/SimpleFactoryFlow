//! 1刻み分の進行。

use crate::item::{Item, ItemId};
use crate::node::{Node, NodeKind};
use crate::state::{Game, Phase};

/// 1刻みの長さ（秒）。再生速度を変えても、この長さは変えない。
pub const TICK_SECONDS: f64 = 1.0 / 30.0;
/// 刻みを足し合わせた時間に含まれうる、小数の誤差（秒）。1刻みより十分に短い。
const TIME_ERROR: f64 = 1e-6;

/// 刻みを足し合わせた時間 `elapsed` が、`duration` に達したか。小数の誤差で1刻み遅れないようにする。
pub(crate) fn has_passed(elapsed: f64, duration: f64) -> bool {
    elapsed > duration - TIME_ERROR
}

impl Game {
    /// ゲームを1刻み進める。
    pub fn step(&mut self) {
        if self.phase == Phase::Playing {
            self.ticks += 1;
            self.advance_day();
        }
        // 週末になった刻みでは、日付のほかは何も進めない
        if self.phase != Phase::Playing {
            return;
        }
        self.advance_spawn();
        self.move_items();
        self.finish_removals();
        self.work_nodes();
        self.check_clear();
        // 時間が止まるので、送り出しも過密ゲージも進めない
        if self.phase != Phase::Playing {
            return;
        }
        self.dispatch_items();
        self.update_relief();
        self.update_overflow();
    }

    /// 搬送の速さ（px/秒）。カイゼンの倍率を含める。
    pub(crate) fn transport_speed(&self) -> f64 {
        self.balance.base_belt_speed * self.belt_speed
    }

    /// 搬送中の物資を進め、着いたものを送り先に渡す。
    fn move_items(&mut self) {
        let distance = self.transport_speed() * TICK_SECONDS;
        for node in &mut self.nodes {
            for line in self.lines.iter_mut().filter(|line| line.to == node.id) {
                node.input.extend(line.advance(distance));
            }
        }
    }

    /// 各ノードの生成・加工・出荷を進める。
    fn work_nodes(&mut self) {
        for node in &mut self.nodes {
            let speed = *self.work_speed.get(node.kind);
            match node.kind {
                NodeKind::Supply => {
                    if node.supply(ItemId(self.next_item_id), speed) {
                        self.next_item_id += 1;
                    }
                }
                NodeKind::Process | NodeKind::Assembly | NodeKind::Packing => node.process(speed),
                NodeKind::Shipping => {
                    self.shipped_count += node.ship(self.balance.truck_capacity, speed);
                }
            }
        }
    }
}

impl Node {
    /// 仕入れを1刻み進める。`id` の原材料を作ったら `true` を返す。
    fn supply(&mut self, id: ItemId, speed: f64) -> bool {
        // 上限の間は作成タイマーも止める
        if self.is_full() || !self.finish_work(speed) {
            return false;
        }
        let made = self.kind.product().map(|kind| Item { id, kind });
        self.output.extend(made);
        true
    }

    /// 加工を1刻み進める。
    fn process(&mut self, speed: f64) {
        if self.input.is_empty() {
            self.work_timer = 0.0;
            return;
        }
        if !self.finish_work(speed) {
            return;
        }
        let made = self.input.pop_front().zip(self.kind.product());
        self.output
            .extend(made.map(|(item, kind)| Item { kind, ..item }));
    }

    /// 出荷を1刻み進める。トラックが来たら、`capacity` 個まで積み、積んだ数を返す。
    ///
    /// トラックは時間どおりに動くので、箱がない間も時間を進める。
    fn ship(&mut self, capacity: u32, trucks: f64) -> u32 {
        if !self.finish_work(trucks) {
            return 0;
        }
        self.pickups += 1;
        self.loaded = 0;
        while self.loaded < capacity && self.input.pop_front().is_some() {
            self.loaded += 1;
        }
        self.shipped += self.loaded;
        self.loaded
    }

    /// トラックが次に来るまでの時間（秒）。
    pub(crate) fn truck_wait(&self, trucks: f64) -> f64 {
        (self.interval / trucks - self.work_timer).max(0.0)
    }

    /// 作業の時間を1刻み進め、1個分が終わったら `true` を返す。
    fn finish_work(&mut self, speed: f64) -> bool {
        let interval = self.interval / speed;
        self.work_timer += TICK_SECONDS;
        if !has_passed(self.work_timer, interval) {
            return false;
        }
        self.work_timer -= interval;
        true
    }
}

#[cfg(test)]
mod tests;
