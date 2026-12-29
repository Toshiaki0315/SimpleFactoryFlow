//! ノードからラインへの送り出し。分岐では交互に振り分け、合流では交互に入れる。

use crate::item::InTransit;
use crate::line::Line;
use crate::node::Node;
use crate::state::Game;
use crate::step::{TICK_SECONDS, has_passed};

impl Game {
    /// 各ノードから、間隔ごとに最大1個を送り出す。
    pub(crate) fn dispatch_items(&mut self) {
        let interval = self.balance.dispatch_interval;
        for index in 0..self.nodes.len() {
            let node = &mut self.nodes[index];
            node.dispatch_timer += TICK_SECONDS;
            if has_passed(node.dispatch_timer, interval) {
                node.dispatch_timer -= interval;
                self.dispatch_from(index);
            }
        }
    }

    /// 順番のラインから1周して、送れる最初のラインへ1個送る。
    fn dispatch_from(&mut self, index: usize) {
        let outgoing = self.outgoing(&self.nodes[index]);
        // どこへも送れなければ、順番も進めずに待つ
        let Some(turn) = self.open_turn(&self.nodes[index], &outgoing) else {
            return;
        };

        let node = &mut self.nodes[index];
        if let Some(item) = node.output.pop_front() {
            node.next_line = (turn + 1) % outgoing.len();
            self.sent_count += 1;
            let line = &mut self.lines[outgoing[turn]];
            line.last_sent = self.sent_count;
            line.items.push_back(InTransit {
                item,
                progress: 0.0,
            });
        }
    }

    /// 次に物資が流れるライン。どこへも送れなければ、順番のラインを返す。
    pub(crate) fn next_line(&self, node: &Node) -> Option<&Line> {
        let outgoing = self.outgoing(node);
        let turn = self.open_turn(node, &outgoing).unwrap_or(node.next_line);
        outgoing.get(turn).map(|&line| &self.lines[line])
    }

    /// 送り出しを待つ物資があるのに、出口のラインがないか。
    pub(crate) fn is_stranded(&self, node: &Node) -> bool {
        !node.output.is_empty() && self.outgoing(node).is_empty()
    }

    /// ノードから出るラインの位置。接続した順に並び、撤去中のものは含まない。
    fn outgoing(&self, node: &Node) -> Vec<usize> {
        (0..self.lines.len())
            .filter(|&line| self.lines[line].from == node.id && !self.lines[line].draining)
            .collect()
    }

    /// 順番のラインから1周して、送れる最初のラインの順番を返す。
    fn open_turn(&self, node: &Node, outgoing: &[usize]) -> Option<usize> {
        (0..outgoing.len())
            .map(|skipped| (node.next_line + skipped) % outgoing.len())
            .find(|&turn| self.can_send(&self.lines[outgoing[turn]]))
    }

    /// 送り先に、このラインから入れる空きがあるか。
    ///
    /// 空きは、上限から「保管数＋そこへ搬送中の数」を引いた数。撤去中のラインで搬送中の物資も数える。
    /// 合流では、先に入れるラインの分を残しておく。残さないと、どのノードも同じ間隔で送り出すので、
    /// 空いた直後に送り出す側だけが送り続ける。
    fn can_send(&self, line: &Line) -> bool {
        let merging = || self.lines.iter().filter(|other| other.to == line.to);
        let in_transit: usize = merging().map(|other| other.items.len()).sum();
        let ahead = merging()
            .filter(|other| other.merge_order() < line.merge_order() && self.is_waiting(other))
            .count();
        self.node(&line.to)
            .is_ok_and(|node| node.stored() + in_transit + ahead < node.max_cap as usize)
    }

    /// 送り元に、このラインへ送り出せる物資があるか。
    fn is_waiting(&self, line: &Line) -> bool {
        !line.draining
            && self
                .node(&line.from)
                .is_ok_and(|node| !node.output.is_empty())
    }
}

impl Line {
    /// 合流で入れる順番。小さいほど先で、最後に送ってから長いもの、先に接続したものの順になる。
    fn merge_order(&self) -> (u64, u32) {
        (self.last_sent, self.id.0)
    }
}

#[cfg(test)]
mod tests;
