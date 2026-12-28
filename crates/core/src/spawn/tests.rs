use std::collections::{BTreeMap, HashSet};

use crate::config::{Area, GameConfig};
use crate::difficulty::Difficulty;
use crate::node::{Node, NodeKind};
use crate::rng::Rng;
use crate::spawn::Upcoming;
use crate::state::{Game, Phase};
use crate::tests::{game_with, id, node_mut, run, ticks};
use crate::upgrade::Upgrade;

use NodeKind::{Assembly, Packing, Process, Shipping, Supply};

/// 出現の間隔（秒）。週ごとに短くなり、下限で止まる。
const SPAWN: f64 = 10.0;
const SPAWN_REDUCTION: f64 = 2.5;
const SPAWN_MIN: f64 = 6.0;
/// 出る前に予告する時間（秒）。
const PREVIEW: f64 = 4.0;
/// 出現の前後を見分けるための、わずかな時間（秒）。
const MARGIN: f64 = 0.1;

/// 後工程の能力が、仕入れに対して十分な配置。
const ENOUGH: [(NodeKind, f64); 4] = [
    (Supply, 1.0),
    (Process, 0.5),
    (Packing, 0.5),
    (Shipping, 0.5),
];

/// 種類と間隔を指定してノードを置き、2つ目以降の出現を待つゲームを始める。
fn factory(nodes: &[(NodeKind, f64)]) -> Game {
    const NAMES: [&str; 6] = ["n1", "n2", "n4", "n5", "n6", "n7"];
    let placed: Vec<_> = nodes
        .iter()
        .zip(NAMES)
        .map(|(&(kind, _), name)| (name, kind, 0.0))
        .collect();
    let mut game = game_with(&placed);
    for (&(_, interval), name) in nodes.iter().zip(NAMES) {
        node_mut(&mut game, name).interval = interval;
    }
    let balance = &mut game.balance;
    balance.node_spawn_interval_seconds = SPAWN;
    balance.node_spawn_weekly_reduction = SPAWN_REDUCTION;
    balance.node_spawn_interval_min = SPAWN_MIN;
    balance.spawn_preview_seconds = PREVIEW;
    balance.spawn_min_capacity_ratio = 1.1;
    balance.spawn_min_distance = 0.0;
    balance.spawn_weights =
        BTreeMap::from([(Supply, 4), (Process, 3), (Packing, 2), (Shipping, 1)]);
    game.stage.max_nodes = 1000;
    game.spawn_timer = SPAWN;
    game.has_spawned = true;
    game
}

/// 出現の時刻を迎えさせ、出たノードを返す。
fn spawn(game: &mut Game) -> Option<Node> {
    let before = game.nodes().len();
    game.spawn_timer = 0.0;
    game.step();
    assert!(game.nodes().len() <= before + 1);
    game.nodes().get(before).cloned()
}

/// シードを変えながら、次に出る種類を集める。
fn possible_kinds(game: &Game) -> HashSet<NodeKind> {
    (0..50)
        .map(|seed| {
            let mut game = game.clone();
            game.rng = Rng::new(seed);
            spawn(&mut game).unwrap().kind
        })
        .collect()
}

/// 実際の数値で、長く続けられるゲームを始める。
fn real_game(seed: u64) -> Game {
    real_game_of(Difficulty::Easy, seed)
}

fn real_game_of(difficulty: Difficulty, seed: u64) -> Game {
    let config = GameConfig::embedded(difficulty).unwrap();
    let mut game = Game::new(&config, &config.stages[2].id, seed).unwrap();
    game.balance.day_seconds = f64::INFINITY;
    game.balance.overflow_duration = f64::INFINITY;
    game
}

#[test]
fn 最初の出現は設定した時間のあとになる() {
    let mut game = real_game(1);
    let before = game.nodes().len();
    let first = game.balance.node_spawn_interval_seconds;
    run(&mut game, first - MARGIN);
    assert_eq!(game.nodes().len(), before);
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(game.nodes().len(), before + 1);
}

