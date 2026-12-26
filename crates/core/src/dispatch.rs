//! ノードからラインへの送り出し。

use crate::item::InTransit;
use crate::state::Game;
use crate::step::TICK_SECONDS;

impl Game {
    /// 各ノードから、間隔ごとに最大1個を送り出す。
    pub(crate) fn dispatch_items(&mut self) {
        let interval = self.balance.dispatch_interval;
        for node in &mut self.nodes {
            node.dispatch_timer += TICK_SECONDS;
            if node.dispatch_timer < interval {
                continue;
            }
            node.dispatch_timer -= interval;
            // 送り先の満杯の判定と、複数ラインへの振り分けは 1-4 で加える
            if let Some(line) = self.lines.iter_mut().find(|line| line.from == node.id) {
                let sent = node.output.pop_front();
                line.items.extend(sent.map(|item| InTransit {
                    item,
                    progress: 0.0,
                }));
            }
        }
    }
}
