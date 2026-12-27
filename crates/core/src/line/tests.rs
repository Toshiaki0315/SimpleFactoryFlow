use super::{Candidate, LineId};
use crate::difficulty::Difficulty;
use crate::item::{InTransit, ItemKind};
use crate::node::NodeKind;
use crate::removal::Removal;
use crate::state::{Game, GameError, Phase};
use crate::tests::{STOCK, UNIT, game_of, game_with, id, item};

/// 各工程のノードを2つずつ置く。
fn two_of_each() -> Game {
    game_with(&[
        ("s1", NodeKind::Supply, 0.0),
        ("s2", NodeKind::Supply, 10.0),
        ("p1", NodeKind::Process, 100.0),
        ("p2", NodeKind::Process, 110.0),
        ("k1", NodeKind::Packing, 200.0),
        ("k2", NodeKind::Packing, 210.0),
        ("t1", NodeKind::Shipping, 300.0),
        ("t2", NodeKind::Shipping, 310.0),
    ])
}

fn ends(game: &Game) -> Vec<(&str, &str)> {
    game.lines()
        .iter()
        .map(|line| (line.from.0.as_str(), line.to.0.as_str()))
        .collect()
}

#[test]
fn 次の工程への接続ができる() {
    let mut game = two_of_each();
    let ids: Vec<LineId> = [("s1", "p1"), ("p1", "k1"), ("k1", "t1")]
        .iter()
        .map(|(from, to)| game.connect(&id(from), &id(to)).unwrap())
        .collect();

    assert_eq!(ends(&game), [("s1", "p1"), ("p1", "k1"), ("k1", "t1")]);
    let line_ids: Vec<LineId> = game.lines().iter().map(|line| line.id).collect();
    assert_eq!(ids, line_ids);
    assert!(ids[0] != ids[1] && ids[1] != ids[2] && ids[0] != ids[2]);
}

#[test]
fn 難では_組立を通さずに_梱包へつなげない() {
    let nodes = [
        ("s", NodeKind::Supply, 0.0),
        ("p", NodeKind::Process, 100.0),
        ("a", NodeKind::Assembly, 200.0),
        ("k", NodeKind::Packing, 300.0),
        ("t", NodeKind::Shipping, 400.0),
    ];
    let mut game = game_of(Difficulty::Hard, &nodes);
    assert_eq!(game.connect(&id("p"), &id("k")), Err(GameError::WrongOrder));
    for (from, to) in [("s", "p"), ("p", "a"), ("a", "k"), ("k", "t")] {
        let only: Vec<_> = game.connection_candidates(&id(from));
        assert_eq!(
            only.iter().map(|c| c.to.0.as_str()).collect::<Vec<_>>(),
            [to]
        );
        game.connect(&id(from), &id(to)).unwrap();
    }
}

#[test]
fn 一つのノードから複数_一つのノードへ複数の接続ができる() {
    let mut game = two_of_each();
    for (from, to) in [("s1", "p1"), ("s1", "p2"), ("s2", "p1")] {
        game.connect(&id(from), &id(to)).unwrap();
    }
    assert_eq!(ends(&game), [("s1", "p1"), ("s1", "p2"), ("s2", "p1")]);
}

#[test]
fn 必要な残量は距離を単位で割って切り上げ_最低1になる() {
    for (distance, cost) in [
        (0.0, 1),
        (1.0, 1),
        (UNIT, 1),
        (UNIT + 0.1, 2),
        (UNIT * 2.0, 2),
        (290.0, 9),
    ] {
        let game = game_with(&[
            ("s1", NodeKind::Supply, 0.0),
            ("p1", NodeKind::Process, distance),
        ]);
        assert_eq!(
            game.check_connection(&id("s1"), &id("p1")),
            Ok(cost),
            "距離 {distance}"
        );
    }
}

#[test]
fn 距離は縦横の差から求める() {
    let mut game = game_with(&[
        ("s1", NodeKind::Supply, 0.0),
        ("p1", NodeKind::Process, UNIT * 3.0),
    ]);
    game.nodes[1].y = UNIT * 4.0;
    assert_eq!(game.check_connection(&id("s1"), &id("p1")), Ok(5));
}

#[test]
fn 接続すると必要な分だけ残量が減る() {
    let mut game = two_of_each();
    let cost = game.check_connection(&id("s1"), &id("p1")).unwrap();
    assert_eq!(game.conveyor_stock(), STOCK, "確かめるだけでは減らない");

    game.connect(&id("s1"), &id("p1")).unwrap();
    assert_eq!(cost, 3);
    assert_eq!(game.lines()[0].cost, cost);
    assert_eq!(game.conveyor_stock(), STOCK - cost);
}

/// 拒否の理由が一致し、ゲームの状態が変わっていないことを確かめる。
fn assert_rejected(game: &mut Game, from: &str, to: &str, reason: GameError) {
    let before = game.clone();
    assert_eq!(
        game.check_connection(&id(from), &id(to)),
        Err(reason.clone()),
        "{from} → {to}"
    );
    assert_eq!(game.connect(&id(from), &id(to)), Err(reason));
    assert_eq!(*game, before, "{from} → {to} で状態が変わった");
}

#[test]
fn 次の工程以外への接続をすべて拒否する() {
    let mut game = two_of_each();
    let stages = [["s1", "s2"], ["p1", "p2"], ["k1", "k2"], ["t1", "t2"]];
    let mut rejected = 0;
    for (i, from) in stages.iter().enumerate() {
        for (j, to) in stages.iter().enumerate() {
            if j != i + 1 {
                assert_rejected(&mut game, from[0], to[1], GameError::WrongOrder);
                rejected += 1;
            }
        }
    }
    assert_eq!(rejected, 13, "16通りのうち、許可する3通り以外");
}

