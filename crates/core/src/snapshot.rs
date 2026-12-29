//! 画面に渡す、ある時点のゲームの状態。
//!
//! 画面はこの内容だけで盤面と情報を描き、ルールを計算しない。

use serde::Serialize;

use crate::config::{Balance, GameConfig, Stage, StageId};
use crate::difficulty::Difficulty;
use crate::item::{InTransit, ItemId, ItemKind};
use crate::line::{Line, LineId};
use crate::node::{Node, NodeId, NodeKind};
use crate::spawn::Upcoming;
use crate::state::{Game, Phase};
use crate::step::TICK_SECONDS;
use crate::upgrade::{BOOSTED, Upgrade};

/// ある時点のゲームの状態。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub stage: StageSummary,
    pub board: Board,
    pub phase: Phase,
    /// クリアのあと、限界に挑戦しているか。目標はなくなる。
    pub challenging: bool,
    /// 開始してからのゲーム内の時間（秒）。
    pub elapsed_seconds: f64,
    /// 何週目か。1 から始まる。
    pub week: u32,
    /// 週の何日目か。1 から始まる。
    pub day: u32,
    /// 1週の日数。
    pub days_per_week: u32,
    /// 今の日が、どこまで進んだか。0 から 1。
    pub day_progress: f64,
    /// 出荷数。
    pub shipped_count: u32,
    /// コンベアの残量。
    pub conveyor_stock: u32,
    /// 持っているコンベアの全量。残量と、ラインに使っている分を合わせた数。
    pub conveyor_total: u32,
    /// 線1本の平均の残量。つなげる組がなければ `None`。
    pub average_line_cost: Option<f64>,
    /// 接続数の上限。撤去中のラインも接続数に数える。
    pub max_connections: u32,
    /// 1倍速のとき、実時間に対してゲーム内の時間が進む倍率。
    pub normal_speed: f64,
    /// 搬送の速さ（px／ゲーム内の秒）。どのラインも同じ。
    pub belt_speed: f64,
    pub nodes: Vec<NodeView>,
    /// 予告している、次に出るノード。まだつなげない。
    pub upcoming: Option<Upcoming>,
    /// 接続した順に並ぶ。
    pub lines: Vec<LineView>,
    /// 週末に提示しているカイゼン。プレイ中は空。
    pub offers: Vec<Offer>,
    /// ゲームオーバーの原因になったノード。
    pub overflowed_node: Option<NodeId>,
}

/// ステージの ID、名前、特徴、目標、難易度。
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct StageSummary {
    pub id: StageId,
    pub name: String,
    /// ノードの並び方の、ひとことの特徴。
    pub feature: Option<String>,
    /// 目標の出荷数。
    pub target_shipped: u32,
    pub difficulty: Difficulty,
    /// 物資の通る工程の順番。
    pub flow: Vec<NodeKind>,
}

/// 週末に提示するカイゼンと、効果の大きさ。
#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "id", rename_all = "snake_case")]
pub enum Offer {
    /// 残量に足す数。
    ConveyorStock { stock: u32 },
    /// 搬送の速さに掛ける倍率と、ラインに使う残量に掛ける倍率。
    ExpressBelt { factor: f64, cost: f64 },
    /// `kinds` の工程の速さに掛ける倍率。
    ProcessBoost { factor: f64, kinds: Vec<NodeKind> },
    /// すべてのノードの保管上限に足す数。
    BufferExpand { cap: u32 },
    /// すべての出荷に足す、トラックの台数。
    ExtraTruck { trucks: u32 },
}

/// 盤面の大きさ（px）。
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct Board {
    pub width: f64,
    pub height: f64,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct NodeView {
    pub id: NodeId,
    pub kind: NodeKind,
    /// 中心の位置（px）。
    pub x: f64,
    pub y: f64,
    /// 保管中の物資。加工を待つもの、送り出しを待つものの順に並ぶ。
    pub items: Vec<ItemKind>,
    /// 保管数の上限。
    pub max_cap: u32,
    /// 過密ゲージ。1 で満了する。
    pub overflow: f64,
    /// 過密を警告しているか。
    pub warned: bool,
    /// 送り出しを待つ物資があるのに、出口のラインがないか。
    pub stranded: bool,
    /// 出荷した数。
    pub shipped: u32,
    /// 仕入れは納品、出荷は集荷のトラック。ほかの工程では `None`。
    pub truck: Option<TruckView>,
    /// 引いたラインが効いて、滞留が減った回数。
    pub relieved: u32,
}

/// ノードに来るトラック。仕入れには納品、出荷には集荷のトラックが来る。
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct TruckView {
    /// 次に来るまでの時間（秒）。
    pub wait: f64,
    /// これまでに来た回数。
    pub visits: u32,
    /// 積んで来る数。集荷のトラックは、空で来る。
    pub brought: u32,
    /// 最後に来たときに、仕入れでは下ろした数、出荷では積んだ数。
    pub moved: u32,
}

#[derive(Debug, Clone, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct LineView {
    pub id: LineId,
    pub from: NodeId,
    pub to: NodeId,
    /// 撤去中か。
    pub draining: bool,
    /// 送り元から次に物資が流れるラインか。
    pub next: bool,
    /// 撤去が終わったときに返る残量。
    pub refund: u32,
    /// 搬送中の物資。先に送り出したものから並ぶ。
    pub items: Vec<ItemView>,
}

