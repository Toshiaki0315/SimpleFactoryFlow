//! テストで共通して使う部品。

use crate::config::{GameConfig, InitialNode};
use crate::item::{Item, ItemId, ItemKind};
use crate::node::{Node, NodeId, NodeKind};
use crate::state::Game;
use crate::step::TICK_SECONDS;

pub const STOCK: u32 = 1000;
pub const UNIT: f64 = 35.0;
/// ノードの保管上限。
pub const CAP: u32 = 6;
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
pub fn game_with(nodes: &[(&str, NodeKind, f64)]) -> Game {
    let mut config = GameConfig::embedded().unwrap();
    config.balance.initial_conveyor_stock = STOCK;
    config.balance.stock_unit_pixels = UNIT;
    config.balance.dispatch_interval = DISPATCH;
    config.balance.base_belt_speed = SPEED;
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
    Game::new(&config, &config.stages[0].id).unwrap()
}

/// 指定した秒数だけ進める。
pub fn run(game: &mut Game, seconds: f64) {
    for _ in 0..(seconds / TICK_SECONDS).round() as u32 {
        game.step();
    }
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
