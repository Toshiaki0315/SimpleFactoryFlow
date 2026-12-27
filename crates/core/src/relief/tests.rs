use crate::item::{InTransit, ItemKind};
use crate::node::NodeKind;
use crate::removal::Removal;
use crate::state::{Game, GameError};
use crate::tests::{DISPATCH, FULL, game_with, id, item, node, run, store};

/// 効果を見始める保管数。
const MIN: usize = 4;
/// 効果を見る時間（秒）。
const SECONDS: f64 = 2.0;
/// 時間ちょうどの前後を見分けるための、わずかな時間（秒）。
const MARGIN: f64 = 0.1;

/// 仕入れ1つに `stored` 個を保管し、生産を2つ置く。物資は作らない。
fn supply_with(stored: usize) -> Game {
    let mut game = game_with(&[
        ("s", NodeKind::Supply, 0.0),
        ("p1", NodeKind::Process, 200.0),
        ("p2", NodeKind::Process, 210.0),
    ]);
    game.balance.relief_min_stored = MIN as u32;
    game.balance.relief_ratio = 0.5;
    game.balance.relief_seconds = SECONDS;
    game.nodes[0].interval = f64::INFINITY;
    store(&mut game, "s", stored);
    game
}

/// 物資を送り出さず、保管数を `store` だけで変える。
fn held(stored: usize) -> Game {
    let mut game = supply_with(stored);
    game.balance.dispatch_interval = f64::INFINITY;
    game
}

fn connect(game: &mut Game, to: &str) {
    game.connect(&id("s"), &id(to)).unwrap();
}

/// 保管数を `stored` 個に変えて1刻み進め、効いた回数を返す。
fn relieved_at(game: &mut Game, stored: usize) -> u32 {
    store(game, "s", stored);
    game.step();
    node(game, "s").relieved
}

#[test]
fn 引いたラインで滞留がはけると_効いた回数に数える() {
    let mut game = supply_with(FULL);
    run(&mut game, SECONDS);
    assert_eq!(node(&game, "s").relieved, 0, "引くまでは数えない");

    connect(&mut game, "p1");
    run(&mut game, DISPATCH * 4.0);
    assert!(node(&game, "s").stored() <= FULL / 2);
    let counts: Vec<u32> = game.nodes().iter().map(|node| node.relieved).collect();
    assert_eq!(counts, [1, 0, 0], "送り元だけを数える");
}

#[test]
fn 規定の割合まで減ったときに_1回だけ数える() {
    let mut game = held(FULL);
    connect(&mut game, "p1");
    assert_eq!(relieved_at(&mut game, FULL), 0);
    assert_eq!(relieved_at(&mut game, FULL / 2 + 1), 0);
    assert_eq!(relieved_at(&mut game, FULL / 2), 1);
    for stored in [0, FULL, 0] {
        assert_eq!(relieved_at(&mut game, stored), 1);
    }
}

#[test]
fn ラインを引いていないノードの滞留が減っても数えない() {
    let mut game = held(FULL);
    store(&mut game, "p2", FULL);
    connect(&mut game, "p1");
    store(&mut game, "p2", 0);
    game.step();
    assert_eq!(node(&game, "p2").relieved, 0);
}

#[test]
fn たまっていない送り元では数えない() {
    for (stored, expected) in [(MIN - 1, 0), (MIN, 1)] {
        let mut game = held(stored);
        connect(&mut game, "p1");
        assert_eq!(relieved_at(&mut game, 0), expected, "{stored} 個");
    }
}

#[test]
fn 規定の時間を過ぎてから減っても数えない() {
    for (seconds, expected) in [(SECONDS - MARGIN, 1), (SECONDS + MARGIN, 0)] {
        let mut game = held(FULL);
        connect(&mut game, "p1");
        run(&mut game, seconds);
        assert_eq!(relieved_at(&mut game, 0), expected, "{seconds} 秒");
    }
}

#[test]
fn 減り切る前に別のラインを引くと_そこから見直す() {
    let mut game = held(FULL);
    connect(&mut game, "p1");
    run(&mut game, SECONDS - MARGIN);
    store(&mut game, "s", FULL - 1);
    connect(&mut game, "p2");
    run(&mut game, SECONDS - MARGIN);
    // 5個の半分は 2.5 個なので、3個ではまだ足りない
    assert_eq!(relieved_at(&mut game, 3), 0);
    assert_eq!(relieved_at(&mut game, 2), 1);
}

#[test]
fn 別のラインを引いたときにたまっていなければ_前のラインを見続ける() {
    let mut game = held(MIN);
    connect(&mut game, "p1");
    store(&mut game, "s", MIN - 1);
    connect(&mut game, "p2");
    assert_eq!(relieved_at(&mut game, MIN - 1), 0);
    assert_eq!(relieved_at(&mut game, MIN / 2), 1);
}

#[test]
fn 断られた接続では見始めない() {
    let mut game = held(FULL);
    game.conveyor_stock = 0;
    let refused = game.connect(&id("s"), &id("p1"));
    assert!(matches!(refused, Err(GameError::NotEnoughStock { .. })));
    assert_eq!(relieved_at(&mut game, 0), 0);
}

#[test]
fn 撤去を取り消したときも_引いたときと同じに見る() {
    let mut game = held(0);
    connect(&mut game, "p1");
    game.lines[0].items.push_back(InTransit {
        item: item(99, ItemKind::Raw),
        progress: 0.0,
    });
    let line = game.lines[0].id;
    assert_eq!(game.remove(line), Ok(Removal::Draining));
    store(&mut game, "s", FULL);
    connect(&mut game, "p1");
    assert_eq!(relieved_at(&mut game, FULL / 2), 1);
}
