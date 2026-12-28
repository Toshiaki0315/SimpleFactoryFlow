use std::collections::HashSet;

use serde::{Deserialize, Serialize};

use super::Balance;
use super::error::{ConfigError, require, require_positive};
use super::layout::Layout;
use crate::node::{NodeId, NodeKind};

/// ステージの ID。
#[derive(Debug, Clone, PartialEq, Eq, PartialOrd, Ord, Hash, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct StageId(pub String);

/// ステージごとの目標と難しさ。
#[derive(Debug, Clone, PartialEq, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Stage {
    pub id: StageId,
    pub name: String,
    pub target_shipped: u32,
    pub max_nodes: usize,
    pub supply_weekly_factor: f64,
    /// ノードの並び方の個性。なければ、共通の並び方にする。
    #[serde(skip)]
    pub layout: Option<Layout>,
}

impl Stage {
    /// 画面に示す、ひとことの特徴。
    pub fn feature(&self) -> Option<&str> {
        self.layout.as_ref().map(|layout| layout.feature.as_str())
    }
}

/// 開始時から置かれているノード。
#[derive(Debug, Clone, PartialEq)]
pub struct InitialNode {
    pub id: NodeId,
    pub kind: NodeKind,
    pub x: f64,
    pub y: f64,
    pub max_cap: u32,
    /// 仕入れは作成の間隔、加工する工程は加工の間隔、出荷は1台のトラックが来る間隔（秒）。
    pub interval: f64,
}

/// 開始時から引かれているライン。
#[derive(Debug, Clone, PartialEq, Eq, Deserialize)]
#[serde(deny_unknown_fields)]
pub struct InitialConnection {
    pub from: NodeId,
    pub to: NodeId,
}

/// `stages.json` の内容。
#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(super) struct StagesFile {
    pub stages: Vec<Stage>,
    initial_nodes: Vec<RawNode>,
    pub initial_connections: Vec<InitialConnection>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct RawNode {
    id: NodeId,
    #[serde(rename = "type")]
    kind: NodeKind,
    x: f64,
    y: f64,
    max_cap: u32,
    spawn_interval: Option<f64>,
    process_interval: Option<f64>,
}

impl StagesFile {
    /// ステージと初期接続を検証し、初期ノードを返す。
    ///
    /// 初期接続の工程順や残量は、ラインを引くときの規則で確かめる。
    pub fn validate(
        &self,
        balance: &Balance,
        flow: &[NodeKind],
    ) -> Result<Vec<InitialNode>, ConfigError> {
        self.validate_stages()?;
        let nodes = self
            .initial_nodes
            .iter()
            .enumerate()
            .map(|(i, node)| node.validate(&format!("initialNodes[{i}]"), balance, flow))
            .collect::<Result<Vec<_>, _>>()?;

        let mut ids = HashSet::new();
        for node in &nodes {
            require(ids.insert(&node.id), "initialNodes", DUPLICATE_ID)?;
        }
        for connection in &self.initial_connections {
            for id in [&connection.from, &connection.to] {
                if !ids.contains(id) {
                    return Err(ConfigError::UnknownNode(id.clone()));
                }
            }
        }
        Ok(nodes)
    }

    fn validate_stages(&self) -> Result<(), ConfigError> {
        require(
            !self.stages.is_empty(),
            "stages",
            "1つ以上のステージが必要です",
        )?;
        let mut ids = HashSet::new();
        for (i, stage) in self.stages.iter().enumerate() {
            let field = |name: &str| format!("stages[{i}].{name}");
            require(ids.insert(&stage.id), &field("id"), DUPLICATE_ID)?;
            require_positive(&field("targetShipped"), stage.target_shipped.into())?;
            require_positive(&field("supplyWeeklyFactor"), stage.supply_weekly_factor)?;
            require(
                stage.max_nodes >= self.initial_nodes.len(),
                &field("maxNodes"),
                "初期配置のノード数以上が必要です",
            )?;
        }
        Ok(())
    }
}

const DUPLICATE_ID: &str = "ID が重複しています";

impl RawNode {
    fn validate(
        &self,
        field: &str,
        balance: &Balance,
        flow: &[NodeKind],
    ) -> Result<InitialNode, ConfigError> {
        require(flow.contains(&self.kind), field, "通らない工程です")?;
        let interval = match (self.kind, self.spawn_interval, self.process_interval) {
            (NodeKind::Supply, Some(interval), None) => interval,
            (NodeKind::Shipping, None, None) => balance.truck_interval,
            (NodeKind::Process | NodeKind::Assembly | NodeKind::Packing, None, Some(interval)) => {
                interval
            }
            _ => {
                return Err(ConfigError::Invalid {
                    field: field.to_owned(),
                    reason: "仕入れには spawnInterval だけ、加工する工程には processInterval だけが必要です。出荷には、どちらも書けません",
                });
            }
        };
        require_positive(&format!("{field} の間隔"), interval)?;
        require_positive(&format!("{field}.maxCap"), self.max_cap.into())?;
        require(
            balance.contains(self.x, self.y),
            field,
            "盤面の中の座標が必要です",
        )?;
        Ok(InitialNode {
            id: self.id.clone(),
            kind: self.kind,
            x: self.x,
            y: self.y,
            max_cap: self.max_cap,
            interval,
        })
    }
}
