//! ステージの個性。共通の値と違うところだけを持つ。

use std::collections::BTreeMap;

use serde::Deserialize;

use super::balance::{Area, Balance};
use super::error::{ConfigError, require};
use super::stages::InitialNode;
use crate::node::{NodeId, NodeKind};

/// ステージごとに変える、ノードの並び方。書いていないノードと工程は、共通の値のままにする。
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Layout {
    /// 画面に示す、ひとことの特徴。
    pub feature: String,
    /// 最初にあるノードの中心の位置。
    #[serde(default)]
    initial_positions: BTreeMap<NodeId, Position>,
    /// 新しいノードを出す範囲。
    #[serde(default)]
    spawn_areas: BTreeMap<NodeKind, Area>,
    /// 新しいノードの抽選の重み。
    #[serde(default)]
    spawn_weights: BTreeMap<NodeKind, u32>,
}

/// 盤面の上の位置（px）。
#[derive(Debug, Clone, Copy, PartialEq, Deserialize)]
#[serde(deny_unknown_fields)]
struct Position {
    x: f64,
    y: f64,
}

impl Layout {
    /// 共通の値に、このステージの値を重ねる。
    pub(crate) fn apply(&self, balance: &mut Balance, nodes: &mut [InitialNode]) {
        balance.spawn_areas.extend(&self.spawn_areas);
        balance.spawn_weights.extend(&self.spawn_weights);
        for node in nodes {
            if let Some(&Position { x, y }) = self.initial_positions.get(&node.id) {
                (node.x, node.y) = (x, y);
            }
        }
    }

    /// 重ねた結果も、共通の値と同じ条件を満たすことを確かめる。`balance` と `nodes` は共通の値。
    pub(super) fn validate(
        &self,
        balance: &Balance,
        nodes: &[InitialNode],
        flow: &[NodeKind],
    ) -> Result<(), ConfigError> {
        require(!self.feature.is_empty(), "feature", "特徴の説明が必要です")?;
        for (id, position) in &self.initial_positions {
            let field = format!("initialPositions.{}", id.0);
            let known = nodes.iter().any(|node| node.id == *id);
            require(known, &field, "存在しないノードです")?;
            require(
                balance.contains(position.x, position.y),
                &field,
                "盤面の中の座標が必要です",
            )?;
        }
        let mut balance = balance.clone();
        self.apply(&mut balance, &mut []);
        balance.validate(flow)
    }
}
