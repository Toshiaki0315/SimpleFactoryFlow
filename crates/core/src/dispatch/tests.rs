use crate::item::ItemKind;
use crate::node::{Node, NodeKind};
use crate::state::Game;
use crate::tests::{CAP, DISPATCH, INTERVAL, game_with, id, in_transit, item, node, node_mut};

const FULL: usize = CAP as usize;

/// 仕入れ2つと生産3つ。`lines` の順に接続する。
fn branching(lines: &[(&str, &str)]) -> Game {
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
fn store(game: &mut Game, name: &str, count: usize) {
    let node = node_mut(game, name);
    let items = (0..count as u64).map(|n| item(n, ItemKind::Raw)).collect();
    if node.kind == NodeKind::Supply {
        node.output = items;
    } else {
        node.input = items;
    }
}

/// `names` のノードだけに送り出しの時刻を迎えさせ、物資が送られた先を返す。
fn send_from(game: &mut Game, names: &[&str]) -> Vec<String> {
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
fn send(game: &mut Game, times: usize) -> Vec<String> {
    (0..times).flat_map(|_| send_from(game, &["s1"])).collect()
}

#[test]
fn 二本なら接続した順に交互に送る() {
    // ノードを置いた順ではなく、接続した順になること
    let mut game = branching(&[("s1", "p2"), ("s1", "p1")]);
    assert_eq!(send(&mut game, 4), ["p2", "p1", "p2", "p1"]);
}

#[test]
fn 三本なら接続した順に一つずつ回す() {
    let mut game = branching(&[("s1", "p1"), ("s2", "p1"), ("s1", "p2"), ("s1", "p3")]);
    assert_eq!(send(&mut game, 5), ["p1", "p2", "p3", "p1", "p2"]);
}

#[test]
fn 送るものがない間は順番が進まない() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2")]);
    store(&mut game, "s1", 0);
    assert!(send(&mut game, 3).is_empty());
    store(&mut game, "s1", 2);
    assert_eq!(send(&mut game, 2), ["p1", "p2"]);
}

#[test]
fn 満杯のラインを飛ばし_次回は送ったラインの次から始める() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2"), ("s1", "p3")]);
    assert_eq!(send(&mut game, 1), ["p1"]);
    store(&mut game, "p2", FULL);
    assert_eq!(send(&mut game, 1), ["p3"], "p2 を飛ばす");
    store(&mut game, "p2", 0);
    assert_eq!(send(&mut game, 3), ["p1", "p2", "p3"], "p3 の次から");
}

#[test]
fn すべて満杯なら送らず_順番も進めない() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2")]);
    assert_eq!(send(&mut game, 1), ["p1"]);
    for name in ["p1", "p2"] {
        store(&mut game, name, FULL);
    }
    let waiting = node(&game, "s1").output.clone();
    assert!(send(&mut game, 3).is_empty());
    assert_eq!(node(&game, "s1").output, waiting, "物資は送り元に残る");

    for name in ["p1", "p2"] {
        store(&mut game, name, 0);
    }
    assert_eq!(send(&mut game, 2), ["p2", "p1"]);
}

#[test]
fn 満杯は保管数とそこへ搬送中の数の合計で決まる() {
    let mut game = branching(&[("s1", "p1"), ("s2", "p1")]);
    store(&mut game, "p1", FULL - 3);
    // 別のノードからの搬送中も数える
    assert_eq!(send_from(&mut game, &["s2"]), ["p1"]);
    assert_eq!(send_from(&mut game, &["s2"]), ["p1"]);
    assert_eq!(send(&mut game, 1), ["p1"], "残り1枠");
    assert!(send(&mut game, 1).is_empty(), "保管3と搬送中3で満杯");
    assert!(send_from(&mut game, &["s2"]).is_empty());
}

#[test]
fn ほかの送り先へ搬送中の数は満杯に数えない() {
    let mut game = branching(&[("s1", "p1"), ("s2", "p2")]);
    store(&mut game, "s2", FULL);
    for _ in 0..FULL {
        assert_eq!(send_from(&mut game, &["s2"]), ["p2"]);
    }
    assert_eq!(send(&mut game, 1), ["p1"]);
}

#[test]
fn 出荷で空いた枠へは_ノードの並び順によらず同じ刻みで送る() {
    for order in [["k", "t"], ["t", "k"]] {
        let mut game = game_with(&order.map(|name| match name {
            "k" => (name, NodeKind::Packing, 0.0),
            _ => (name, NodeKind::Shipping, 100.0),
        }));
        game.connect(&id("k"), &id("t")).unwrap();
        store(&mut game, "t", FULL);
        node_mut(&mut game, "t").work_timer = INTERVAL;
        let packing = node_mut(&mut game, "k");
        packing.output.push_back(item(99, ItemKind::Packed));
        packing.dispatch_timer = DISPATCH;
        game.step();
        assert_eq!(game.shipped_count(), 1, "{order:?}");
        assert_eq!(in_transit(&game), 1, "{order:?}");
    }
}

#[test]
fn 出力待ちも保管数に数える() {
    let mut game = branching(&[("s1", "p1")]);
    store(&mut game, "p1", FULL - 1);
    let made = item(99, ItemKind::Processed);
    node_mut(&mut game, "p1").output.push_back(made);
    assert!(send(&mut game, 1).is_empty());
}

#[test]
fn 残り1枠へ同時に送ろうとしても1個だけ送る() {
    let mut game = branching(&[("s1", "p1"), ("s2", "p1")]);
    store(&mut game, "p1", FULL - 1);
    send_from(&mut game, &["s1", "s2"]);
    assert_eq!(in_transit(&game), 1);
}

#[test]
fn ラインを追加すると送り元の順番だけが先頭に戻る() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2"), ("s2", "p1"), ("s2", "p2")]);
    assert_eq!(send(&mut game, 1), ["p1"]);
    assert_eq!(send_from(&mut game, &["s2"]), ["p1"]);

    game.connect(&id("s1"), &id("p3")).unwrap();
    assert_eq!(send(&mut game, 3), ["p1", "p2", "p3"]);
    assert_eq!(
        send_from(&mut game, &["s2"]),
        ["p2"],
        "別の送り元は続きから"
    );
}

#[test]
fn 分岐して詰まっても_上限を超えず物資の数が合う() {
    let mut game = game_with(&[
        ("s1", NodeKind::Supply, 0.0),
        ("s2", NodeKind::Supply, 10.0),
        ("p1", NodeKind::Process, 100.0),
        ("p2", NodeKind::Process, 110.0),
        ("k1", NodeKind::Packing, 200.0),
        ("t1", NodeKind::Shipping, 300.0),
    ]);
    for (from, to) in [
        ("s1", "p1"),
        ("s1", "p2"),
        ("s2", "p1"),
        ("p1", "k1"),
        ("p2", "k1"),
        ("k1", "t1"),
    ] {
        game.connect(&id(from), &id(to)).unwrap();
    }
    // 出荷を遅くして、下流から順に詰まらせる
    node_mut(&mut game, "t1").interval = 5.0;

    let mut fullest = 0;
    for _ in 0..6000 {
        game.step();
        for node in game.nodes() {
            assert!(node.stored() <= FULL, "{} が上限を超えた", node.id);
        }
        let stored: usize = game.nodes().iter().map(Node::stored).sum();
        fullest = fullest.max(stored);
        let total = game.shipped_count() as usize + stored + in_transit(&game);
        assert_eq!(game.next_item_id - 1, total as u64);
    }
    assert_eq!(
        fullest,
        FULL * game.nodes().len(),
        "全ノードが詰まるまで動かす"
    );
}