#[test]
fn 自分自身への接続を拒否する() {
    assert_rejected(&mut two_of_each(), "s1", "s1", GameError::SameNode);
}

#[test]
fn 同じ区間の重複を拒否する() {
    let mut game = two_of_each();
    game.connect(&id("s1"), &id("p1")).unwrap();
    assert_rejected(&mut game, "s1", "p1", GameError::AlreadyConnected);
}

#[test]
fn 存在しないノードへの接続を拒否する() {
    let mut game = two_of_each();
    assert_rejected(&mut game, "s1", "none", GameError::UnknownNode);
    assert_rejected(&mut game, "none", "p1", GameError::UnknownNode);
}

#[test]
fn 残量が足りなければ必要な量を添えて拒否する() {
    let mut game = two_of_each();
    game.conveyor_stock = 2;
    assert_rejected(
        &mut game,
        "s1",
        "p1",
        GameError::NotEnoughStock { required: 3 },
    );

    game.conveyor_stock = 3;
    assert!(game.connect(&id("s1"), &id("p1")).is_ok(), "ちょうど足りる");
    assert_eq!(game.conveyor_stock(), 0);
}

#[test]
fn 接続数の上限に達していたら拒否する() {
    let mut game = two_of_each();
    game.max_connections = 2;
    game.connect(&id("s1"), &id("p1")).unwrap();
    game.connect(&id("p1"), &id("k1")).unwrap();
    assert_rejected(&mut game, "k1", "t1", GameError::TooManyLines);
}

#[test]
fn プレイ中以外は接続を拒否する() {
    for phase in [Phase::Upgrade, Phase::Clear, Phase::GameOver] {
        let mut game = two_of_each();
        game.phase = phase;
        assert_rejected(&mut game, "s1", "p1", GameError::NotPlaying);
    }
}

/// 候補の送り先と、必要な残量。
fn candidates(game: &Game, from: &str) -> Vec<(String, u32)> {
    let candidates = game.connection_candidates(&id(from)).into_iter();
    candidates
        .map(|Candidate { to, cost }| (to.0, cost))
        .collect()
}

fn pairs(expected: &[(&str, u32)]) -> Vec<(String, u32)> {
    expected
        .iter()
        .map(|&(to, cost)| (to.to_owned(), cost))
        .collect()
}

#[test]
fn 接続の候補は_次の工程でまだつないでいない相手と必要な残量になる() {
    let mut game = two_of_each();
    assert_eq!(candidates(&game, "s1"), pairs(&[("p1", 3), ("p2", 4)]));
    assert_eq!(candidates(&game, "k2"), pairs(&[("t1", 3), ("t2", 3)]));
    assert_eq!(candidates(&game, "t1"), []);
    assert_eq!(candidates(&game, "unknown"), []);

    game.connect(&id("s1"), &id("p1")).unwrap();
    assert_eq!(candidates(&game, "s1"), pairs(&[("p2", 4)]));
}

#[test]
fn 接続の候補は_残量や接続数が足りなければ減る() {
    let mut game = two_of_each();
    game.conveyor_stock = 3;
    assert_eq!(candidates(&game, "s1"), pairs(&[("p1", 3)]));

    game.connect(&id("s2"), &id("p1")).unwrap();
    game.conveyor_stock = STOCK;
    game.max_connections = 1;
    assert_eq!(candidates(&game, "s1"), []);
}

#[test]
fn 撤去中の区間は_残量0の候補になる() {
    let mut game = two_of_each();
    let line = game.connect(&id("s1"), &id("p1")).unwrap();
    game.lines[0].items.push_back(InTransit {
        item: item(1, ItemKind::Raw),
        progress: 0.0,
    });
    assert_eq!(game.remove(line), Ok(Removal::Draining));
    game.conveyor_stock = 0;
    assert_eq!(candidates(&game, "s1"), pairs(&[("p1", 0)]));
}

#[test]
fn プレイ中以外は_接続の候補がない() {
    let mut game = two_of_each();
    for phase in [Phase::Upgrade, Phase::Clear, Phase::GameOver] {
        game.phase = phase;
        assert_eq!(candidates(&game, "s1"), []);
    }
}

#[test]
fn 線1本の平均の残量は_工程の順につなげる組をすべて平均した数になる() {
    let game = game_with(&[
        ("s1", NodeKind::Supply, 0.0),
        ("p1", NodeKind::Process, UNIT * 2.0),
        ("p2", NodeKind::Process, UNIT * 5.0),
        ("k1", NodeKind::Packing, UNIT * 9.0),
    ]);
    // s1→p1 が 2、s1→p2 が 5、p1→k1 が 7、p2→k1 が 4
    assert_eq!(game.average_line_cost(), Some(4.5));
}

#[test]
fn 線1本の平均の残量は_ラインを引いても_残量や接続数が足りなくても_変わらない() {
    let mut game = two_of_each();
    let average = game.average_line_cost();
    assert!(average.is_some());
    game.connect(&id("s1"), &id("p1")).unwrap();
    assert_eq!(game.average_line_cost(), average, "引いたあと");
    (game.conveyor_stock, game.max_connections) = (0, 0);
    assert_eq!(game.average_line_cost(), average, "もう引けないとき");
    game.phase = Phase::Upgrade;
    assert_eq!(game.average_line_cost(), average, "週末");
}

#[test]
fn つなげる組がなければ_線1本の平均の残量はない() {
    let game = game_with(&[
        ("s1", NodeKind::Supply, 0.0),
        ("k1", NodeKind::Packing, 100.0),
    ]);
    assert_eq!(game.average_line_cost(), None);
}
