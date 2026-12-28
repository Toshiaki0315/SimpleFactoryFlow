use std::collections::BTreeMap;

use crate::config::{Area, GameConfig, InitialConnection, InitialNode};
use crate::difficulty::Difficulty;
use crate::item::ItemKind;
use crate::node::NodeKind::{self, Packing, Process, Shipping, Supply};
use crate::state::{Game, GameError, Phase};
use crate::tests::{FULL, SEED, game_with, id, item, node, node_mut, run, store};
use crate::upgrade::Upgrade;

/// 目標の出荷数。
const TARGET: u32 = 5;
/// 仕入れの間隔の、ふだんの下限と、挑戦の間の下限（秒）。
const FLOOR: f64 = 1.5;
const CHALLENGE_FLOOR: f64 = 0.5;

/// 次の刻みで目標に達して、クリアになるゲーム。
fn almost_clear() -> Game {
    let mut game = game_with(&[("s", Supply, 0.0), ("g", Shipping, 0.0)]);
    game.stage.target_shipped = TARGET;
    game.stage.supply_weekly_factor = 0.5;
    game.balance.supply_interval_min = FLOOR;
    game.balance.challenge_supply_interval_min = CHALLENGE_FLOOR;
    game.shipped_count = TARGET - 1;
    node_mut(&mut game, "s").interval = f64::INFINITY;
    ship_next(&mut game);
    game
}

/// 次の刻みで、箱を1個出荷させる。
fn ship_next(game: &mut Game) {
    let shipping = node_mut(game, "g");
    shipping.input.push_back(item(99, ItemKind::Packed));
    shipping.work_timer = shipping.interval;
}

fn cleared() -> Game {
    let mut game = almost_clear();
    game.step();
    assert_eq!(game.phase(), Phase::Clear);
    game
}

fn challenge() -> Game {
    let mut game = cleared();
    game.start_challenge().unwrap();
    game
}

#[test]
fn クリアしたあとにだけ_始められる() {
    let mut game = almost_clear();
    for phase in [Phase::Playing, Phase::Upgrade, Phase::GameOver] {
        game.phase = phase;
        let before = game.clone();
        assert_eq!(game.start_challenge(), Err(GameError::NotCleared));
        assert_eq!(game, before, "{phase:?}");
        assert!(!game.is_challenging());
    }

    let mut game = cleared();
    assert!(!game.is_challenging());
    assert_eq!(game.start_challenge(), Ok(()));
    assert!(game.is_challenging());
    assert_eq!(game.phase(), Phase::Playing);
    // もう始まっている
    assert_eq!(game.start_challenge(), Err(GameError::NotCleared));
}

#[test]
fn クリアしたときの状態のまま続く() {
    let before = cleared();
    let mut game = before.clone();
    game.start_challenge().unwrap();
    // 変わるのは、進行の状態だけ
    game.phase = Phase::Clear;
    game.challenging = false;
    assert_eq!(game, before);
}

#[test]
fn 過密ゲージと警告は_始めるときに0へ戻る() {
    let mut game = cleared();
    for name in ["s", "g"] {
        let node = node_mut(&mut game, name);
        node.overflow = 0.99;
        node.warned = true;
    }
    game.start_challenge().unwrap();
    for name in ["s", "g"] {
        assert_eq!(node(&game, name).overflow, 0.0);
        assert!(!node(&game, name).warned);
    }
}

#[test]
fn 目標を超えて出荷しても_クリアにならない() {
    let mut game = challenge();
    for shipped in TARGET + 1..TARGET + 4 {
        ship_next(&mut game);
        game.step();
        assert_eq!(game.shipped_count(), shipped);
        assert_eq!(game.phase(), Phase::Playing);
    }
}

#[test]
fn パンクすると_ゲームオーバーになる() {
    let mut game = challenge();
    game.balance.overflow_duration = 1.0;
    store(&mut game, "s", FULL);
    run(&mut game, 1.1);
    assert_eq!(game.phase(), Phase::GameOver);
    assert!(game.is_challenging());
}

