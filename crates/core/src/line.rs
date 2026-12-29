//! ラインの接続。

use std::collections::VecDeque;

use serde::{Deserialize, Serialize};

use crate::item::{InTransit, Item};
use crate::node::{Node, NodeId};
use crate::state::{Game, GameError, Phase};

/// ラインの ID。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct LineId(pub u32);

/// ノードどうしをつなぐライン。
#[derive(Debug, Clone, PartialEq)]
pub struct Line {
    pub id: LineId,
    pub from: NodeId,
    pub to: NodeId,
    /// 引いたときに消費した残量。
    pub cost: u32,
    /// ノードの中心間の距離（px）。
    pub length: f64,
    /// 搬送中の物資。先に送り出したものから並ぶ。
    pub items: VecDeque<InTransit>,
    /// 撤去中か。新しい物資は送らず、流れ切ったら取り除く。
    pub draining: bool,
    /// 最後に送り出したのが、ゲーム全体で何個目か。まだ送っていなければ 0。
    pub(crate) last_sent: u64,
}

impl Line {
    /// 搬送中の物資を `distance` px 進め、着いたものを取り出す。
    pub(crate) fn advance(&mut self, distance: f64) -> impl Iterator<Item = Item> {
        for moving in &mut self.items {
            moving.progress += distance / self.length;
        }
        let arrived = self.items.partition_point(|moving| moving.progress >= 1.0);
        self.items.drain(..arrived).map(|moving| moving.item)
    }
}

/// 接続できる相手。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Candidate {
    pub to: NodeId,
    /// 必要な残量。撤去を取り消す場合は 0。
    pub cost: u32,
}

impl Game {
    /// 接続できる相手と、必要な残量の一覧。
    pub fn connection_candidates(&self, from: &NodeId) -> Vec<Candidate> {
        self.nodes
            .iter()
            .filter_map(|node| {
                let cost = self.check_connection(from, &node.id).ok()?;
                Some(Candidate {
                    to: node.id.clone(),
                    cost,
                })
            })
            .collect()
    }

    /// 接続できるか確かめ、必要な残量を返す。撤去を取り消す場合は 0。
    pub fn check_connection(&self, from: &NodeId, to: &NodeId) -> Result<u32, GameError> {
        if self.phase != Phase::Playing {
            return Err(GameError::NotPlaying);
        }
        if from == to {
            return Err(GameError::SameNode);
        }
        let from_node = self.node(from)?;
        let to_node = self.node(to)?;
        if self.difficulty.next(from_node.kind) != Some(to_node.kind) {
            return Err(GameError::WrongOrder);
        }
        let existing = self
            .lines
            .iter()
            .find(|line| line.from == *from && line.to == *to);
        if let Some(line) = existing {
            // 撤去中なら、引き直すと撤去を取り消す。接続数も残量も変わらない
            return if line.draining {
                Ok(0)
            } else {
                Err(GameError::AlreadyConnected)
            };
        }
        if self.lines.len() >= self.max_connections as usize {
            return Err(GameError::TooManyLines);
        }
        let required = self.connection_cost(from_node, to_node);
        if self.conveyor_stock < required {
            return Err(GameError::NotEnoughStock { required });
        }
        Ok(required)
    }

    /// 送り元から送り先へラインを引く。撤去中の区間なら、撤去を取り消す。
    pub fn connect(&mut self, from: &NodeId, to: &NodeId) -> Result<LineId, GameError> {
        let cost = self.check_connection(from, to)?;
        let length = self.node(from)?.distance_to(self.node(to)?);
        self.reset_dispatch_order(from);
        self.watch_relief(from);
        let removing = self
            .lines
            .iter_mut()
            .find(|line| line.from == *from && line.to == *to);
        if let Some(line) = removing {
            line.draining = false;
            return Ok(line.id);
        }
        let id = LineId(self.next_line_id);
        self.next_line_id += 1;
        self.conveyor_stock -= cost;
        self.lines.push(Line {
            id,
            from: from.clone(),
            to: to.clone(),
            cost,
            length,
            items: VecDeque::new(),
            draining: false,
            last_sent: 0,
        });
        Ok(id)
    }

    /// ラインの構成が変わったら、送り元の順番を先頭に戻す。
    pub(crate) fn reset_dispatch_order(&mut self, from: &NodeId) {
        for node in self.nodes.iter_mut().filter(|node| node.id == *from) {
            node.next_line = 0;
        }
    }

    /// 線1本の平均の残量。今あるノードのうち、工程の順につなげる組をすべて平均する。
    ///
    /// 残量の目安に使う。引いたラインや残量では変わらず、ノードが増えたときと、残量の割引が付いたときだけ変わる。
    pub fn average_line_cost(&self) -> Option<f64> {
        let costs: Vec<u32> = self
            .nodes
            .iter()
            .flat_map(|from| {
                let next = self.difficulty.next(from.kind);
                let followers = self.nodes.iter().filter(move |to| Some(to.kind) == next);
                followers.map(|to| self.connection_cost(from, to))
            })
            .collect();
        (!costs.is_empty()).then(|| f64::from(costs.iter().sum::<u32>()) / costs.len() as f64)
    }

    fn connection_cost(&self, from: &Node, to: &Node) -> u32 {
        self.cost_of(from.distance_to(to))
    }

    /// 長さ `length` px のラインに使う残量。カイゼンの割引を含める。
    fn cost_of(&self, length: f64) -> u32 {
        (length / self.balance.stock_unit_pixels * self.line_cost)
            .ceil()
            .max(1.0) as u32
    }

    /// 今あるライン（撤去中を含む）の残量を今の割引で計算し直し、差額を返す。
    ///
    /// 返さないと、古いラインを引き直すだけで得をする。
    pub(crate) fn reprice_lines(&mut self) {
        let costs: Vec<u32> = self
            .lines
            .iter()
            .map(|line| self.cost_of(line.length))
            .collect();
        for (line, cost) in self.lines.iter_mut().zip(costs) {
            self.conveyor_stock += line.cost;
            self.conveyor_stock -= cost;
            line.cost = cost;
        }
    }
}

#[cfg(test)]
mod tests;
