//! テストで共通して使う部品と、ルール全体にまたがるテスト。

mod difficulty;
mod invariants;

use crate::config::{GameConfig, InitialNode};
use crate::difficulty::Difficulty;
use crate::item::{Item, ItemId, ItemKind};
use crate::node::{Node, NodeId, NodeKind};
use crate::state::Game;
use crate::step::TICK_SECONDS;

pub const SEED: u64 = 1;
pub const STOCK: u32 = 1000;
pub const UNIT: f64 = 35.0;
/// ノードの保管上限。
pub const CAP: u32 = 6;
/// 満杯のときの保管数。
pub const FULL: usize = CAP as usize;
/// 仕入れと加工の間隔（秒）。
pub const INTERVAL: f64 = 1.0;
/// 送り出しの間隔（秒）。
pub const DISPATCH: f64 = 0.5;
/// 搬送の速さ（px/秒）。
pub const SPEED: f64 = 100.0;

pub fn id(name: &str) -> NodeId {
    NodeId(name.to_owned())
}

/// 指定したノードだけを置き、ラインのないゲームを始める。数値の調整に影響されない。
/// 長く動かせるように、週末にもクリアにもゲームオーバーにもならず、ノードも増えない設定にする。
pub fn game_with(nodes: &[(&str, NodeKind, f64)]) -> Game {
    game_of(Difficulty::Easy, nodes)
}

/// 難易度を選んで、`game_with` と同じゲームを始める。
pub fn game_of(difficulty: Difficulty, nodes: &[(&str, NodeKind, f64)]) -> Game {
    let mut config = GameConfig::embedded(difficulty).unwrap();
    config.balance.initial_conveyor_stock = STOCK;
    config.balance.stock_unit_pixels = UNIT;
    config.balance.dispatch_interval = DISPATCH;
    config.balance.base_belt_speed = SPEED;
    config.balance.day_seconds = f64::INFINITY;
    config.balance.node_spawn_interval_seconds = f64::INFINITY;
    config.balance.overflow_duration = f64::INFINITY;
    config.balance.supply_truck_load = 1;
    config.balance.truck_capacity = 1;
    config.balance.truck_load_ratio = 1.0;
    config.balance.initial_trucks = 1;
    config.stages[0].target_shipped = u32::MAX;
    config.stages[0].layout = None;
    config.initial_connections.clear();
    config.initial_nodes = nodes
        .iter()
        .map(|&(name, kind, x)| InitialNode {
            id: id(name),
            kind,
            x,
            y: 0.0,
            max_cap: CAP,
            interval: INTERVAL,
        })
        .collect();
    Game::new(&config, &config.stages[0].id, SEED).unwrap()
}

/// 指定した秒数だけ進める。
pub fn run(game: &mut Game, seconds: f64) {
    for _ in 0..(seconds / TICK_SECONDS).round() as u32 {
        game.step();
    }
}

/// `seconds` 秒ちょうどになる刻みの数。割り切れなければ失敗する。
pub fn ticks(seconds: f64) -> u32 {
    let ticks = seconds / TICK_SECONDS;
    assert!(
        (ticks - ticks.round()).abs() < 1e-6,
        "{seconds} 秒は刻みで割り切れない"
    );
    ticks.round() as u32
}

pub fn item(number: u64, kind: ItemKind) -> Item {
    Item {
        id: ItemId(number),
        kind,
    }
}

pub fn node<'a>(game: &'a Game, name: &str) -> &'a Node {
    game.nodes().iter().find(|n| n.id == id(name)).unwrap()
}

pub fn node_mut<'a>(game: &'a mut Game, name: &str) -> &'a mut Node {
    game.nodes.iter_mut().find(|n| n.id == id(name)).unwrap()
}

pub fn in_transit(game: &Game) -> usize {
    game.lines().iter().map(|line| line.items.len()).sum()
}

/// 仕入れ2つと生産3つ。`lines` の順に接続する。
pub fn branching(lines: &[(&str, &str)]) -> Game {
    let mut game = game_with(&[
        ("s1", NodeKind::Supply, 0.0),
        ("s2", NodeKind::Supply, 10.0),
        ("p1", NodeKind::Process, 200.0),
        ("p2", NodeKind::Process, 210.0),
        ("p3", NodeKind::Process, 220.0),
    ]);
    for (from, to) in lines {
        game.connect(&id(from), &id(to)).unwrap();
    }
    for name in ["s1", "s2"] {
        store(&mut game, name, 5);
    }
    game
}

/// ノードの保管数を `count` にする。仕入れは送り出し待ち、ほかは加工待ちに置く。
pub fn store(game: &mut Game, name: &str, count: usize) {
    let node = node_mut(game, name);
    let items = (0..count as u64).map(|n| item(n, ItemKind::Raw)).collect();
    if node.kind == NodeKind::Supply {
        node.output = items;
    } else {
        node.input = items;
    }
}

/// `names` のノードだけに送り出しの時刻を迎えさせ、物資が送られた先を返す。
pub fn send_from(game: &mut Game, names: &[&str]) -> Vec<String> {
    for node in &mut game.nodes {
        let due = names.contains(&node.id.0.as_str());
        node.dispatch_timer = if due { DISPATCH } else { 0.0 };
    }
    let before: Vec<usize> = game.lines().iter().map(|line| line.items.len()).collect();
    game.dispatch_items();
    game.lines()
        .iter()
        .zip(before)
        .filter(|(line, before)| line.items.len() > *before)
        .map(|(line, _)| line.to.0.clone())
        .collect()
}

/// `s1` から `times` 回送り出し、送られた先を順に返す。
pub fn send(game: &mut Game, times: usize) -> Vec<String> {
    (0..times).flat_map(|_| send_from(game, &["s1"])).collect()
}