#[test]
fn 週が進むと出現の間隔が短くなり_下限で止まる() {
    for (week, interval) in [(1, SPAWN), (2, 7.5), (3, SPAWN_MIN), (9, SPAWN_MIN)] {
        let mut game = factory(&ENOUGH);
        game.week = week;
        assert!(spawn(&mut game).is_some());
        let count = game.nodes().len();
        run(&mut game, interval - MARGIN);
        assert_eq!(game.nodes().len(), count, "{week}週目");
        run(&mut game, 2.0 * MARGIN);
        assert_eq!(game.nodes().len(), count + 1, "{week}週目");
    }
}

#[test]
fn 出現の間隔が刻みで割り切れなくても_回数がずれない() {
    let mut game = factory(&ENOUGH);
    let interval = 0.11;
    game.balance.node_spawn_interval_seconds = interval;
    game.balance.node_spawn_interval_min = interval;
    game.spawn_timer = interval;
    run(&mut game, interval * 100.5);
    assert_eq!(game.nodes().len(), ENOUGH.len() + 100);
}

#[test]
fn ステージの上限数に達したら出現しない() {
    let mut game = factory(&ENOUGH);
    game.stage.max_nodes = ENOUGH.len() + 2;
    let grown: Vec<bool> = (0..4).map(|_| spawn(&mut game).is_some()).collect();
    assert_eq!(grown, [true, true, false, false]);
}

#[test]
fn 週末になった刻みでは出現しない() {
    let mut game = factory(&ENOUGH);
    game.balance.day_seconds = 1.0;
    game.balance.days_per_week = 1;
    game.day_timer = 1.0;
    assert!(spawn(&mut game).is_none());
    assert_eq!(game.phase(), Phase::Upgrade);

    game.choose_upgrade(Upgrade::ConveyorStock).unwrap();
    game.balance.day_seconds = f64::INFINITY;
    game.step();
    assert_eq!(game.nodes().len(), ENOUGH.len() + 1, "次の週に出る");
}

#[test]
fn 最初に出るノードは必ず仕入れになる() {
    for seed in 0..50 {
        let mut game = real_game(seed);
        assert_eq!(spawn(&mut game).unwrap().kind, Supply, "シード {seed}");
    }

    // 能力が足りない工程があっても、最初は仕入れを優先する
    let lacking = [
        (Supply, 1.0),
        (Process, 0.5),
        (Packing, 5.0),
        (Shipping, 0.5),
    ];
    let mut game = factory(&lacking);
    game.has_spawned = false;
    assert_eq!(possible_kinds(&game), HashSet::from([Supply]));
    spawn(&mut game);
    assert_eq!(
        possible_kinds(&game),
        HashSet::from([Packing]),
        "2つ目からは不足を優先する"
    );
}

#[test]
fn 最初の出現を見送ったら_次も仕入れになる() {
    let mut game = factory(&ENOUGH);
    game.has_spawned = false;
    game.balance.spawn_min_distance = f64::INFINITY;
    assert!(spawn(&mut game).is_none());
    game.balance.spawn_min_distance = 0.0;
    assert_eq!(possible_kinds(&game), HashSet::from([Supply]));
}

#[test]
fn 能力が足りなければ_最も足りない工程を必ず出す() {
    for (nodes, expected) in [
        // 1.1 倍未満なのは梱包だけ
        (
            vec![
                (Supply, 1.0),
                (Process, 0.5),
                (Packing, 1.0),
                (Shipping, 0.8),
            ],
            Packing,
        ),
        // どれも足りないが、梱包が最も小さい
        (
            vec![
                (Supply, 1.0),
                (Process, 1.25),
                (Packing, 2.0),
                (Shipping, 1.0),
            ],
            Packing,
        ),
        (
            vec![
                (Supply, 1.0),
                (Process, 2.0),
                (Packing, 1.25),
                (Shipping, 1.0),
            ],
            Process,
        ),
        (
            vec![
                (Supply, 1.0),
                (Process, 1.0),
                (Packing, 1.25),
                (Shipping, 2.0),
            ],
            Shipping,
        ),
        // 1つもない工程
        (
            vec![(Supply, 1.0), (Process, 0.5), (Packing, 0.5)],
            Shipping,
        ),
        // 仕入れも合計で比べる
        (
            vec![
                (Supply, 1.0),
                (Supply, 1.0),
                (Process, 0.5),
                (Packing, 0.4),
                (Shipping, 0.4),
            ],
            Process,
        ),
    ] {
        let kinds = possible_kinds(&factory(&nodes));
        assert_eq!(kinds, HashSet::from([expected]), "{nodes:?}");
    }
}

