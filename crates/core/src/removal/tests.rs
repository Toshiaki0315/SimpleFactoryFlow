use super::Removal;
use crate::item::{InTransit, ItemKind};
use crate::line::LineId;
use crate::node::{Node, NodeKind};
use crate::state::{Game, GameError, Phase};
use crate::tests::{
    CAP, DISPATCH, FULL, STOCK, branching, game_with, id, in_transit, item, node, node_mut, run,
    send, send_from, store,
};

fn line_id(game: &Game, from: &str, to: &str) -> LineId {
    game.lines()
        .iter()
        .find(|line| line.from == id(from) && line.to == id(to))
        .unwrap()
        .id
}

fn remove(game: &mut Game, from: &str, to: &str) -> Removal {
    let line = line_id(game, from, to);
    game.remove(line).unwrap()
}

/// 生産から梱包へ1本つないだゲーム。端から端まで2秒かかる。
fn single_line() -> Game {
    let mut game = game_with(&[
        ("p", NodeKind::Process, 0.0),
        ("k", NodeKind::Packing, 200.0),
    ]);
    game.connect(&id("p"), &id("k")).unwrap();
    game
}

#[test]
fn 搬送中の物資がなければ_その場で完了して全額返る() {
    let mut game = single_line();
    assert!(game.conveyor_stock() < STOCK);
    assert_eq!(remove(&mut game, "p", "k"), Removal::Completed);
    assert!(game.lines().is_empty());
    assert_eq!(game.conveyor_stock(), STOCK);
}

#[test]
fn 最後の1個が届いた刻みで完了して全額返る() {
    let mut game = single_line();
    game.lines[0].items = [(1, 0.5), (2, 0.2)]
        .map(|(number, progress)| InTransit {
            item: item(number, ItemKind::Processed),
            progress,
        })
        .into();
    let paid = game.conveyor_stock();
    assert_eq!(remove(&mut game, "p", "k"), Removal::Draining);

    let mut counts = vec![in_transit(&game)];
    for _ in 0..100 {
        assert_eq!(game.conveyor_stock(), paid, "流れ切るまで返さない");
        game.step();
        counts.push(in_transit(&game));
        if in_transit(&game) == 0 {
            break;
        }
        assert_eq!(game.lines().len(), 1, "流れ切るまで残る");
    }
    counts.dedup();
    assert_eq!(counts, [2, 1, 0]);
    assert!(game.lines().is_empty(), "同じ刻みで完了する");
    assert_eq!(game.conveyor_stock(), STOCK);
    assert_eq!(node(&game, "p").stored(), 0, "送り元へは戻らない");
    assert_eq!(node(&game, "k").stored(), 2, "送り先へ届く");
}

#[test]
fn 撤去中のラインには新しく送り出さない() {
    let mut game = single_line();
    node_mut(&mut game, "p").output = [1, 2].map(|n| item(n, ItemKind::Processed)).into();
    run(&mut game, DISPATCH * 1.5);
    assert_eq!(in_transit(&game), 1);

    remove(&mut game, "p", "k");
    run(&mut game, DISPATCH * 2.0);
    assert_eq!(in_transit(&game), 1, "撤去中");
    assert_eq!(
        node(&game, "p").output,
        [item(2, ItemKind::Processed)],
        "物資は送り元に残る"
    );
}

#[test]
fn 撤去中のラインは順番に含めない() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2"), ("s1", "p3")]);
    assert_eq!(send(&mut game, 2), ["p1", "p2"]);
    assert_eq!(remove(&mut game, "s1", "p2"), Removal::Draining);
    assert_eq!(send(&mut game, 3), ["p1", "p3", "p1"]);
}

#[test]
fn 撤去を指示すると送り元の順番だけが先頭に戻る() {
    let mut game = branching(&[
        ("s1", "p1"),
        ("s1", "p2"),
        ("s1", "p3"),
        ("s2", "p1"),
        ("s2", "p2"),
    ]);
    assert_eq!(send(&mut game, 1), ["p1"]);
    assert_eq!(send_from(&mut game, &["s2"]), ["p1"]);

    remove(&mut game, "s1", "p3");
    assert_eq!(send(&mut game, 2), ["p1", "p2"]);
    assert_eq!(
        send_from(&mut game, &["s2"]),
        ["p2"],
        "別の送り元は続きから"
    );
}

