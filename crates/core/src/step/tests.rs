use crate::config::GameConfig;
use crate::difficulty::Difficulty;
use crate::item::{InTransit, ItemId, ItemKind};
use crate::node::{Node, NodeKind};
use crate::state::{Game, Phase};
use crate::step::TICK_SECONDS;
use crate::tests::{
    CAP, DISPATCH, INTERVAL, SPEED, game_of, game_with, id, in_transit, item, node, node_mut, run,
    store, ticks,
};

/// 間隔ちょうどの前後を見分けるための、わずかな時間（秒）。
const MARGIN: f64 = 0.1;
/// 十分に長い時間（秒）。間隔の整数倍を避け、止まるはずのタイマーが動けば気づけるようにする。
const LONG: f64 = 30.3;

/// 納品のトラックが `load` 個ずつ積んで来る、仕入れだけのゲーム。
fn delivered(load: u32) -> Game {
    let mut game = game_with(&[("s", NodeKind::Supply, 0.0)]);
    game.balance.supply_truck_load = load;
    game
}

#[test]
fn 納品のトラックは_積んだ数の分の間隔で来て_原材料をまとめて下ろす() {
    let mut game = delivered(3);
    node_mut(&mut game, "s").max_cap = 100;
    run(&mut game, INTERVAL - MARGIN);
    assert_eq!(node(&game, "s").stored(), 0);
    run(&mut game, 2.0 * MARGIN);
    let raw = |n| item(n, ItemKind::Raw);
    assert_eq!(
        node(&game, "s").output,
        [1, 2, 3].map(raw),
        "最初の1台は、1個分の時間で来る"
    );
    run(&mut game, INTERVAL * 3.0 - 2.0 * MARGIN);
    assert_eq!(node(&game, "s").stored(), 3);
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(node(&game, "s").output, [1, 2, 3, 4, 5, 6].map(raw));
    run(&mut game, INTERVAL * 30.0);
    assert_eq!(node(&game, "s").stored(), 36, "平均では、1個ずつと同じ");
}

#[test]
fn 上限に達すると仕入れが止まる() {
    let mut game = game_with(&[("s", NodeKind::Supply, 0.0)]);
    run(&mut game, LONG);
    assert_eq!(node(&game, "s").stored(), CAP as usize);
}

#[test]
fn 納品のトラックは_満杯でも時間どおりに来て_空きの分だけ下ろす() {
    let mut game = delivered(3);
    let visits = |game: &Game| (node(game, "s").visits, node(game, "s").moved);
    run(&mut game, INTERVAL * 7.0 + MARGIN);
    assert_eq!(node(&game, "s").stored(), CAP as usize);
    assert_eq!(visits(&game), (3, 0), "満杯なら、1個も下ろさない");

    node_mut(&mut game, "s").output.drain(..2);
    run(&mut game, INTERVAL * 3.0 - 2.0 * MARGIN);
    assert_eq!(node(&game, "s").stored(), CAP as usize - 2);
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(visits(&game), (4, 2), "空いてから数え直さない");
    let numbers: Vec<u64> = node(&game, "s").output.iter().map(|i| i.id.0).collect();
    assert_eq!(numbers, [3, 4, 5, 6, 7, 8]);
    assert_eq!(game.next_item_id, 9, "残りは、仕入れた数に入れない");
}

#[test]
fn 生産_組立_梱包は_それぞれの物資を作る() {
    for (kind, before, after) in [
        (NodeKind::Process, ItemKind::Raw, ItemKind::Processed),
        (NodeKind::Assembly, ItemKind::Processed, ItemKind::Assembled),
        (NodeKind::Packing, ItemKind::Processed, ItemKind::Packed),
        (NodeKind::Packing, ItemKind::Assembled, ItemKind::Packed),
    ] {
        let mut game = game_with(&[("a", kind, 0.0)]);
        node_mut(&mut game, "a").input.push_back(item(7, before));
        run(&mut game, INTERVAL - MARGIN);
        assert_eq!(node(&game, "a").input, [item(7, before)]);
        assert!(node(&game, "a").output.is_empty());
        run(&mut game, 2.0 * MARGIN);
        assert!(node(&game, "a").input.is_empty());
        assert_eq!(node(&game, "a").output, [item(7, after)]);
    }
}

