//! ラインの接続。

use crate::node::{Node, NodeId};
use crate::state::{Game, GameError, Phase};

/// ラインの ID。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Hash)]
pub struct LineId(pub u32);

/// ノードどうしをつなぐライン。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Line {
    pub id: LineId,
    pub from: NodeId,
    pub to: NodeId,
    /// 引いたときに消費した残量。
    pub cost: u32,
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
        let id = LineId(self.next_line_id);
        self.next_line_id += 1;
        self.conveyor_stock -= cost;
        self.lines.push(Line {
            id,
            from: from.clone(),
            to: to.clone(),
            cost,
        });
        Ok(id)
    }

    fn connection_cost(&self, from: &Node, to: &Node) -> u32 {
        let distance = (to.x - from.x).hypot(to.y - from.y);
        (distance / self.balance.stock_unit_pixels).ceil().max(1.0) as u32
    }
}

#[cfg(test)]
mod tests;
