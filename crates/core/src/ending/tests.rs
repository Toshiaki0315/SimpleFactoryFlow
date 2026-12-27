use crate::config::GameConfig;
use crate::difficulty::Difficulty;
use crate::item::{InTransit, ItemKind};
use crate::node::NodeKind;
use crate::state::{Game, GameError, Phase};
use crate::tests::{
    DISPATCH, FULL, INTERVAL, game_with, id, in_transit, item, node, node_mut, run, store, ticks,
};

/// 過密ゲージが満了するまでの時間（秒）。
const DURATION: f64 = 10.0;
/// ゲージが減る速さの、進む速さに対する倍率。
const COOLDOWN: f64 = 0.5;
/// 警告を出すゲージの割合。
const WARNING: f64 = 0.2;
/// 満了ちょうどの前後を見分けるための、わずかな時間（秒）。
const MARGIN: f64 = 0.1;
/// あと1刻みで満了するゲージ。
const ALMOST: f64 = 0.9999;

/// 仕入れも加工も出荷もせず、保管数が変わらないノードを置く。
fn idle(nodes: &[(&str, NodeKind)]) -> Game {
    let placed: Vec<_> = nodes
        .iter()
        .map(|&(name, kind)| (name, kind, 0.0))
        .collect();
    let mut game = game_with(&placed);
    game.balance.overflow_duration = DURATION;
    game.balance.overflow_cooldown_rate = COOLDOWN;
    game.balance.overflow_warning_ratio = WARNING;
    for node in &mut game.nodes {
        node.interval = f64::INFINITY;
    }
    game
}

/// 次の刻みで1個を出荷するように、箱を `count` 個置く。
fn ready_to_ship(game: &mut Game, name: &str, count: usize) {
    store(game, name, count);
    let shipping = node_mut(game, name);
    shipping.interval = INTERVAL;
    shipping.work_timer = INTERVAL;
}

fn assert_gauge(game: &Game, name: &str, expected: f64) {
    let gauge = node(game, name).overflow;
    assert!((gauge - expected).abs() < 1e-9, "{gauge} ≠ {expected}");
}

#[test]
fn 上限に達した状態が規定時間続くとゲームオーバーになる() {
    for kind in [
        NodeKind::Supply,
        NodeKind::Process,
        NodeKind::Packing,
        NodeKind::Shipping,
    ] {
        let mut game = idle(&[("a", kind)]);
        store(&mut game, "a", FULL);
        run(&mut game, DURATION - MARGIN);
        assert_eq!(game.phase(), Phase::Playing, "{kind:?}");
        run(&mut game, 2.0 * MARGIN);
        assert_eq!(game.phase(), Phase::GameOver, "{kind:?}");
        assert_gauge(&game, "a", 1.0);
    }
}

#[test]
fn ゲージは経過時間の割合で_ノードごとに進む() {
    let mut game = idle(&[
        ("full", NodeKind::Supply),
        ("over", NodeKind::Supply),
        ("room", NodeKind::Supply),
    ]);
    store(&mut game, "full", FULL);
    store(&mut game, "over", FULL + 1);
    store(&mut game, "room", FULL - 1);
    run(&mut game, DURATION * 0.3);
    assert_gauge(&game, "full", 0.3);
    assert_gauge(&game, "over", 0.3);
    assert_gauge(&game, "room", 0.0);
}

#[test]
fn 入力待ちと出力待ちを数え_搬送中は数えない() {
    let mut game = idle(&[("s", NodeKind::Supply), ("p", NodeKind::Process)]);
    game.balance.base_belt_speed = 0.0;
    game.connect(&id("s"), &id("p")).unwrap();
    game.lines[0].items.push_back(InTransit {
        item: item(1, ItemKind::Raw),
        progress: 0.0,
    });
    store(&mut game, "p", FULL - 2);
    let made = item(2, ItemKind::Processed);
    node_mut(&mut game, "p").output.push_back(made);
    run(&mut game, 1.0);
    assert_gauge(&game, "p", 0.0);

    let made = item(3, ItemKind::Processed);
    node_mut(&mut game, "p").output.push_back(made);
    run(&mut game, 1.0);
    assert_gauge(&game, "p", 1.0 / DURATION);
}