#[test]
fn 同時に加工するのは1個だけで_届いた順に進める() {
    let mut game = game_with(&[("p", NodeKind::Process, 0.0)]);
    node_mut(&mut game, "p").input = [1, 2].map(|n| item(n, ItemKind::Raw)).into();
    run(&mut game, INTERVAL + MARGIN);
    assert_eq!(node(&game, "p").output, [item(1, ItemKind::Processed)]);
    assert_eq!(node(&game, "p").input, [item(2, ItemKind::Raw)]);
    run(&mut game, INTERVAL);
    assert_eq!(node(&game, "p").output.len(), 2);
}

#[test]
fn 入力がない間は加工の時間を貯めない() {
    let mut game = game_with(&[("a", NodeKind::Process, 0.0)]);
    node_mut(&mut game, "a").work_timer = INTERVAL / 2.0;
    run(&mut game, LONG);
    let raw = item(1, ItemKind::Raw);
    node_mut(&mut game, "a").input.push_back(raw);
    run(&mut game, INTERVAL - MARGIN);
    assert_eq!(node(&game, "a").input.len(), 1);
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(node(&game, "a").input.len(), 0);
}

#[test]
fn トラックは間隔ごとに来て_積める数まで_届いた順に積む() {
    let mut game = game_with(&[("t", NodeKind::Shipping, 0.0)]);
    game.balance.truck_capacity = 3;
    store(&mut game, "t", 5);
    run(&mut game, INTERVAL - MARGIN);
    assert_eq!(game.shipped_count(), 0, "来るまでは出荷しない");
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(game.shipped_count(), 3);
    let rest = [3, 4].map(|n| item(n, ItemKind::Raw));
    assert_eq!(node(&game, "t").input, rest, "残りは次を待つ");
    assert!(node(&game, "t").output.is_empty());
    run(&mut game, INTERVAL);
    assert_eq!(game.shipped_count(), 5, "足りなくても、待たずに去る");
    assert_eq!(node(&game, "t").stored(), 0);
}

#[test]
fn トラックは荷物がなくても_時間どおりに来る() {
    let mut game = game_with(&[("t", NodeKind::Shipping, 0.0)]);
    run(&mut game, INTERVAL * 3.0 + INTERVAL / 2.0);
    let visits = |game: &Game| (node(game, "t").visits, node(game, "t").moved);
    assert_eq!(visits(&game), (3, 0));
    store(&mut game, "t", 1);
    run(&mut game, INTERVAL / 2.0 - MARGIN);
    assert_eq!(game.shipped_count(), 0);
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(game.shipped_count(), 1, "届いてから数え直さない");
    assert_eq!(visits(&game), (4, 1));
}

#[test]
fn 出荷した数を_ノードごとに数える() {
    let mut game = game_with(&[
        ("t1", NodeKind::Shipping, 0.0),
        ("t2", NodeKind::Shipping, 100.0),
        ("k", NodeKind::Packing, 200.0),
    ]);
    store(&mut game, "t1", 3);
    store(&mut game, "t2", 1);
    store(&mut game, "k", 2);
    run(&mut game, INTERVAL * 2.0 + MARGIN);
    let counts: Vec<u32> = game.nodes().iter().map(|node| node.shipped).collect();
    assert_eq!(counts, [2, 1, 0], "加工では数えない");
    assert_eq!(game.shipped_count(), 3);
}

#[test]
fn 物資は速さどおりにラインを進んで届く() {
    let mut game = game_with(&[
        ("p", NodeKind::Process, 0.0),
        ("k", NodeKind::Packing, SPEED * 2.0),
    ]);
    game.connect(&id("p"), &id("k")).unwrap();
    let sent = item(5, ItemKind::Processed);
    node_mut(&mut game, "p").output.push_back(sent);

    run(&mut game, DISPATCH + MARGIN);
    assert_eq!(node(&game, "p").stored(), 0);
    assert_eq!(game.lines()[0].items[0].item, sent);
    let start = game.lines()[0].items[0].progress;
    run(&mut game, 1.0);
    let moved = game.lines()[0].items[0].progress - start;
    assert!((moved - 0.5).abs() < 1e-9, "2秒の道のりを1秒進む: {moved}");

    run(&mut game, 1.0 - 2.0 * MARGIN);
    assert_eq!(in_transit(&game), 1, "到着の直前");
    assert_eq!(node(&game, "k").stored(), 0);
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(in_transit(&game), 0);
    assert_eq!(node(&game, "k").input, [sent]);
}