#[test]
fn 撤去が完了したときには順番が変わらない() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2"), ("s1", "p3")]);
    assert_eq!(send(&mut game, 1), ["p1"]);
    assert_eq!(remove(&mut game, "s1", "p1"), Removal::Draining);
    assert_eq!(send(&mut game, 1), ["p2"]);

    game.lines[0].items[0].progress = 0.999;
    game.step();
    assert_eq!(game.lines().len(), 2);
    assert_eq!(send(&mut game, 1), ["p3"], "p2 の次から");
}

#[test]
fn 撤去中のラインで搬送中の物資も満杯に数える() {
    let mut game = branching(&[("s1", "p1"), ("s2", "p1")]);
    store(&mut game, "p1", FULL - 3);
    for _ in 0..2 {
        assert_eq!(send_from(&mut game, &["s2"]), ["p1"]);
    }
    assert_eq!(remove(&mut game, "s2", "p1"), Removal::Draining);
    assert_eq!(send(&mut game, 1), ["p1"], "残り1枠");
    assert!(send(&mut game, 1).is_empty(), "保管3と搬送中3で満杯");
}

#[test]
fn 撤去中のラインも接続数に数え_完了すると空く() {
    let mut game = branching(&[("s1", "p1"), ("s2", "p1")]);
    game.max_connections = 2;
    send(&mut game, 1);
    assert_eq!(remove(&mut game, "s1", "p1"), Removal::Draining);
    assert_eq!(
        game.connect(&id("s1"), &id("p2")),
        Err(GameError::TooManyLines)
    );
    run(&mut game, 2.1);
    assert!(game.connect(&id("s1"), &id("p2")).is_ok());
}

#[test]
fn 撤去中に引き直すと_追加の消費なしで取り消せる() {
    let mut game = branching(&[("s1", "p1")]);
    let line = line_id(&game, "s1", "p1");
    send(&mut game, 1);
    assert_eq!(remove(&mut game, "s1", "p1"), Removal::Draining);
    // 残量がなく、接続数が上限でも取り消せる
    game.conveyor_stock = 0;
    game.max_connections = 1;

    assert_eq!(game.check_connection(&id("s1"), &id("p1")), Ok(0));
    assert!(game.lines()[0].draining, "確かめるだけでは取り消さない");
    assert_eq!(game.connect(&id("s1"), &id("p1")), Ok(line));
    assert_eq!(game.conveyor_stock(), 0);
    assert_eq!(game.lines().len(), 1);
    assert_eq!(in_transit(&game), 1, "搬送中の物資は残る");

    assert_eq!(send(&mut game, 1), ["p1"], "また送り出せる");
    store(&mut game, "s1", 0);
    run(&mut game, 5.0);
    assert_eq!(game.lines().len(), 1, "流れ切っても残る");
    assert_eq!(game.conveyor_stock(), 0);
    assert_eq!(
        game.connect(&id("s1"), &id("p1")),
        Err(GameError::AlreadyConnected),
        "取り消したあとは重複になる"
    );
}

#[test]
fn 撤去を取り消すと送り元の順番だけが先頭に戻る() {
    let mut game = branching(&[
        ("s1", "p1"),
        ("s1", "p2"),
        ("s1", "p3"),
        ("s2", "p1"),
        ("s2", "p2"),
    ]);
    assert_eq!(send(&mut game, 1), ["p1"]);
    assert_eq!(send_from(&mut game, &["s2"]), ["p1"]);
    assert_eq!(remove(&mut game, "s1", "p1"), Removal::Draining);
    assert_eq!(send(&mut game, 1), ["p2"]);

    game.connect(&id("s1"), &id("p1")).unwrap();
    assert_eq!(send(&mut game, 3), ["p1", "p2", "p3"]);
    assert_eq!(
        send_from(&mut game, &["s2"]),
        ["p2"],
        "別の送り元は続きから"
    );
}

#[test]
fn 完了後に引き直すと_消費して最後の順番に加わる() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2")]);
    let paid = game.conveyor_stock();
    let old = line_id(&game, "s1", "p1");
    assert_eq!(remove(&mut game, "s1", "p1"), Removal::Completed);

    let new = game.connect(&id("s1"), &id("p1")).unwrap();
    assert_ne!(new, old);
    assert_eq!(game.conveyor_stock(), paid);
    assert_eq!(send(&mut game, 2), ["p2", "p1"]);
}

