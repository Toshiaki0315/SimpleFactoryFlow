//! ノードの出現。

use serde::Serialize;

use crate::config::InitialNode;
use crate::node::{Node, NodeId, NodeKind};
use crate::state::Game;
use crate::step::{TICK_SECONDS, has_passed};

/// 予告している、次に出るノード。
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Upcoming {
    pub kind: NodeKind,
    /// 中心の位置（px）。
    pub x: f64,
    pub y: f64,
}

/// 次の回に出すノードの、決まり具合。
#[derive(Debug, Clone, PartialEq)]
pub(crate) enum NextSpawn {
    /// 予告する時刻になっていない。
    Undecided,
    /// 決めて、予告している。
    Announced(Upcoming),
    /// 上限数に達しているか、置く場所がなかったので、見送る。
    Skipped,
}

impl Game {
    /// 予告している、次に出るノード。
    pub fn upcoming(&self) -> Option<&Upcoming> {
        match &self.next_spawn {
            NextSpawn::Announced(upcoming) => Some(upcoming),
            NextSpawn::Undecided | NextSpawn::Skipped => None,
        }
    }

    /// 出現までの時間を1刻み進める。予告の時刻に次のノードを決め、出る時刻に、決めたとおりに出す。
    pub(crate) fn advance_spawn(&mut self) {
        self.spawn_timer -= TICK_SECONDS;
        let lead = self.balance.spawn_preview_seconds;
        if self.next_spawn == NextSpawn::Undecided && has_passed(lead - self.spawn_timer, 0.0) {
            // 置けなければ見送る。次の回には乱数が進んでいるので、別の結果になる
            self.next_spawn = self
                .draw_upcoming()
                .map_or(NextSpawn::Skipped, NextSpawn::Announced);
        }
        if !has_passed(-self.spawn_timer, 0.0) {
            return;
        }
        let balance = &self.balance;
        let reduction = f64::from(self.week - 1) * balance.node_spawn_weekly_reduction;
        self.spawn_timer +=
            (balance.node_spawn_interval_seconds - reduction).max(balance.node_spawn_interval_min);
        let node = self.upcoming().and_then(|next| self.build_node(next));
        self.next_spawn = NextSpawn::Undecided;
        if let Some(node) = node {
            self.nodes.push(node);
            self.has_spawned = true;
        }
    }

    /// 次に出すノードの種類と位置を決める。上限数に達しているか、置く場所がなければ `None`。
    fn draw_upcoming(&mut self) -> Option<Upcoming> {
        if self.nodes.len() >= self.stage.max_nodes {
            return None;
        }
        let kind = self.draw_kind()?;
        let (x, y) = self.draw_position(kind)?;
        Some(Upcoming { kind, x, y })
    }

    /// 予告したノードを作る。予告のあとに週やカイゼンが変わるため、間隔と上限は今の値にする。
    fn build_node(&self, &Upcoming { kind, x, y }: &Upcoming) -> Option<Node> {
        let id = self.unused_id()?;
        let balance = &self.balance;
        let max_cap = match kind {
            NodeKind::Shipping => balance.shipping_max_cap,
            _ => balance.default_max_cap,
        };
        let interval = match kind {
            NodeKind::Supply => {
                let factor = self.stage.supply_weekly_factor;
                (balance.spawn_supply_interval * factor.powf(f64::from(self.week - 1)))
                    .max(self.supply_interval_min())
            }
            NodeKind::Process => balance.spawn_process_interval,
            NodeKind::Assembly => balance.spawn_assembly_interval?,
            NodeKind::Packing => balance.spawn_packing_interval,
            NodeKind::Shipping => balance.truck_interval,
        };
        Some(Node::from(&InitialNode {
            id,
            kind,
            x,
            y,
            max_cap: max_cap + self.bonus_cap,
            interval,
        }))
    }

