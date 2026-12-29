//! ノードの種類と ID。

use std::collections::VecDeque;
use std::fmt;

use serde::{Deserialize, Serialize};

use crate::config::InitialNode;
use crate::item::{Item, ItemKind};
use crate::relief::ReliefWatch;

/// ノードの種類。工程の順に並べる。
#[derive(Debug, Clone, Copy, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum NodeKind {
    Supply,
    Process,
    /// 難だけにある、生産の2段階目。
    Assembly,
    Packing,
    Shipping,
}

impl NodeKind {
    /// 工程の順に並べた全種類。
    pub const ALL: [Self; 5] = [
        Self::Supply,
        Self::Process,
        Self::Assembly,
        Self::Packing,
        Self::Shipping,
    ];

    /// この工程が作る物資。出荷は何も作らない。
    pub fn product(self) -> Option<ItemKind> {
        match self {
            Self::Supply => Some(ItemKind::Raw),
            Self::Process => Some(ItemKind::Processed),
            Self::Assembly => Some(ItemKind::Assembled),
            Self::Packing => Some(ItemKind::Packed),
            Self::Shipping => None,
        }
    }
}

/// ノードの ID。
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct NodeId(pub String);

impl fmt::Display for NodeId {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.0)
    }
}

/// 盤面に置かれたノード。
#[derive(Debug, Clone, PartialEq)]
pub struct Node {
    pub id: NodeId,
    pub kind: NodeKind,
    pub x: f64,
    pub y: f64,
    /// 保管数の上限。
    pub max_cap: u32,
    /// 仕入れは1個あたりの納品の間隔、加工する工程は加工の間隔、出荷は1台のトラックが来る間隔（秒）。
    pub interval: f64,
    /// 加工を待つ物資。先頭が加工中。
    pub input: VecDeque<Item>,
    /// 送り出しを待つ物資。
    pub output: VecDeque<Item>,
    /// 過密ゲージ。1 で満了する。
    pub overflow: f64,
    /// 過密を警告しているか。
    pub warned: bool,
    /// 出荷した数。
    pub shipped: u32,
    /// トラックが来た回数。
    pub visits: u32,
    /// 最後に来たトラックが、仕入れでは下ろした数、出荷では積んだ数。
    pub moved: u32,
    /// 引いたラインが効いて、滞留が減った回数。
    pub relieved: u32,
    pub(crate) relief: Option<ReliefWatch>,
    pub(crate) work_timer: f64,
    pub(crate) dispatch_timer: f64,
    /// 次に送る順番。このノードから出るラインを、接続した順に数えた位置。
    pub(crate) next_line: usize,
}

impl Node {
    /// 保管数（入力待ちと出力待ちの合計）。
    pub fn stored(&self) -> usize {
        self.input.len() + self.output.len()
    }

    /// 保管数が上限に達しているか。
    pub(crate) fn is_full(&self) -> bool {
        self.stored() >= self.max_cap as usize
    }

    /// 中心間の距離（px）。
    pub(crate) fn distance_to(&self, other: &Self) -> f64 {
        self.distance_from(other.x, other.y)
    }

    /// 座標から中心までの距離（px）。
    pub(crate) fn distance_from(&self, x: f64, y: f64) -> f64 {
        (self.x - x).hypot(self.y - y)
    }
}

impl From<&InitialNode> for Node {
    fn from(node: &InitialNode) -> Self {
        Self {
            id: node.id.clone(),
            kind: node.kind,
            x: node.x,
            y: node.y,
            max_cap: node.max_cap,
            interval: node.interval,
            input: VecDeque::new(),
            output: VecDeque::new(),
            overflow: 0.0,
            warned: false,
            shipped: 0,
            visits: 0,
            moved: 0,
            relieved: 0,
            relief: None,
            work_timer: 0.0,
            dispatch_timer: 0.0,
            next_line: 0,
        }
    }
}

/// ノードの種類ごとに1つずつ持つ値。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct PerKind<T> {
    pub supply: T,
    pub process: T,
    pub assembly: T,
    pub packing: T,
    pub shipping: T,
}

impl<T> PerKind<T> {
    pub(crate) fn get(&self, kind: NodeKind) -> &T {
        match kind {
            NodeKind::Supply => &self.supply,
            NodeKind::Process => &self.process,
            NodeKind::Assembly => &self.assembly,
            NodeKind::Packing => &self.packing,
            NodeKind::Shipping => &self.shipping,
        }
    }

    pub(crate) fn get_mut(&mut self, kind: NodeKind) -> &mut T {
        match kind {
            NodeKind::Supply => &mut self.supply,
            NodeKind::Process => &mut self.process,
            NodeKind::Assembly => &mut self.assembly,
            NodeKind::Packing => &mut self.packing,
            NodeKind::Shipping => &mut self.shipping,
        }
    }
}

#[cfg(test)]
mod tests;