#[test]
fn 同じ種類の能力は合計で比べる() {
    let one = [
        (Supply, 1.0),
        (Process, 0.5),
        (Packing, 1.25),
        (Shipping, 0.5),
    ];
    assert_eq!(possible_kinds(&factory(&one)), HashSet::from([Packing]));

    let two = [&one[..], &[(Packing, 1.25)]].concat();
    assert_eq!(
        possible_kinds(&factory(&two)).len(),
        4,
        "足りているので抽選"
    );
}

#[test]
fn 能力にはカイゼンの倍率を含める() {
    let mut game = factory(&[
        (Supply, 1.0),
        (Process, 1.0),
        (Packing, 1.0),
        (Shipping, 0.95),
    ]);
    assert_eq!(possible_kinds(&game), HashSet::from([Process]));
    game.work_speed.process = 2.0;
    assert_eq!(possible_kinds(&game), HashSet::from([Packing]));
    game.work_speed.packing = 2.0;
    assert_eq!(possible_kinds(&game), HashSet::from([Shipping]));
    game.work_speed.shipping = 2.0;
    assert_eq!(possible_kinds(&game).len(), 4);
}

#[test]
fn 出荷の能力には_トラックに積める数を含める() {
    let mut game = factory(&[
        (Supply, 1.0),
        (Process, 0.5),
        (Packing, 0.5),
        (Shipping, 2.0),
    ]);
    game.balance.truck_capacity = 2;
    assert_eq!(possible_kinds(&game), HashSet::from([Shipping]));
    game.balance.truck_capacity = 3;
    assert_eq!(possible_kinds(&game).len(), 4);
    // 満載にならない分を割り引く
    game.balance.truck_load_ratio = 0.7;
    assert_eq!(possible_kinds(&game), HashSet::from([Shipping]));
}

/// `times` 回抽選して、種類ごとに出た回数を数える。
fn count_kinds(game: &mut Game, times: usize) -> [usize; 4] {
    let drawn: Vec<_> = (0..times).filter_map(|_| game.draw_kind()).collect();
    [Supply, Process, Packing, Shipping].map(|kind| drawn.iter().filter(|&&k| k == kind).count())
}

fn assert_counts(actual: [usize; 4], expected: [usize; 4]) {
    let near = actual
        .iter()
        .zip(expected)
        .all(|(a, e)| a.abs_diff(e) <= e / 10);
    assert!(near, "{actual:?} ≠ {expected:?}");
}

#[test]
fn 能力が足りていれば重みどおりに抽選する() {
    let mut game = factory(&ENOUGH);
    assert_counts(count_kinds(&mut game, 10_000), [4000, 3000, 2000, 1000]);
}

#[test]
fn 直前に出たのが仕入れなら_仕入れを除いて抽選する() {
    let mut nodes = ENOUGH;
    nodes.rotate_left(1);
    let mut game = factory(&nodes);
    assert_eq!(game.nodes().last().unwrap().kind, Supply);
    assert_counts(count_kinds(&mut game, 6000), [0, 3000, 2000, 1000]);
}