    /// 次に出す種類を決める。最初は仕入れにし、以後は能力の足りない工程を優先して、足りていれば抽選する。
    fn draw_kind(&mut self) -> Option<NodeKind> {
        // 仕入れが一度も出ないと、放置してもクリアできることがある
        if !self.has_spawned {
            return Some(NodeKind::Supply);
        }
        if let Some(kind) = self.lacking_kind() {
            return Some(kind);
        }
        let after_supply = self.nodes.last().map(|node| node.kind) == Some(NodeKind::Supply);
        let candidates: Vec<_> = self
            .balance
            .spawn_weights
            .iter()
            .filter(|&(&kind, _)| !(after_supply && kind == NodeKind::Supply))
            .map(|(&kind, &weight)| (kind, weight as usize))
            .collect();
        let mut roll = self
            .rng
            .below(candidates.iter().map(|(_, weight)| weight).sum());
        candidates
            .into_iter()
            .find(|&(_, weight)| {
                let chosen = roll < weight;
                roll = roll.saturating_sub(weight);
                chosen
            })
            .map(|(kind, _)| kind)
    }

    /// 能力が仕入れの量に対して足りない後工程のうち、最も足りないもの。
    fn lacking_kind(&self) -> Option<NodeKind> {
        let needed = self.capacity(NodeKind::Supply) * self.balance.spawn_min_capacity_ratio;
        self.difficulty
            .flow()
            .iter()
            .filter(|&&kind| kind != NodeKind::Supply)
            .map(|&kind| (kind, self.capacity(kind)))
            .filter(|&(_, capacity)| capacity < needed)
            .min_by(|(_, a), (_, b)| a.total_cmp(b))
            .map(|(kind, _)| kind)
    }

    /// その種類のノード全体が、1秒にこなす数。
    fn capacity(&self, kind: NodeKind) -> f64 {
        let batch = match kind {
            NodeKind::Shipping => {
                f64::from(self.balance.truck_capacity) * self.balance.truck_load_ratio
            }
            _ => 1.0,
        };
        self.nodes
            .iter()
            .filter(|node| node.kind == kind)
            .map(|node| batch * self.work_speed.get(kind) / node.interval)
            .sum()
    }

    /// 既存のノードから離れた場所を探す。重ならない場所を優先し、離れた場所もなければ `None`。
    fn draw_position(&mut self, kind: NodeKind) -> Option<(f64, f64)> {
        let area = *self.balance.spawn_areas.get(&kind)?;
        let gap = self.balance.spawn_min_distance;
        let mut fallback = None;
        for _ in 0..self.balance.spawn_max_attempts {
            let x = area.min_x + self.rng.unit() * (area.max_x - area.min_x);
            let y = area.min_y + self.rng.unit() * (area.max_y - area.min_y);
            if self.nodes.iter().any(|node| node.distance_from(x, y) < gap) {
                continue;
            }
            if self.is_open(x, y) {
                return Some((x, y));
            }
            fallback = fallback.or(Some((x, y)));
        }
        fallback
    }

    /// 既存のノードの見た目とも、ラインとも重ならない場所か。
    fn is_open(&self, x: f64, y: f64) -> bool {
        let parts = &self.balance.node_footprint;
        let covered = self.nodes.iter().any(|node| {
            let (dx, dy) = (x - node.x, y - node.y);
            parts
                .iter()
                .any(|old| parts.iter().any(|new| old.overlaps(new, dx, dy)))
        });
        let clearance = self.balance.spawn_line_clearance;
        !covered
            && self
                .lines
                .iter()
                .all(|line| match (self.node(&line.from), self.node(&line.to)) {
                    (Ok(from), Ok(to)) => distance_to_segment(x, y, from, to) >= clearance,
                    _ => true,
                })
    }

    /// まだ使っていない ID。
    fn unused_id(&self) -> Option<NodeId> {
        (self.nodes.len() + 1..)
            .map(|number| NodeId(format!("n{number}")))
            .find(|id| self.node(id).is_err())
    }
}

/// 座標から、2つのノードの中心を結ぶ線分までの距離（px）。
fn distance_to_segment(x: f64, y: f64, from: &Node, to: &Node) -> f64 {
    let (dx, dy) = (to.x - from.x, to.y - from.y);
    let along = ((x - from.x) * dx + (y - from.y) * dy) / (dx * dx + dy * dy);
    let ratio = along.clamp(0.0, 1.0);
    (from.x + dx * ratio - x).hypot(from.y + dy * ratio - y)
}

#[cfg(test)]
mod tests;
