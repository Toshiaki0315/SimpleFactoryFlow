use crate::item::ItemKind;
use crate::node::{Node, NodeKind};
use crate::removal::Removal;
use crate::state::Game;
use crate::tests::{
    DISPATCH, FULL, INTERVAL, branching, game_with, id, in_transit, item, node, node_mut, run,
    send, send_from, store,
};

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

/// 仕入れ `s1` と `s2` が、`p1` へ合流する。
fn merging() -> Game {
    branching(&[("s1", "p1"), ("s2", "p1")])
}

/// `p1` の空きを `room` にし、`names` を同時に送り出させて、`p1` へ送れた送り元を返す。
fn merge(game: &mut Game, room: usize, names: &[&str]) -> Vec<String> {
    for line in &mut game.lines {
        line.items.clear();
    }
    store(game, "p1", FULL - room);
    send_from(game, names);
    game.lines()
        .iter()
        .filter(|line| line.to == id("p1") && !line.items.is_empty())
        .map(|line| line.from.0.clone())
        .collect()
}

#[test]
fn 合流で空きが足りなければ_送り出しの時刻がずれていても_交互に入れる() {
    for shift in [0.0, 0.1, 0.25, 0.4] {
        let mut game = game_with(&[
            ("p1", NodeKind::Process, 0.0),
            ("p2", NodeKind::Process, 10.0),
            ("k", NodeKind::Packing, 100.0),
            ("t", NodeKind::Shipping, 200.0),
        ]);
        let made: Vec<_> = (0..200).map(|n| item(n, ItemKind::Processed)).collect();
        for name in ["p1", "p2"] {
            game.connect(&id(name), &id("k")).unwrap();
            node_mut(&mut game, name).output = made.clone().into();
        }
        game.connect(&id("k"), &id("t")).unwrap();
        node_mut(&mut game, "p2").dispatch_timer = shift;

        run(&mut game, 60.0);
        let [first, second] = ["p1", "p2"].map(|name| 200 - node(&game, name).output.len());
        assert!(first + second > 50, "{shift}: {first} と {second}");
        assert!(first.abs_diff(second) <= 1, "{shift}: {first} と {second}");
    }
}

#[test]
fn 合流の番でなければ_先に送り出しの時刻が来ても待つ() {
    let mut game = merging();
    assert_eq!(merge(&mut game, 1, &["s1"]), ["s1"]);
    assert!(merge(&mut game, 1, &["s1"]).is_empty(), "s2 の番");
    assert_eq!(merge(&mut game, 1, &["s2"]), ["s2"]);
    assert!(merge(&mut game, 1, &["s2"]).is_empty(), "s1 の番");
    assert_eq!(merge(&mut game, 1, &["s1", "s2"]), ["s1"]);
}

#[test]
fn 合流では_まだ送っていないラインを先に入れ_同じなら接続した順にする() {
    // ノードを置いた順ではなく、接続した順になること
    let mut game = branching(&[("s2", "p1"), ("s1", "p1")]);
    assert_eq!(merge(&mut game, 1, &["s1", "s2"]), ["s2"]);
    assert_eq!(merge(&mut game, 1, &["s1", "s2"]), ["s1"]);

    let mut game = branching(&[("s1", "p1")]);
    assert_eq!(merge(&mut game, 1, &["s1"]), ["s1"]);
    game.connect(&id("s2"), &id("p1")).unwrap();
    assert_eq!(merge(&mut game, 1, &["s1", "s2"]), ["s2"], "足したライン");
}

#[test]
fn 合流でも空きが足りれば_順番を待たない() {
    let mut game = merging();
    assert_eq!(merge(&mut game, 1, &["s1"]), ["s1"]);
    assert_eq!(merge(&mut game, 2, &["s1"]), ["s1"], "s2 の分も空いている");
    assert_eq!(merge(&mut game, 2, &["s1", "s2"]), ["s1", "s2"]);
}

#[test]
fn 合流では_送るものがないラインと撤去中のラインを待たない() {
    let mut game = merging();
    assert_eq!(merge(&mut game, 1, &["s1"]), ["s1"]);
    store(&mut game, "s2", 0);
    assert_eq!(merge(&mut game, 1, &["s1"]), ["s1"], "s2 に物資がない");

    store(&mut game, "s2", 5);
    assert!(merge(&mut game, 1, &["s1"]).is_empty(), "s2 に物資が出来た");
    assert_eq!(merge(&mut game, 2, &["s2"]), ["s2"]);
    assert_eq!(merge(&mut game, 1, &["s1"]), ["s1"]);
    assert!(merge(&mut game, 1, &["s1"]).is_empty(), "s2 の番");
    for line in &mut game.lines {
        line.draining = line.from == id("s2");
    }
    assert_eq!(merge(&mut game, 1, &["s1"]), ["s1"], "s2 は撤去中");
}

#[test]
fn 合流の番でないラインは_満杯と同じように飛ばして_ほかのラインへ送る() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2"), ("s2", "p1")]);
    store(&mut game, "p1", FULL - 2);
    assert_eq!(send(&mut game, 2), ["p1", "p2"]);
    // p1 の残り1枠は、まだ送っていない s2 の番
    assert_eq!(send(&mut game, 1), ["p2"]);
    assert_eq!(send_from(&mut game, &["s2"]), ["p1"]);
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

#[test]
fn 出口のラインがなく_送り出しを待つ物資があるときだけ_出口なしとする() {
    let mut game = branching(&[("s1", "p1")]);
    let stranded = |game: &Game, name: &str| game.is_stranded(node(game, name));
    assert!(!stranded(&game, "s1"), "ラインがある");
    assert!(stranded(&game, "s2"));

    store(&mut game, "p1", FULL);
    assert!(!stranded(&game, "s1"), "送り先が満杯でも、出口はある");
    assert!(!stranded(&game, "p1"), "加工を待つ物資だけ");
    let made = item(9, ItemKind::Processed);
    node_mut(&mut game, "p1").output.push_back(made);
    assert!(stranded(&game, "p1"));

    game.connect(&id("s2"), &id("p2")).unwrap();
    assert!(!stranded(&game, "s2"), "時間を進めなくても、つなげば消える");
}

#[test]
fn 撤去中のラインは_出口に数えない() {
    let mut game = branching(&[("s1", "p1")]);
    send(&mut game, 1);
    let line = game.lines()[0].id;
    assert_eq!(game.remove(line), Ok(Removal::Draining));
    assert!(game.is_stranded(node(&game, "s1")));

    game.connect(&id("s1"), &id("p1")).unwrap();
    assert!(!game.is_stranded(node(&game, "s1")), "撤去を取り消した");
}