#[test]
fn 種類ごとの範囲の全体から位置を選ぶ() {
    let mut game = factory(&[]);
    for &kind in Difficulty::Easy.flow() {
        let area = game.balance.spawn_areas[&kind];
        let (xs, ys): (Vec<f64>, Vec<f64>) =
            (0..1000).map(|_| game.draw_position(kind).unwrap()).unzip();
        for (values, min, max) in [(xs, area.min_x, area.max_x), (ys, area.min_y, area.max_y)] {
            let low = values.iter().copied().fold(f64::INFINITY, f64::min);
            let high = values.iter().copied().fold(f64::NEG_INFINITY, f64::max);
            let edge = (max - min) * 0.02;
            assert!((min..min + edge).contains(&low), "{kind:?} {low}");
            assert!((max - edge..=max).contains(&high), "{kind:?} {high}");
        }
    }
}

#[test]
fn 既存のノードから決められた距離以上離す() {
    // 出荷の範囲を、既存のノードから 90 離れた1点だけにする
    let mut game = factory(&[(Supply, 1.0)]);
    let area = game.balance.spawn_areas.get_mut(&Shipping).unwrap();
    (area.min_x, area.max_x) = (54.0, 54.0);
    (area.min_y, area.max_y) = (72.0, 72.0);
    game.balance.spawn_min_distance = 90.0;
    assert_eq!(game.draw_position(Shipping), Some((54.0, 72.0)), "ちょうど");
    game.balance.spawn_min_distance = 90.1;
    assert_eq!(game.draw_position(Shipping), None);
}

/// 左と上に長い札と、中心の図形からなる見た目。
fn signboard() -> Vec<Area> {
    let area = |min_x, max_x, min_y, max_y| Area {
        min_x,
        max_x,
        min_y,
        max_y,
    };
    vec![
        area(-10.0, 10.0, -10.0, 10.0),
        area(-50.0, -5.0, -20.0, -15.0),
    ]
}

#[test]
fn 図形や名札が_既存のノードのものと重なる場所を避ける() {
    let mut game = factory(&[(Supply, 1.0)]);
    game.balance.node_footprint = signboard();
    for (x, y, open, why) in [
        (0.0, 0.0, false, "同じ場所"),
        (20.0, -12.0, true, "図形どうしが、ちょうど接する"),
        (19.9, -12.0, false, "図形どうしが重なる"),
        (-20.0, 12.0, true, "図形どうしが、反対側でちょうど接する"),
        (
            0.0,
            30.0,
            true,
            "新しい名札が、既存の図形の下にちょうど接する",
        ),
        (
            0.0,
            -30.0,
            true,
            "新しい図形が、既存の名札の上にちょうど接する",
        ),
        (0.0, 29.9, false, "新しい名札が、既存の図形の下に重なる"),
        (20.0, 0.0, false, "名札どうしが重なる"),
        (40.0, 20.0, false, "新しい名札が、既存の図形に重なる"),
        (60.0, 20.0, true, "新しい名札が、既存の図形にちょうど接する"),
        (-40.0, -20.0, false, "既存の名札に、新しい図形が重なる"),
        (-40.0, 20.0, true, "名札のない側なら、近くてもよい"),
    ] {
        assert_eq!(game.is_open(x, y), open, "({x}, {y}) {why}");
    }
}

#[test]
fn ラインから決められた距離以上離す() {
    let mut game = factory(&[(Supply, 1.0), (Process, 1.0)]);
    game.balance.node_footprint.clear();
    game.balance.spawn_line_clearance = 45.0;
    node_mut(&mut game, "n2").x = 300.0;
    assert!(game.is_open(150.0, 0.0), "ラインがなければ避けない");
    game.connect(&id("n1"), &id("n2")).unwrap();
    for (x, y, open, why) in [
        (150.0, 45.0, true, "ちょうど"),
        (150.0, -44.9, false, "近い"),
        (-44.9, 0.0, false, "送り元の先でも、端に近い"),
        (-45.0, 0.0, true, "送り元の先で、離れている"),
        (327.0, 36.0, true, "送り先の先で、斜めにちょうど"),
        (326.0, 36.0, false, "送り先の先で、斜めに近い"),
    ] {
        assert_eq!(game.is_open(x, y), open, "({x}, {y}) {why}");
    }
}