#[test]
fn 送り出しは間隔ごとに最大1個で_先に出来たものから送る() {
    let mut game = game_with(&[
        ("p", NodeKind::Process, 0.0),
        ("k", NodeKind::Packing, SPEED * 100.0),
    ]);
    game.connect(&id("p"), &id("k")).unwrap();
    node_mut(&mut game, "p").output = [1, 2, 3].map(|n| item(n, ItemKind::Processed)).into();

    run(&mut game, DISPATCH - MARGIN);
    assert_eq!(in_transit(&game), 0);
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(in_transit(&game), 1);
    run(&mut game, DISPATCH);
    let order: Vec<u64> = game.lines()[0].items.iter().map(|t| t.item.id.0).collect();
    assert_eq!(order, [1, 2]);
}

#[test]
fn 間隔が刻みで割り切れなくても_回数がずれない() {
    let interval = 0.11;
    let seconds = interval * 100.5;

    let mut game = game_with(&[("t", NodeKind::Shipping, 0.0)]);
    let shipping = node_mut(&mut game, "t");
    shipping.interval = interval;
    shipping.input = (1..=200).map(|n| item(n, ItemKind::Packed)).collect();
    run(&mut game, seconds);
    assert_eq!(game.shipped_count(), 100);

    let mut game = game_with(&[
        ("p", NodeKind::Process, 0.0),
        ("k", NodeKind::Packing, SPEED * 100.0),
    ]);
    game.connect(&id("p"), &id("k")).unwrap();
    game.balance.dispatch_interval = interval;
    node_mut(&mut game, "k").max_cap = 200;
    node_mut(&mut game, "p").output = (1..=200).map(|n| item(n, ItemKind::Processed)).collect();
    run(&mut game, seconds);
    assert_eq!(in_transit(&game), 100);
}

#[test]
fn ラインがなければ物資は送り元に残る() {
    let mut game = game_with(&[
        ("p", NodeKind::Process, 0.0),
        ("k", NodeKind::Packing, 100.0),
    ]);
    let made = item(1, ItemKind::Processed);
    node_mut(&mut game, "p").output.push_back(made);
    run(&mut game, LONG);
    assert_eq!(node(&game, "p").output, [made]);
    assert_eq!(node(&game, "k").stored(), 0);
}

#[test]
fn 作った物資は同じ刻みで送り出せる() {
    let mut game = chain();
    let supply = node_mut(&mut game, "s");
    supply.work_timer = INTERVAL;
    supply.dispatch_timer = DISPATCH;
    game.step();
    assert_eq!(node(&game, "s").stored(), 0);
    assert_eq!(in_transit(&game), 1);
}

#[test]
fn 届いた物資は同じ刻みから加工が始まる() {
    let mut game = chain();
    game.lines[0].items.push_back(InTransit {
        item: item(1, ItemKind::Raw),
        progress: 0.999,
    });
    game.step();
    assert_eq!(node(&game, "p").input.len(), 1);
    assert_eq!(node(&game, "p").work_timer, TICK_SECONDS);
}

/// 4工程を1本ずつつないだゲーム。
fn chain() -> Game {
    let mut game = game_with(&[
        ("s", NodeKind::Supply, 0.0),
        ("p", NodeKind::Process, 100.0),
        ("k", NodeKind::Packing, 200.0),
        ("t", NodeKind::Shipping, 300.0),
    ]);
    for (from, to) in [("s", "p"), ("p", "k"), ("k", "t")] {
        game.connect(&id(from), &id(to)).unwrap();
    }
    game
}