/// 搬送中の物資。
#[derive(Debug, Clone, Copy, PartialEq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
pub struct ItemView {
    pub id: ItemId,
    pub kind: ItemKind,
    /// 送り元を 0、送り先を 1 とした位置。
    pub progress: f64,
}

impl StageSummary {
    fn new(stage: &Stage, difficulty: Difficulty) -> Self {
        Self {
            id: stage.id.clone(),
            name: stage.name.clone(),
            feature: stage.feature().map(str::to_owned),
            target_shipped: stage.target_shipped,
            difficulty,
            flow: difficulty.flow().to_vec(),
        }
    }
}

impl GameConfig {
    /// 選べるステージの一覧。
    pub fn summaries(&self) -> impl Iterator<Item = StageSummary> {
        self.stages
            .iter()
            .map(|stage| StageSummary::new(stage, self.difficulty))
    }
}

impl Offer {
    fn new(upgrade: Upgrade, balance: &Balance, difficulty: Difficulty) -> Self {
        match upgrade {
            Upgrade::ConveyorStock => Self::ConveyorStock {
                stock: balance.upgrade_conveyor_stock,
            },
            Upgrade::ExpressBelt => Self::ExpressBelt {
                factor: balance.upgrade_belt_speed_multiplier,
                cost: balance.upgrade_line_cost_multiplier,
            },
            Upgrade::ProcessBoost => Self::ProcessBoost {
                factor: balance.upgrade_process_speed_multiplier,
                kinds: difficulty
                    .flow()
                    .iter()
                    .copied()
                    .filter(|kind| BOOSTED.contains(kind))
                    .collect(),
            },
            Upgrade::BufferExpand => Self::BufferExpand {
                cap: balance.upgrade_max_cap,
            },
            Upgrade::ExtraTruck => Self::ExtraTruck {
                trucks: balance.upgrade_trucks,
            },
        }
    }
}

impl NodeView {
    fn new(node: &Node, stranded: bool, truck: Option<TruckView>) -> Self {
        let items = node.input.iter().chain(&node.output);
        Self {
            id: node.id.clone(),
            kind: node.kind,
            x: node.x,
            y: node.y,
            items: items.map(|item| item.kind).collect(),
            max_cap: node.max_cap,
            overflow: node.overflow,
            warned: node.warned,
            stranded,
            shipped: node.shipped,
            truck,
            relieved: node.relieved,
        }
    }
}

impl From<&InTransit> for ItemView {
    fn from(moving: &InTransit) -> Self {
        Self {
            id: moving.item.id,
            kind: moving.item.kind,
            progress: moving.progress,
        }
    }
}

impl LineView {
    fn new(line: &Line, next: bool) -> Self {
        Self {
            id: line.id,
            from: line.from.clone(),
            to: line.to.clone(),
            draining: line.draining,
            next,
            refund: line.cost,
            items: line.items.iter().map(ItemView::from).collect(),
        }
    }
}

impl Game {
    /// ノードに来るトラック。来ない工程なら `None`。
    fn truck(&self, node: &Node) -> Option<TruckView> {
        let speed = *self.work_speed.get(node.kind);
        let (interval, brought) = match node.kind {
            NodeKind::Supply => {
                let load = self.balance.supply_truck_load;
                (node.delivery_interval(load, speed), load)
            }
            NodeKind::Shipping => (node.pickup_interval(speed), 0),
            NodeKind::Process | NodeKind::Assembly | NodeKind::Packing => return None,
        };
        Some(TruckView {
            // カイゼンや週の加速で間隔が縮むと、もう過ぎていることがある
            wait: (interval - node.work_timer).max(0.0),
            visits: node.visits,
            brought,
            moved: node.moved,
        })
    }

    /// 今の状態を、画面に渡す形で写し取る。
    pub fn snapshot(&self) -> Snapshot {
        let next: Vec<LineId> = self
            .nodes
            .iter()
            .filter_map(|node| self.next_line(node))
            .map(|line| line.id)
            .collect();
        Snapshot {
            stage: StageSummary::new(&self.stage, self.difficulty),
            board: Board {
                width: self.balance.world_width,
                height: self.balance.world_height,
            },
            phase: self.phase,
            challenging: self.challenging,
            elapsed_seconds: self.ticks as f64 * TICK_SECONDS,
            week: self.week,
            day: self.day,
            days_per_week: self.balance.days_per_week,
            day_progress: self.day_progress(),
            shipped_count: self.shipped_count,
            conveyor_stock: self.conveyor_stock,
            conveyor_total: self.conveyor_total(),
            average_line_cost: self.average_line_cost(),
            max_connections: self.max_connections,
            normal_speed: self.balance.normal_speed,
            belt_speed: self.transport_speed(),
            nodes: self
                .nodes
                .iter()
                .map(|node| NodeView::new(node, self.is_stranded(node), self.truck(node)))
                .collect(),
            upcoming: self.upcoming().copied(),
            lines: self
                .lines
                .iter()
                .map(|line| LineView::new(line, next.contains(&line.id)))
                .collect(),
            offers: self
                .offers
                .iter()
                .map(|upgrade| Offer::new(*upgrade, &self.balance, self.difficulty))
                .collect(),
            overflowed_node: self.overflowed_node().map(|node| node.id.clone()),
        }
    }
}

#[cfg(test)]
mod tests;