#[test]
fn 重ならない場所があれば_そこを選ぶ() {
    let mut game = factory(&[(Supply, 1.0), (Process, 1.0)]);
    node_mut(&mut game, "n2").x = 1000.0;
    game.connect(&id("n1"), &id("n2")).unwrap();
    let area = game.balance.spawn_areas.get_mut(&Shipping).unwrap();
    (area.min_x, area.max_x) = (300.0, 700.0);
    (area.min_y, area.max_y) = (0.0, 200.0);
    for seed in 0..200 {
        game.rng = Rng::new(seed);
        let (_, y) = game.draw_position(Shipping).unwrap();
        assert!(y >= game.balance.spawn_line_clearance, "{seed}: {y}");
    }
}

#[test]
fn 重ならない場所がなければ_離れている最初の場所で妥協する() {
    let mut game = factory(&[(Supply, 1.0), (Process, 1.0)]);
    node_mut(&mut game, "n2").x = 300.0;
    game.connect(&id("n1"), &id("n2")).unwrap();
    game.balance.spawn_max_attempts = 5;
    let first = {
        let mut plain = game.clone();
        plain.balance.spawn_line_clearance = 0.0;
        plain.balance.node_footprint.clear();
        plain.draw_position(Shipping)
    };
    let mut expected = game.rng.clone();
    game.balance.spawn_line_clearance = f64::INFINITY;
    assert!(first.is_some());
    assert_eq!(game.draw_position(Shipping), first);
    for _ in 0..5 {
        expected.unit();
        expected.unit();
    }
    assert_eq!(game.rng, expected, "決められた回数まで探してから妥協する");
}

#[test]
fn 置き場所は決められた回数まで探す() {
    let mut game = factory(&ENOUGH);
    game.balance.spawn_min_distance = f64::INFINITY;
    game.balance.spawn_max_attempts = 5;
    let mut expected = game.rng.clone();
    assert_eq!(game.draw_position(Packing), None);
    for _ in 0..5 {
        expected.unit();
        expected.unit();
    }
    assert_eq!(game.rng, expected, "1回ごとに x と y を抽選する");
}

#[test]
fn 置けなければ見送り_次の出現時刻にやり直す() {
    let mut game = factory(&ENOUGH);
    game.balance.spawn_min_distance = f64::INFINITY;
    let before = game.rng.clone();
    assert!(spawn(&mut game).is_none());
    assert_ne!(game.rng, before, "次は別の乱数になる");

    game.balance.spawn_min_distance = 0.0;
    run(&mut game, SPAWN - MARGIN);
    assert_eq!(game.nodes().len(), ENOUGH.len(), "次の時刻までは出ない");
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(game.nodes().len(), ENOUGH.len() + 1);
}

/// `kind` だけが出るゲーム。
fn only(kind: NodeKind) -> Game {
    let mut game = factory(&ENOUGH);
    game.balance.spawn_weights = BTreeMap::from([(kind, 1)]);
    let balance = &mut game.balance;
    balance.spawn_supply_interval = 4.0;
    balance.spawn_process_interval = 3.0;
    balance.spawn_packing_interval = 2.0;
    balance.truck_interval = 1.0;
    balance.default_max_cap = 6;
    balance.shipping_max_cap = 10;
    balance.upgrade_max_cap = 4;
    game
}

#[test]
fn 新しいノードは種類ごとの間隔と上限で_空の状態から始まる() {
    for (kind, interval, max_cap) in [
        (Supply, 4.0, 6),
        (Process, 3.0, 6),
        (Packing, 2.0, 6),
        (Shipping, 1.0, 10),
    ] {
        let node = spawn(&mut only(kind)).unwrap();
        assert_eq!(
            (node.kind, node.interval, node.max_cap),
            (kind, interval, max_cap)
        );
        assert_eq!((node.stored(), node.overflow), (0, 0.0));
    }
}