#[test]
fn 一個が形を変えながら仕入れから出荷まで届く() {
    let mut game = chain();
    // 作り終える時刻と送り出す時刻をずらし、各工程に留まる間も観測できるようにする
    node_mut(&mut game, "s").work_timer = DISPATCH / 2.0;
    for name in ["p", "k"] {
        node_mut(&mut game, name).interval = INTERVAL + DISPATCH / 2.0;
    }
    let first = ItemId(1);
    let mut seen = Vec::new();
    for _ in 0..1000 {
        game.step();
        if game.shipped_count() > 0 {
            break;
        }
        let stored = game.nodes().iter().flat_map(|n| {
            let place = n.id.0.clone();
            n.input
                .iter()
                .chain(&n.output)
                .map(move |i| (place.clone(), *i))
        });
        let moving = game
            .lines()
            .iter()
            .flat_map(|l| l.items.iter().map(|t| ("搬送".to_owned(), t.item)));
        let now = stored
            .chain(moving)
            .find(|(_, i)| i.id == first)
            .map(|(place, i)| (place, i.kind));
        if now.is_some() && seen.last() != now.as_ref() {
            seen.extend(now);
        }
    }
    let expected = [
        ("s", ItemKind::Raw),
        ("搬送", ItemKind::Raw),
        ("p", ItemKind::Raw),
        ("p", ItemKind::Processed),
        ("搬送", ItemKind::Processed),
        ("k", ItemKind::Processed),
        ("k", ItemKind::Packed),
        ("搬送", ItemKind::Packed),
        ("t", ItemKind::Packed),
    ]
    .map(|(place, kind)| (place.to_owned(), kind));
    assert_eq!(seen, expected);
    assert_eq!(game.shipped_count(), 1);
}

#[test]
fn 仕入れた数は常に出荷と保管と搬送中の合計に等しい() {
    let mut game = chain();
    for _ in 0..3000 {
        game.step();
        let supplied = game.next_item_id - 1;
        let stored: usize = game.nodes().iter().map(Node::stored).sum();
        let total = game.shipped_count() as usize + stored + in_transit(&game);
        assert_eq!(supplied, total as u64);
    }
    assert!(game.shipped_count() > 50);
}

#[test]
fn 難では_組立を通った物資が_出荷まで流れる() {
    let mut game = game_of(
        Difficulty::Hard,
        &[
            ("s", NodeKind::Supply, 0.0),
            ("p", NodeKind::Process, SPEED),
            ("a", NodeKind::Assembly, SPEED * 2.0),
            ("k", NodeKind::Packing, SPEED * 3.0),
            ("t", NodeKind::Shipping, SPEED * 4.0),
        ],
    );
    for (from, to) in [("s", "p"), ("p", "a"), ("a", "k"), ("k", "t")] {
        game.connect(&id(from), &id(to)).unwrap();
    }
    run(&mut game, LONG);
    assert!(game.shipped_count() > 10, "{}", game.shipped_count());
    let moving = |index: usize| game.lines()[index].items.front().map(|m| m.item.kind);
    let kinds: Vec<_> = (0..4).filter_map(moving).collect();
    assert_eq!(
        kinds,
        [
            ItemKind::Raw,
            ItemKind::Processed,
            ItemKind::Assembled,
            ItemKind::Packed
        ]
    );
}

#[test]
fn プレイ中以外は時間が進まない() {
    for phase in [Phase::Upgrade, Phase::Clear, Phase::GameOver] {
        let mut game = chain();
        run(&mut game, 5.0);
        game.phase = phase;
        let before = game.clone();
        run(&mut game, 5.0);
        assert_eq!(game, before);
    }
}

#[test]
fn 本番の数値で_作業と送り出しがちょうどの刻みで終わる() {
    let balance = GameConfig::embedded(Difficulty::Easy).unwrap().balance;
    // どちらの間隔も、20回分は刻みで割り切れる
    let times = 20;

    let interval = balance.spawn_supply_interval;
    let mut game = game_with(&[("s", NodeKind::Supply, 0.0)]);
    let supply = node_mut(&mut game, "s");
    supply.interval = interval;
    supply.max_cap = 100;
    for _ in 1..ticks(interval * f64::from(times)) {
        game.step();
    }
    assert_eq!(node(&game, "s").output.len(), 19);
    game.step();
    assert_eq!(node(&game, "s").output.len(), 20);

    let interval = balance.dispatch_interval;
    let mut game = game_with(&[
        ("p", NodeKind::Process, 0.0),
        ("k", NodeKind::Packing, SPEED * 100.0),
    ]);
    game.connect(&id("p"), &id("k")).unwrap();
    game.balance.dispatch_interval = interval;
    node_mut(&mut game, "k").max_cap = 100;
    node_mut(&mut game, "p").output = (1..=50).map(|n| item(n, ItemKind::Processed)).collect();
    for _ in 1..ticks(interval * f64::from(times)) {
        game.step();
    }
    assert_eq!(in_transit(&game), 19);
    game.step();
    assert_eq!(in_transit(&game), 20);
}
