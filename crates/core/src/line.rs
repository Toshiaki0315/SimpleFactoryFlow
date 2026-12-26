//! ラインの接続。

use std::collections::VecDeque;

use crate::item::{InTransit, Item};
use crate::node::{Node, NodeId};
use crate::state::{Game, GameError, Phase};

/// ラインの ID。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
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

impl Game {
    /// 接続できるか確かめ、必要な残量を返す。
    pub fn check_connection(&self, from: &NodeId, to: &NodeId) -> Result<u32, GameError> {
        if self.phase != Phase::Playing {
            return Err(GameError::NotPlaying);
        }
        if from == to {
            return Err(GameError::SameNode);
        }
        let from_node = self.node(from)?;
        let to_node = self.node(to)?;
        if from_node.kind.next() != Some(to_node.kind) {
            return Err(GameError::WrongOrder);
        }
        if self
            .lines
            .iter()
            .any(|line| line.from == *from && line.to == *to)
        {
            return Err(GameError::AlreadyConnected);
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

    /// 送り元から送り先へラインを引く。
    pub fn connect(&mut self, from: &NodeId, to: &NodeId) -> Result<LineId, GameError> {
        let cost = self.check_connection(from, to)?;
        let length = self.node(from)?.distance_to(self.node(to)?);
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
        });
        self.reset_dispatch_order(from);
        Ok(id)
    }

    /// ラインの構成が変わったら、送り元の順番を先頭に戻す。
    fn reset_dispatch_order(&mut self, from: &NodeId) {
        for node in self.nodes.iter_mut().filter(|node| node.id == *from) {
            node.next_line = 0;
        }
    }

    fn connection_cost(&self, from: &Node, to: &Node) -> u32 {
        (from.distance_to(to) / self.balance.stock_unit_pixels)
            .ceil()
            .max(1.0) as u32
    }
}

#[cfg(test)]
mod tests;