#[test]
fn 新しい仕入れの間隔は週に応じて短くなり_下限で止まる() {
    for (week, expected) in [(1, 4.0), (2, 3.6), (3, 3.24), (5, 2.6244), (6, 2.5)] {
        let mut game = only(Supply);
        game.stage.supply_weekly_factor = 0.9;
        game.balance.supply_interval_min = 2.5;
        game.week = week;
        let interval = spawn(&mut game).unwrap().interval;
        assert!((interval - expected).abs() < 1e-9, "{week}週目: {interval}");
    }
    // ほかの工程は週が進んでも変わらない
    let mut game = only(Process);
    game.stage.supply_weekly_factor = 0.9;
    game.week = 5;
    assert_eq!(spawn(&mut game).unwrap().interval, 3.0);
}

#[test]
fn バッファ増設のあとに出るノードも上限が増える() {
    for (kind, max_cap) in [(Supply, 14), (Process, 14), (Packing, 14), (Shipping, 18)] {
        let mut game = only(kind);
        for _ in 0..2 {
            game.phase = Phase::Upgrade;
            game.offers = vec![Upgrade::BufferExpand];
            game.choose_upgrade(Upgrade::BufferExpand).unwrap();
        }
        assert_eq!(spawn(&mut game).unwrap().max_cap, max_cap, "{kind:?}");
    }
}

#[test]
fn 実際の数値で上限数まで出現し_重ならず_id_も重複しない() {
    let games = Difficulty::ALL.map(|level| (0..30).map(move |seed| real_game_of(level, seed)));
    for mut game in games.into_iter().flatten() {
        let initial = game.nodes().len();
        for _ in 0..40 {
            spawn(&mut game);
        }
        let nodes = game.nodes();
        assert_eq!(
            nodes.len(),
            game.stage.max_nodes,
            "置けない回があっても続ける"
        );
        let ids: HashSet<_> = nodes.iter().map(|node| &node.id).collect();
        assert_eq!(ids.len(), nodes.len());
        for (i, node) in nodes.iter().enumerate().skip(initial) {
            let area = game.balance.spawn_areas[&node.kind];
            assert!((area.min_x..=area.max_x).contains(&node.x));
            assert!((area.min_y..=area.max_y).contains(&node.y));
            let gap = game.balance.spawn_min_distance;
            assert!(
                nodes[..i]
                    .iter()
                    .all(|other| node.distance_to(other) >= gap)
            );
        }
    }
}

#[test]
fn 難では_組立も出て_易では出ない() {
    let kinds = |difficulty| -> HashSet<NodeKind> {
        (0..30)
            .flat_map(|seed| {
                let mut game = real_game_of(difficulty, seed);
                for _ in 0..40 {
                    spawn(&mut game);
                }
                game.nodes.into_iter().map(|node| node.kind)
            })
            .collect()
    };
    assert_eq!(kinds(Difficulty::Hard), HashSet::from(NodeKind::ALL));
    assert!(!kinds(Difficulty::Easy).contains(&Assembly));
}

#[test]
fn 難では_組立の能力が足りなければ_組立を優先して出す() {
    let mut game = real_game_of(Difficulty::Hard, 1);
    game.has_spawned = true;
    for node in &mut game.nodes {
        node.interval = if node.kind == Assembly { 5.0 } else { 1.0 };
    }
    assert_eq!(possible_kinds(&game), HashSet::from([Assembly]));
    game.work_speed.assembly = 100.0;
    assert_ne!(possible_kinds(&game), HashSet::from([Assembly]));
}

#[test]
fn 新しい組立は_難の数値で始まる() {
    let mut game = real_game_of(Difficulty::Hard, 1);
    game.has_spawned = true;
    for node in &mut game.nodes {
        node.interval = if node.kind == Assembly { 5.0 } else { 1.0 };
    }
    game.balance.spawn_assembly_interval = Some(1.7);
    let node = spawn(&mut game).unwrap();
    assert_eq!(
        (node.kind, node.interval, node.max_cap),
        (Assembly, 1.7, game.balance.default_max_cap)
    );
}

