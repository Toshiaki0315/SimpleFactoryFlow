//! ゲームの状態。

use serde::Serialize;

use crate::config::{Balance, GameConfig, Stage, StageId};
use crate::difficulty::Difficulty;
use crate::line::Line;
use crate::node::{Node, NodeId, PerKind};
use crate::rng::Rng;
use crate::spawn::NextSpawn;
use crate::upgrade::Upgrade;

/// ゲームの進行状態。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "SCREAMING_SNAKE_CASE")]
pub enum Phase {
    Playing,
    /// 週末カイゼンの選択中。
    Upgrade,
    Clear,
    #[serde(rename = "GAMEOVER")]
    GameOver,
}

/// 操作を受け付けない理由。画面の文言は TypeScript 側で決める。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum GameError {
    UnknownStage,
    /// プレイ中ではない。
    NotPlaying,
    /// 週末カイゼンの選択中ではない。
    NotUpgrading,
    /// クリアしたところではない。
    NotCleared,
    /// 提示していないカイゼン。
    NotOffered,
    UnknownNode,
    UnknownLine,
    /// すでに撤去中。
    AlreadyRemoving,
    SameNode,
    /// 次の工程への接続ではない。
    WrongOrder,
    AlreadyConnected,
    /// 接続数が上限に達している。
    TooManyLines,
    /// コンベアの残量が足りない。
    NotEnoughStock {
        required: u32,
    },
}

/// 1回分のゲーム。
#[derive(Debug, Clone, PartialEq)]
pub struct Game {
    pub(crate) balance: Balance,
    pub(crate) difficulty: Difficulty,
    pub(crate) stage: Stage,
    pub(crate) phase: Phase,
    /// クリアのあと、限界に挑戦しているか。
    pub(crate) challenging: bool,
    /// 開始してから進めた刻みの数。
    pub(crate) ticks: u64,
    pub(crate) nodes: Vec<Node>,
    pub(crate) lines: Vec<Line>,
    pub(crate) conveyor_stock: u32,
    pub(crate) max_connections: u32,
    pub(crate) next_line_id: u32,
    pub(crate) shipped_count: u32,
    pub(crate) next_item_id: u64,
    /// ラインへ送り出した物資の、延べの数。
    pub(crate) sent_count: u64,
    pub(crate) rng: Rng,
    pub(crate) week: u32,
    pub(crate) day: u32,
    pub(crate) day_timer: f64,
    pub(crate) offers: Vec<Upgrade>,
    /// 次のノードが出るまでの残り時間（秒）。
    pub(crate) spawn_timer: f64,
    /// 次の回に出すノード。
    pub(crate) next_spawn: NextSpawn,
    /// 開始してから出たノードがあるか。
    pub(crate) has_spawned: bool,
    /// カイゼンで上がった搬送の速さの倍率。
    pub(crate) belt_speed: f64,
    /// カイゼンで下がった、ラインに使う残量の倍率。
    pub(crate) line_cost: f64,
    /// カイゼンで上がった作業の速さの倍率。出荷は、1か所あたりのトラックの台数。
    pub(crate) work_speed: PerKind<f64>,
    /// カイゼンで増えた保管数の上限。以後に出るノードにも加える。
    pub(crate) bonus_cap: u32,
}

impl Game {
    /// ステージの初期配置でゲームを始める。同じシードと操作なら、同じ結果になる。
    pub fn new(config: &GameConfig, stage_id: &StageId, seed: u64) -> Result<Self, GameError> {
        let stage = config
            .stages
            .iter()
            .find(|stage| stage.id == *stage_id)
            .ok_or(GameError::UnknownStage)?;
        let mut balance = config.balance.clone();
        let mut initial_nodes = config.initial_nodes.clone();
        if let Some(layout) = &stage.layout {
            layout.apply(&mut balance, &mut initial_nodes);
        }
        let mut game = Self {
            balance,
            difficulty: config.difficulty,
            stage: stage.clone(),
            phase: Phase::Playing,
            challenging: false,
            ticks: 0,
            nodes: initial_nodes.iter().map(Node::from).collect(),
            lines: Vec::new(),
            conveyor_stock: config.balance.initial_conveyor_stock,
            max_connections: config.balance.initial_max_connections,
            next_line_id: 1,
            shipped_count: 0,
            next_item_id: 1,
            sent_count: 0,
            rng: Rng::new(seed),
            week: 1,
            day: 1,
            day_timer: 0.0,
            offers: Vec::new(),
            spawn_timer: config.balance.node_spawn_interval_seconds,
            next_spawn: NextSpawn::Undecided,
            has_spawned: false,
            belt_speed: 1.0,
            line_cost: 1.0,
            work_speed: PerKind {
                supply: 1.0,
                process: 1.0,
                assembly: 1.0,
                packing: 1.0,
                shipping: config.balance.initial_trucks.into(),
            },
            bonus_cap: 0,
        };
        for connection in &config.initial_connections {
            game.connect(&connection.from, &connection.to)?;
        }
        Ok(game)
    }

    pub(crate) fn node(&self, id: &NodeId) -> Result<&Node, GameError> {
        self.nodes
            .iter()
            .find(|node| node.id == *id)
            .ok_or(GameError::UnknownNode)
    }

    pub fn stage(&self) -> &Stage {
        &self.stage
    }

    pub fn phase(&self) -> Phase {
        self.phase
    }

    pub fn nodes(&self) -> &[Node] {
        &self.nodes
    }

    pub fn lines(&self) -> &[Line] {
        &self.lines
    }

    /// 出荷数。
    pub fn shipped_count(&self) -> u32 {
        self.shipped_count
    }

    /// コンベアの残量。
    pub fn conveyor_stock(&self) -> u32 {
        self.conveyor_stock
    }

    /// 持っているコンベアの全量。残量と、ラインに使っている分を合わせた数。
    pub fn conveyor_total(&self) -> u32 {
        self.conveyor_stock + self.lines.iter().map(|line| line.cost).sum::<u32>()
    }

    /// 接続数の上限。
    pub fn max_connections(&self) -> u32 {
        self.max_connections
    }
}

#[cfg(test)]
mod tests;
