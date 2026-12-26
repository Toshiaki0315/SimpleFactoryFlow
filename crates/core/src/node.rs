//! ノードの種類と ID。

use std::fmt;

use serde::Deserialize;

use crate::config::InitialNode;

/// ノードの種類。工程の順に並べる。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum NodeKind {
    Supply,
    Process,
    Packing,
    Shipping,
}

impl NodeKind {
    /// 次の工程を返す。最後の工程なら `None`。
    pub fn next(self) -> Option<Self> {
        match self {
            Self::Supply => Some(Self::Process),
            Self::Process => Some(Self::Packing),
            Self::Packing => Some(Self::Shipping),
            Self::Shipping => None,
        }
    }
}

/// ノードの ID。
#[derive(Debug, Clone, PartialEq, Eq, Hash, Deserialize)]
#[serde(transparent)]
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
}

impl From<&InitialNode> for Node {
    fn from(node: &InitialNode) -> Self {
        Self {
            id: node.id.clone(),
            kind: node.kind,
            x: node.x,
            y: node.y,
        }
    }
}

/// ノードの種類ごとに1つずつ持つ値。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Deserialize)]
#[serde(rename_all = "SCREAMING_SNAKE_CASE", deny_unknown_fields)]
pub struct PerKind<T> {
    pub supply: T,
    pub process: T,
    pub packing: T,
    pub shipping: T,
}

#[cfg(test)]
mod tests;