#[test]
fn 同じシードなら同じ順に出て_シードが違えば順番が変わる() {
    let kinds = |seed| {
        let mut game = real_game(seed);
        for _ in 0..40 {
            spawn(&mut game);
        }
        let kinds: Vec<_> = game.nodes().iter().map(|node| node.kind).collect();
        (kinds, game)
    };
    assert_eq!(kinds(3), kinds(3));
    let orders: HashSet<_> = (0..30).map(|seed| kinds(seed).0).collect();
    assert!(orders.len() > 5, "{}通り", orders.len());
}

#[test]
fn 本番の数値で_出現の時刻が刻みからずれない() {
    let interval = GameConfig::embedded(Difficulty::Easy)
        .unwrap()
        .balance
        .node_spawn_interval_seconds;
    let mut game = factory(&ENOUGH);
    game.balance.node_spawn_interval_seconds = interval;
    game.balance.node_spawn_weekly_reduction = 0.0;
    game.spawn_timer = interval;
    for count in ENOUGH.len()..ENOUGH.len() + 20 {
        for _ in 1..ticks(interval) {
            game.step();
        }
        assert_eq!(game.nodes().len(), count);
        game.step();
        assert_eq!(game.nodes().len(), count + 1);
    }
}

#[test]
fn 足りなさが同じなら_前の工程を先に出す() {
    // 仕入れ1に対して、後工程はどれも半分しかこなせない
    let mut game = factory(&[
        (Supply, 1.0),
        (Shipping, 2.0),
        (Packing, 2.0),
        (Process, 2.0),
    ]);
    assert_eq!(spawn(&mut game).unwrap().kind, Process);
}

/// ノードの種類と位置。予告と比べる。
fn place(node: &Node) -> Upcoming {
    Upcoming {
        kind: node.kind,
        x: node.x,
        y: node.y,
    }
}

/// 次のノードを予告するところまで進める。
fn preview(game: &mut Game) -> Option<Upcoming> {
    run(game, SPAWN - PREVIEW + MARGIN);
    game.upcoming().copied()
}

#[test]
fn 出る前の決められた時間だけ_種類と位置を予告する() {
    let mut game = factory(&ENOUGH);
    run(&mut game, SPAWN - PREVIEW - MARGIN);
    assert_eq!(game.upcoming(), None, "まだ早い");
    run(&mut game, 2.0 * MARGIN);
    let upcoming = *game.upcoming().unwrap();

    run(&mut game, PREVIEW - 2.0 * MARGIN);
    assert_eq!(game.upcoming(), Some(&upcoming), "途中で変えない");
    assert_eq!(game.nodes().len(), ENOUGH.len(), "まだノードではない");
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(place(&game.nodes()[ENOUGH.len()]), upcoming);
    assert_eq!(game.upcoming(), None, "出たら、次の予告まで待つ");
}

#[test]
fn 実際の数値でも_いつも予告したとおりに出る() {
    for difficulty in Difficulty::ALL {
        for seed in 0..10 {
            let mut game = real_game_of(difficulty, seed);
            let mut announced = None;
            let mut spawned = 0;
            for _ in 0..ticks(400.0) {
                let count = game.nodes().len();
                game.step();
                if let Some(node) = game.nodes().get(count) {
                    assert_eq!(Some(place(node)), announced, "{difficulty:?} {seed}");
                    spawned += 1;
                }
                announced = game.upcoming().copied();
            }
            assert!(spawned >= 10, "{difficulty:?} {seed}: {spawned}");
        }
    }
}

#[test]
fn 予告のあとに近くへラインを引いても_予告したとおりに出る() {
    let mut game = factory(&[(Supply, 1.0), (Process, 1.0)]);
    game.balance.spawn_line_clearance = 45.0;
    let upcoming = preview(&mut game).unwrap();
    for (name, x) in [("n1", upcoming.x - 200.0), ("n2", upcoming.x + 200.0)] {
        let node = node_mut(&mut game, name);
        (node.x, node.y) = (x, upcoming.y);
    }
    game.connect(&id("n1"), &id("n2")).unwrap();
    assert!(!game.is_open(upcoming.x, upcoming.y));
    run(&mut game, PREVIEW);
    assert_eq!(place(&game.nodes()[2]), upcoming);
}