#[test]
fn 原因のノードが分かり_同時に満了しても1つに決まる() {
    let mut game = idle(&[
        ("a", NodeKind::Supply),
        ("b", NodeKind::Process),
        ("c", NodeKind::Packing),
    ]);
    for name in ["b", "c"] {
        store(&mut game, name, FULL);
        node_mut(&mut game, name).overflow = ALMOST;
    }
    assert!(game.overflowed_node().is_none(), "プレイ中");
    game.step();
    assert_eq!(game.phase(), Phase::GameOver);
    assert_eq!(game.overflowed_node().unwrap().id, id("b"), "先に置いた方");
    assert!(node(&game, "b").warned, "原因のノードは必ず警告中");
    let filled = game.nodes().iter().filter(|n| n.overflow >= 1.0).count();
    assert_eq!(filled, 1);
}

#[test]
fn 上限未満に戻るとゆっくり減り_0で止まる() {
    let mut game = idle(&[("a", NodeKind::Supply)]);
    store(&mut game, "a", FULL);
    run(&mut game, DURATION * 0.4);
    store(&mut game, "a", FULL - 1);
    run(&mut game, DURATION * 0.2);
    assert_gauge(&game, "a", 0.4 - 0.2 * COOLDOWN);
    run(&mut game, DURATION * 2.0);
    assert_eq!(node(&game, "a").overflow, 0.0);
    assert_eq!(game.phase(), Phase::Playing);
}

#[test]
fn 減り切る前にまた上限に達すると_続きから進む() {
    let mut game = idle(&[("a", NodeKind::Supply)]);
    store(&mut game, "a", FULL);
    run(&mut game, DURATION * 0.8);
    store(&mut game, "a", 0);
    run(&mut game, DURATION * 0.2);
    store(&mut game, "a", FULL);
    // 0.8 進み、0.1 減ったので、残りは 0.3
    run(&mut game, DURATION * 0.3 - MARGIN);
    assert_eq!(game.phase(), Phase::Playing);
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(game.phase(), Phase::GameOver);
}

#[test]
fn ゲージが規定の割合を超えるまでは警告しない() {
    let mut game = idle(&[("a", NodeKind::Supply), ("b", NodeKind::Supply)]);
    store(&mut game, "a", FULL);
    run(&mut game, DURATION * WARNING - MARGIN);
    assert!(node(&game, "a").overflow > 0.0);
    assert!(!node(&game, "a").warned);
    run(&mut game, 2.0 * MARGIN);
    assert!(node(&game, "a").warned);
    assert!(!node(&game, "b").warned, "ほかのノードは変わらない");
}

#[test]
fn 警告は_ゲージが0に戻るまで続く() {
    let mut game = idle(&[("a", NodeKind::Supply)]);
    store(&mut game, "a", FULL);
    run(&mut game, DURATION * WARNING + MARGIN);
    store(&mut game, "a", 0);
    // 割合を下回っても、0 に戻るまでは消さない
    run(&mut game, DURATION * WARNING);
    let gauge = node(&game, "a").overflow;
    assert!(0.0 < gauge && gauge < WARNING, "{gauge}");
    assert!(node(&game, "a").warned);
    run(&mut game, DURATION * WARNING / COOLDOWN);
    assert_eq!(node(&game, "a").overflow, 0.0);
    assert!(!node(&game, "a").warned);

    // 次に進み始めたときは、また割合を超えるまで警告しない
    store(&mut game, "a", FULL);
    run(&mut game, MARGIN);
    assert!(!node(&game, "a").warned);
}

#[test]
fn 満了する刻みに出荷で空けば助かる() {
    let mut game = idle(&[("t", NodeKind::Shipping)]);
    ready_to_ship(&mut game, "t", FULL);
    node_mut(&mut game, "t").overflow = ALMOST;
    game.step();
    assert_eq!(game.shipped_count(), 1);
    assert_eq!(game.phase(), Phase::Playing);
    assert!(node(&game, "t").overflow < ALMOST, "減り始める");
}