/// 拒否の理由が一致し、ゲームの状態が変わっていないことを確かめる。
#[test]
fn コンベアの全量は_引いても外しても_流れ切るのを待つ間も_変わらない() {
    let mut game = single_line();
    let (total, paid) = (game.conveyor_total(), game.lines()[0].cost);
    assert!(paid > 0);
    assert_eq!(total, game.conveyor_stock() + paid);

    game.lines[0].items = [InTransit {
        item: item(1, ItemKind::Processed),
        progress: 0.5,
    }]
    .into();
    assert_eq!(remove(&mut game, "p", "k"), Removal::Draining);
    assert_eq!(game.conveyor_total(), total, "流れ切るのを待つ間");
    assert_eq!(game.conveyor_stock(), total - paid);

    run(&mut game, 2.0);
    assert!(game.lines().is_empty());
    assert_eq!(
        (game.conveyor_total(), game.conveyor_stock()),
        (total, total)
    );
}

fn assert_rejected(game: &mut Game, line: LineId, reason: GameError) {
    let before = game.clone();
    assert_eq!(game.remove(line), Err(reason));
    assert_eq!(*game, before);
}

#[test]
fn 存在しないラインと_撤去済みのラインの撤去を拒否する() {
    let mut game = single_line();
    assert_rejected(&mut game, LineId(999), GameError::UnknownLine);
    let line = line_id(&game, "p", "k");
    game.remove(line).unwrap();
    assert_rejected(&mut game, line, GameError::UnknownLine);
}

#[test]
fn 撤去中のラインの撤去を拒否する() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2")]);
    send(&mut game, 1);
    let line = line_id(&game, "s1", "p1");
    assert_eq!(game.remove(line), Ok(Removal::Draining));
    send(&mut game, 1);
    assert_rejected(&mut game, line, GameError::AlreadyRemoving);
}

#[test]
fn プレイ中以外は撤去を拒否する() {
    for phase in [Phase::Upgrade, Phase::Clear, Phase::GameOver] {
        let mut game = single_line();
        game.phase = phase;
        let line = line_id(&game, "p", "k");
        assert_rejected(&mut game, line, GameError::NotPlaying);
    }
}

#[test]
fn 撤去と引き直しを繰り返しても_残量と物資の数が合う() {
    const SECTIONS: [(&str, &str); 6] = [
        ("s1", "p1"),
        ("s1", "p2"),
        ("s2", "p1"),
        ("p1", "k1"),
        ("p2", "k1"),
        ("k1", "t1"),
    ];
    /// 操作する区間の順。同じ区間を続けて操作し、撤去中の引き直しも起こす。
    const PLAN: [usize; 11] = [0, 1, 0, 3, 3, 2, 4, 5, 5, 1, 4];

    let mut game = game_with(&[
        ("s1", NodeKind::Supply, 0.0),
        ("s2", NodeKind::Supply, 10.0),
        ("p1", NodeKind::Process, 100.0),
        ("p2", NodeKind::Process, 110.0),
        ("k1", NodeKind::Packing, 200.0),
        ("t1", NodeKind::Shipping, 300.0),
    ]);
    for (from, to) in SECTIONS {
        game.connect(&id(from), &id(to)).unwrap();
    }
    let (mut completed, mut drained, mut cancelled) = (0, 0, 0);
    for tick in 0..9000_usize {
        if tick % 20 == 0 {
            let (from, to) = SECTIONS[PLAN[tick / 20 % PLAN.len()]];
            let line = game
                .lines()
                .iter()
                .find(|line| line.from == id(from) && line.to == id(to))
                .map(|line| (line.id, line.draining));
            match line {
                Some((line, false)) => match game.remove(line).unwrap() {
                    Removal::Completed => completed += 1,
                    Removal::Draining => drained += 1,
                },
                other => {
                    game.connect(&id(from), &id(to)).unwrap();
                    cancelled += u32::from(other.is_some());
                }
            }
        }
        game.step();

        let laid: u32 = game.lines().iter().map(|line| line.cost).sum();
        assert_eq!(game.conveyor_stock() + laid, STOCK);
        let stored: usize = game.nodes().iter().map(Node::stored).sum();
        let total = game.shipped_count() as usize + stored + in_transit(&game);
        assert_eq!(game.next_item_id - 1, total as u64);
        assert!(game.nodes().iter().all(|n| n.stored() <= CAP as usize));
    }
    assert!(
        completed > 0 && drained > cancelled && cancelled > 0 && game.shipped_count() > 0,
        "どの場面も起こす: {completed} {drained} {cancelled} {}",
        game.shipped_count()
    );
}
