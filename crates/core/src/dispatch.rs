//! ノードからラインへの送り出し。複数のラインへは交互に振り分ける。

use crate::item::InTransit;
use crate::line::Line;
use crate::state::Game;
use crate::step::TICK_SECONDS;

impl Game {
    /// 各ノードから、間隔ごとに最大1個を送り出す。
    pub(crate) fn dispatch_items(&mut self) {
        let interval = self.balance.dispatch_interval;
        for index in 0..self.nodes.len() {
            let node = &mut self.nodes[index];
            node.dispatch_timer += TICK_SECONDS;
            if node.dispatch_timer >= interval {
                node.dispatch_timer -= interval;
                self.dispatch_from(index);
            }
        }
    }

    /// 撤去中のラインを除き、順番のラインから1周して、送り先に空きがある最初のラインへ1個送る。
    fn dispatch_from(&mut self, index: usize) {
        let node = &self.nodes[index];
        let outgoing: Vec<usize> = (0..self.lines.len())
            .filter(|&line| self.lines[line].from == node.id && !self.lines[line].draining)
            .collect();
        let turn = (0..outgoing.len())
            .map(|skipped| (node.next_line + skipped) % outgoing.len())
            .find(|&turn| self.has_room(&self.lines[outgoing[turn]]));
        // すべて満杯なら、順番も進めずに待つ
        let Some(turn) = turn else { return };

        let node = &mut self.nodes[index];
        if let Some(item) = node.output.pop_front() {
            node.next_line = (turn + 1) % outgoing.len();
            self.lines[outgoing[turn]].items.push_back(InTransit {
                item,
                progress: 0.0,
            });
        }
    }

    /// 送り先の「保管数＋そこへ搬送中の数」が上限未満か。撤去中のラインで搬送中の物資も数える。
    fn has_room(&self, line: &Line) -> bool {
        let in_transit: usize = self
            .lines
            .iter()
            .filter(|other| other.to == line.to)
            .map(|other| other.items.len())
            .sum();
        self.node(&line.to)
            .is_ok_and(|node| node.stored() + in_transit < node.max_cap as usize)
    }
}

#[cfg(test)]
mod tests;