#[test]
fn 予告のあとに週が変わっても_間隔と上限は出るときの値になる() {
    let mut game = only(Supply);
    game.stage.supply_weekly_factor = 0.5;
    game.balance.supply_interval_min = 0.1;
    let upcoming = preview(&mut game).unwrap();

    game.phase = Phase::Upgrade;
    game.offers = vec![Upgrade::BufferExpand];
    run(&mut game, 2.0 * PREVIEW);
    assert_eq!(game.nodes().len(), ENOUGH.len(), "週末は時間が止まる");
    assert_eq!(game.upcoming(), Some(&upcoming));

    game.choose_upgrade(Upgrade::BufferExpand).unwrap();
    assert_eq!(game.upcoming(), Some(&upcoming));
    run(&mut game, PREVIEW);
    let node = &game.nodes()[ENOUGH.len()];
    assert_eq!(place(node), upcoming);
    assert_eq!((node.interval, node.max_cap), (2.0, 10));
}

#[test]
fn 予告のあとに工程の能力が変わっても_予告した種類が出る() {
    let mut game = factory(&[
        (Supply, 1.0),
        (Process, 2.0),
        (Packing, 0.5),
        (Shipping, 0.5),
    ]);
    assert_eq!(preview(&mut game).unwrap().kind, Process);
    game.work_speed.process = 100.0;
    game.work_speed.packing = 0.01;
    run(&mut game, PREVIEW);
    assert_eq!(game.nodes()[4].kind, Process);
}

#[test]
fn 置けずに見送る回は_予告せず_やり直しもしない() {
    let mut game = factory(&ENOUGH);
    game.balance.spawn_min_distance = f64::INFINITY;
    assert_eq!(preview(&mut game), None);
    // 途中で場所が空いても、次の回まで待つ
    game.balance.spawn_min_distance = 0.0;
    let decided = game.rng.clone();
    run(&mut game, PREVIEW - 2.0 * MARGIN);
    assert_eq!(game.upcoming(), None);
    assert_eq!(game.rng, decided, "1回に1度だけ探す");
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(game.nodes().len(), ENOUGH.len());

    assert!(preview(&mut game).is_some());
    run(&mut game, PREVIEW);
    assert_eq!(game.nodes().len(), ENOUGH.len() + 1);
}

#[test]
fn ステージの上限数に達したら_予告もしない() {
    let mut game = factory(&ENOUGH);
    game.stage.max_nodes = ENOUGH.len() + 1;
    assert!(preview(&mut game).is_some());
    run(&mut game, PREVIEW);
    assert_eq!(game.nodes().len(), ENOUGH.len() + 1);
    assert_eq!(preview(&mut game), None);
}

#[test]
fn 予告の時間が間隔と同じでも_0でも_決められた時刻に出る() {
    for seconds in [SPAWN_MIN, 0.0] {
        let mut game = factory(&ENOUGH);
        game.balance.spawn_preview_seconds = seconds;
        game.week = 9;
        spawn(&mut game);
        for count in 1..=5 {
            run(&mut game, SPAWN_MIN - MARGIN);
            assert_eq!(game.nodes().len(), ENOUGH.len() + count, "{seconds}秒");
            assert_eq!(game.upcoming().is_some(), seconds > 0.0, "{seconds}秒");
            run(&mut game, MARGIN);
        }
    }
}

#[test]
fn 予告の間は_つなぐ相手にならない() {
    let mut game = only(Process);
    let before = game.connection_candidates(&id("n1"));
    assert!(preview(&mut game).is_some());
    assert_eq!(game.connection_candidates(&id("n1")), before);
    run(&mut game, PREVIEW);
    assert_eq!(
        game.connection_candidates(&id("n1")).len(),
        before.len() + 1
    );
}