#[test]
fn 仕入れは_ふだんの下限を超えて速くなる() {
    // 週が変わったあとの間隔。今ある仕入れと、新しく出る仕入れ
    let next_week = |mut game: Game| {
        game.balance.spawn_supply_interval = 2.0;
        game.balance.spawn_preview_seconds = 0.0;
        game.balance.spawn_weights = BTreeMap::from([(Supply, 1)]);
        let anywhere = Area {
            min_x: 0.0,
            max_x: 1000.0,
            min_y: 200.0,
            max_y: 600.0,
        };
        game.balance.spawn_areas = BTreeMap::from([(Supply, anywhere)]);
        node_mut(&mut game, "s").interval = 2.0;
        let mut intervals = Vec::new();
        for _ in 0..3 {
            game.phase = Phase::Upgrade;
            game.offers = vec![Upgrade::ConveyorStock];
            game.choose_upgrade(Upgrade::ConveyorStock).unwrap();
            let mut spawning = game.clone();
            spawning.stage.max_nodes = 100;
            spawning.has_spawned = false;
            spawning.spawn_timer = 0.0;
            spawning.step();
            let spawned = spawning.nodes().last().unwrap();
            assert_eq!(
                (spawned.kind, spawning.nodes().len()),
                (Supply, game.nodes().len() + 1)
            );
            intervals.push((node(&game, "s").interval, spawned.interval));
        }
        intervals
    };
    assert_eq!(
        next_week(almost_clear()),
        [(FLOOR, FLOOR), (FLOOR, FLOOR), (FLOOR, FLOOR)]
    );
    assert_eq!(
        next_week(challenge()),
        [(1.0, 1.0), (0.5, 0.5), (CHALLENGE_FLOOR, CHALLENGE_FLOOR)]
    );
}

/// 本番の数値で、1つの仕入れから3つの流れに分けた、ほかの工程が詰まらない工場。
fn wide_factory(interval: f64) -> Game {
    let mut config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let place = |name: String, kind: NodeKind, x: f64, y: f64, interval: f64| InitialNode {
        id: id(&name),
        kind,
        x,
        y,
        max_cap: config.balance.default_max_cap,
        interval,
    };
    let mut nodes = vec![place("s".to_owned(), Supply, 0.0, 100.0, interval)];
    let mut lines = Vec::new();
    for row in 0..3 {
        let y = f64::from(row) * 100.0;
        let mut from = "s".to_owned();
        for (kind, name, x) in [
            (Process, "p", 100.0),
            (Packing, "k", 200.0),
            (Shipping, "g", 300.0),
        ] {
            let to = format!("{name}{row}");
            nodes.push(place(to.clone(), kind, x, y, 0.05));
            lines.push(InitialConnection {
                from: id(&from),
                to: id(&to),
            });
            from = to;
        }
    }
    config.initial_nodes = nodes;
    config.initial_connections = lines;
    config.stages[0].layout = None;
    config.stages[0].target_shipped = u32::MAX;
    config.stages[0].max_nodes = 0;
    config.balance.day_seconds = f64::INFINITY;
    Game::new(&config, &config.stages[0].id, SEED).unwrap()
}

#[test]
fn 下限まで速くなった仕入れは_線を何本引いても_いつかはパンクする() {
    let balance = GameConfig::embedded(Difficulty::Easy).unwrap().balance;

    // ふだんの下限なら、送り出しが追いつき、いつまでも続く
    let mut game = wide_factory(balance.supply_interval_min);
    run(&mut game, 600.0);
    assert_eq!(game.phase(), Phase::Playing);
    assert_eq!(node(&game, "s").overflow, 0.0);

    let mut game = wide_factory(balance.challenge_supply_interval_min);
    run(&mut game, 600.0);
    assert_eq!(game.phase(), Phase::GameOver);
    assert_eq!(game.overflowed_node().map(|node| &node.id), Some(&id("s")));
}