#[test]
fn 出荷数が目標に達した刻みでクリアになる() {
    let mut game = idle(&[("t", NodeKind::Shipping)]);
    game.stage.target_shipped = 3;
    ready_to_ship(&mut game, "t", FULL - 1);
    for _ in 0..200 {
        assert_eq!(game.shipped_count() >= 3, game.phase() == Phase::Clear);
        game.step();
    }
    assert_eq!(game.shipped_count(), 3, "クリアのあとは出荷しない");
}

#[test]
fn 出荷が重なって目標を超えてもクリアになる() {
    let mut game = idle(&[("t1", NodeKind::Shipping), ("t2", NodeKind::Shipping)]);
    game.stage.target_shipped = 1;
    for name in ["t1", "t2"] {
        ready_to_ship(&mut game, name, 1);
    }
    game.step();
    assert_eq!(game.shipped_count(), 2);
    assert_eq!(game.phase(), Phase::Clear);
}

#[test]
fn 同じ刻みで両方が起きたらクリアを優先する() {
    for order in [["s", "t"], ["t", "s"]] {
        // 目標に届かなければゲームオーバーになる状況で比べる
        for (target, expected) in [(2, Phase::GameOver), (1, Phase::Clear)] {
            let mut game = idle(&order.map(|name| match name {
                "s" => (name, NodeKind::Supply),
                _ => (name, NodeKind::Shipping),
            }));
            game.stage.target_shipped = target;
            store(&mut game, "s", FULL);
            node_mut(&mut game, "s").overflow = ALMOST;
            ready_to_ship(&mut game, "t", 1);
            game.step();
            assert_eq!(game.shipped_count(), 1);
            assert_eq!(game.phase(), expected, "{order:?}");
            assert_eq!(
                game.overflowed_node().is_some(),
                expected == Phase::GameOver,
                "クリアなら原因のノードはない"
            );
        }
    }
}

#[test]
fn 終了したあとは進めても操作しても状態が変わらない() {
    for (target, expected) in [(2, Phase::GameOver), (1, Phase::Clear)] {
        let mut game = idle(&[
            ("s", NodeKind::Supply),
            ("p", NodeKind::Process),
            ("k", NodeKind::Packing),
            ("t", NodeKind::Shipping),
        ]);
        game.stage.target_shipped = target;
        let line = game.connect(&id("s"), &id("p")).unwrap();
        store(&mut game, "k", FULL);
        node_mut(&mut game, "k").overflow = ALMOST;
        ready_to_ship(&mut game, "t", FULL);
        game.step();
        assert_eq!(game.phase(), expected);

        let before = game.clone();
        run(&mut game, 5.0);
        assert_eq!(game.connect(&id("p"), &id("k")), Err(GameError::NotPlaying));
        assert_eq!(game.remove(line), Err(GameError::NotPlaying));
        assert_eq!(game, before);
    }
}

#[test]
fn 本番の数値で_過密がちょうどの刻みで満了する() {
    let duration = GameConfig::embedded(Difficulty::Easy)
        .unwrap()
        .balance
        .overflow_duration;
    let mut game = idle(&[("a", NodeKind::Process)]);
    game.balance.overflow_duration = duration;
    store(&mut game, "a", FULL);
    for _ in 1..ticks(duration) {
        game.step();
    }
    assert_eq!(game.phase(), Phase::Playing);
    game.step();
    assert_eq!(game.phase(), Phase::GameOver);
    // 画面は、1 で満了とみなす
    assert_eq!(node(&game, "a").overflow, 1.0);
}

#[test]
fn クリアした刻みでは_新しい物資を送り出さない() {
    let mut game = idle(&[
        ("s", NodeKind::Supply),
        ("p", NodeKind::Process),
        ("t", NodeKind::Shipping),
    ]);
    game.connect(&id("s"), &id("p")).unwrap();
    store(&mut game, "s", 3);
    node_mut(&mut game, "s").dispatch_timer = DISPATCH;
    ready_to_ship(&mut game, "t", 1);
    game.stage.target_shipped = 1;
    game.step();
    assert_eq!(game.phase(), Phase::Clear);
    assert_eq!(in_transit(&game), 0);
    assert_eq!(node(&game, "s").output.len(), 3);
}
