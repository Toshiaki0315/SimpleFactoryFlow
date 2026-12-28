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
            if node.kind == NodeKind::Supply {
                if node.supply(ItemId(self.next_item_id), speed) {
                    self.next_item_id += 1;
                }
            } else if node.process(speed) {
                self.shipped_count += 1;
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

    /// 加工か出荷を1刻み進める。物資を出荷したら `true` を返す。
    fn process(&mut self, speed: f64) -> bool {
        if self.input.is_empty() {
            self.work_timer = 0.0;
            return false;
        }
        if !self.finish_work(speed) {
            return false;
        }
        let done = self.input.pop_front();
        match self.kind.product() {
            Some(kind) => {
                self.output.extend(done.map(|item| Item { kind, ..item }));
                false
            }
            None => {
                self.shipped += 1;
                self.emptied += u32::from(self.input.is_empty());
                true
            }
        }
    }

    /// 最後の1個を出荷する作業の進み具合。出荷しても保管数が 0 にならなければ `None`。
    pub(crate) fn last_shipment(&self, speed: f64) -> Option<f64> {
        let last = self.kind == NodeKind::Shipping && self.input.len() == 1;
        last.then_some(self.work_timer * speed / self.interval)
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
