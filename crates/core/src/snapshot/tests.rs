use serde_json::json;

use super::{LineView, Snapshot, TruckView};
use crate::config::GameConfig;
use crate::difficulty::Difficulty;
use crate::item::{InTransit, ItemKind};
use crate::line::LineId;
use crate::node::NodeKind::{Packing, Process, Shipping, Supply};
use crate::removal::Removal;
use crate::state::{Game, GameError, Phase};
use crate::step::TICK_SECONDS;
use crate::tests::{
    CAP, FULL, INTERVAL, SEED, SPEED, branching, game_of, game_with, id, item, node, node_mut, run,
    send_from, store,
};
use crate::upgrade::Upgrade;

fn line<'a>(snapshot: &'a Snapshot, to: &str) -> &'a LineView {
    snapshot.lines.iter().find(|l| l.to == id(to)).unwrap()
}

/// 次に流れると示しているラインの送り先。
fn next_lines(game: &Game) -> Vec<String> {
    let lines = game.snapshot().lines.into_iter();
    lines.filter(|l| l.next).map(|l| l.to.0).collect()
}

#[test]
fn 開始時の盤面とステージを写す() {
    let config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let stage = &config.stages[1];
    let game = Game::new(&config, &stage.id, SEED).unwrap();
    let snapshot = game.snapshot();

    assert_eq!(snapshot.stage.id, stage.id);
    assert_eq!(snapshot.stage.name, stage.name);
    assert_eq!(snapshot.stage.feature.as_deref(), stage.feature());
    assert_eq!(snapshot.stage.target_shipped, stage.target_shipped);
    assert_eq!(snapshot.board.width, config.balance.world_width);
    assert_eq!(snapshot.board.height, config.balance.world_height);
    assert_eq!(snapshot.phase, Phase::Playing);
    assert_eq!((snapshot.week, snapshot.day), (1, 1));
    assert_eq!(snapshot.conveyor_stock, game.conveyor_stock());
    assert_eq!(
        snapshot.conveyor_total,
        config.balance.initial_conveyor_stock
    );
    assert_eq!(snapshot.average_line_cost, game.average_line_cost());
    assert_eq!(snapshot.max_connections, game.max_connections());

    let nodes: Vec<_> = snapshot
        .nodes
        .iter()
        .map(|n| (&n.id, n.kind, n.x, n.y, n.max_cap))
        .collect();
    let expected: Vec<_> = game
        .nodes()
        .iter()
        .map(|n| (&n.id, n.kind, n.x, n.y, n.max_cap))
        .collect();
    assert_eq!(nodes, expected);
    let lines: Vec<_> = snapshot.lines.iter().map(|l| (&l.from, &l.to)).collect();
    let expected: Vec<_> = config
        .initial_connections
        .iter()
        .map(|c| (&c.from, &c.to))
        .collect();
    assert_eq!(lines, expected);
}

#[test]
fn 難易度と_通る工程の順番を写す() {
    for (difficulty, name, flow) in [
        (
            Difficulty::Easy,
            "EASY",
            json!(["SUPPLY", "PROCESS", "PACKING", "SHIPPING"]),
        ),
        (
            Difficulty::Hard,
            "HARD",
            json!(["SUPPLY", "PROCESS", "ASSEMBLY", "PACKING", "SHIPPING"]),
        ),
    ] {
        let mut game = game_of(difficulty, &[]);
        game.offers = vec![Upgrade::ProcessBoost];
        let snapshot = serde_json::to_value(game.snapshot()).unwrap();
        assert_eq!(snapshot["stage"]["difficulty"], name);
        assert_eq!(snapshot["stage"]["flow"], flow);
        // 速くなるのは、仕入れと出荷のほか
        let kinds = snapshot["offers"][0]["kinds"].as_array().unwrap();
        assert_eq!(
            kinds,
            &flow.as_array().unwrap()[1..flow.as_array().unwrap().len() - 1]
        );
    }
}

#[test]
fn 保管中と搬送中の物資と撤去中を写す() {
    let mut game = game_with(&[("s1", Supply, 0.0), ("p1", Process, 200.0)]);
    let line_id = game.connect(&id("s1"), &id("p1")).unwrap();
    let process = node_mut(&mut game, "p1");
    process.input.push_back(item(1, ItemKind::Raw));
    process.output.push_back(item(2, ItemKind::Processed));
    game.lines[0].items.push_back(InTransit {
        item: item(3, ItemKind::Raw),
        progress: 0.25,
    });
    assert!(!line(&game.snapshot(), "p1").draining);
    assert_eq!(game.remove(line_id), Ok(Removal::Draining));

    let snapshot = game.snapshot();
    assert_eq!(
        snapshot.nodes[1].items,
        [ItemKind::Raw, ItemKind::Processed],
        "加工待ち、送り出し待ちの順"
    );
    let line = line(&snapshot, "p1");
    assert_eq!(line.id, line_id);
    assert!(line.draining);
    let moving: Vec<_> = line
        .items
        .iter()
        .map(|i| (i.id.0, i.kind, i.progress))
        .collect();
    assert_eq!(moving, [(3, ItemKind::Raw, 0.25)]);
}

#[test]
fn 経過時間は進めた刻みの分だけ増え_プレイ中でなければ増えない() {
    let mut game = game_with(&[("s1", Supply, 0.0)]);
    for _ in 0..45 {
        game.step();
    }
    let elapsed = 45.0 * TICK_SECONDS;
    assert!((game.snapshot().elapsed_seconds - elapsed).abs() < 1e-9);

    for phase in [Phase::Upgrade, Phase::Clear, Phase::GameOver] {
        game.phase = phase;
        game.step();
        assert_eq!(game.snapshot().phase, phase);
        assert!((game.snapshot().elapsed_seconds - elapsed).abs() < 1e-9);
    }
}

#[test]
fn カイゼンの効果の大きさを_設定から写す() {
    let mut game = game_with(&[]);
    let balance = game.balance.clone();
    game.offers = vec![
        Upgrade::ExtraTruck,
        Upgrade::BufferExpand,
        Upgrade::ProcessBoost,
        Upgrade::ExpressBelt,
        Upgrade::ConveyorStock,
    ];
    assert_eq!(
        serde_json::to_value(game.snapshot().offers).unwrap(),
        json!([
            { "id": "extra_truck", "trucks": balance.upgrade_trucks },
            { "id": "buffer_expand", "cap": balance.upgrade_max_cap },
            {
                "id": "process_boost",
                "factor": balance.upgrade_process_speed_multiplier,
                "kinds": ["PROCESS", "PACKING"],
            },
            {
                "id": "express_belt",
                "factor": balance.upgrade_belt_speed_multiplier,
                "cost": balance.upgrade_line_cost_multiplier,
            },
            { "id": "conveyor_stock", "stock": balance.upgrade_conveyor_stock },
        ])
    );
}

#[test]
fn 搬送の速さを_高速コンベアの倍率を含めて写す() {
    // 長さ 200px のライン
    let mut game = branching(&[("s1", "p1")]);
    assert_eq!(game.snapshot().belt_speed, SPEED);

    game.belt_speed = 1.5;
    assert_eq!(game.snapshot().belt_speed, SPEED * 1.5);

    // 物資が実際に進む距離と一致する
    send_from(&mut game, &["s1"]);
    game.step();
    let snapshot = game.snapshot();
    let moved = line(&snapshot, "p1").items[0].progress * 200.0;
    assert!((moved - snapshot.belt_speed * TICK_SECONDS).abs() < 1e-9);
}

#[test]
fn 出荷数と週末のカイゼンを写す() {
    let mut game = game_with(&[("s1", Supply, 0.0)]);
    game.shipped_count = 12;
    game.balance.day_seconds = 1.0;
    game.balance.days_per_week = 2;
    run(&mut game, 1.5);
    assert_eq!(game.snapshot().day, 2);
    assert_eq!(game.snapshot().offers, []);

    run(&mut game, 1.0);
    let snapshot = game.snapshot();
    assert_eq!(snapshot.shipped_count, 12);
    assert_eq!(snapshot.phase, Phase::Upgrade);
    let ids: Vec<_> = snapshot
        .offers
        .iter()
        .map(|offer| serde_json::to_value(offer).unwrap()["id"].clone())
        .collect();
    assert_eq!(json!(ids), json!(game.offers()));
    assert_eq!(ids.len(), 3);

    game.choose_upgrade(Upgrade::ConveyorStock).unwrap();
    assert_eq!(game.snapshot().week, 2);
}

#[test]
fn 過密ゲージとゲームオーバーの原因を写す() {
    let mut game = game_with(&[("s1", Supply, 0.0), ("s2", Supply, 100.0)]);
    game.balance.overflow_duration = 2.0;
    store(&mut game, "s2", FULL);
    run(&mut game, 1.0);
    let snapshot = game.snapshot();
    assert_eq!(snapshot.nodes[1].overflow, node(&game, "s2").overflow);
    assert!((snapshot.nodes[1].overflow - 0.5).abs() < 0.02);
    assert_eq!(snapshot.overflowed_node, None);

    run(&mut game, 1.5);
    assert_eq!(game.snapshot().overflowed_node, Some(id("s2")));
}

#[test]
fn 警告中と出口なしを写す() {
    let mut game = game_with(&[("s1", Supply, 0.0), ("s2", Supply, 100.0)]);
    let shown = |game: &Game| {
        let nodes = game.snapshot().nodes.into_iter();
        nodes.map(|n| (n.warned, n.stranded)).collect::<Vec<_>>()
    };
    assert_eq!(shown(&game), [(false, false), (false, false)]);
    node_mut(&mut game, "s1").warned = true;
    store(&mut game, "s2", 1);
    assert_eq!(shown(&game), [(true, false), (false, true)]);
}

#[test]
fn 手応えを示すための数を写す() {
    let mut game = game_with(&[("s1", Supply, 0.0), ("p1", Process, 200.0)]);
    let stock = game.conveyor_stock();
    game.connect(&id("s1"), &id("p1")).unwrap();
    let paid = stock - game.conveyor_stock();
    node_mut(&mut game, "s1").relieved = 2;
    node_mut(&mut game, "p1").shipped = 3;
    let snapshot = game.snapshot();
    let nodes = snapshot.nodes.iter();
    let counts: Vec<_> = nodes.map(|n| (n.shipped, n.relieved)).collect();
    assert_eq!(counts, [(0, 2), (3, 0)]);
    assert_eq!(line(&snapshot, "p1").refund, paid, "消費した分を全額返す");
}

#[test]
fn 集荷のトラックが次に来るまでの時間と_来た回数と_積んだ数を写す() {
    let mut game = game_with(&[("t1", Shipping, 0.0), ("k1", Packing, 100.0)]);
    game.balance.truck_capacity = 4;
    let shown = |game: &Game| game.snapshot().nodes[0].truck.unwrap();
    assert_eq!(
        shown(&game),
        TruckView {
            wait: INTERVAL,
            visits: 0,
            brought: 0,
            moved: 0
        }
    );
    store(&mut game, "t1", 5);
    run(&mut game, INTERVAL * 1.2);
    let truck = shown(&game);
    assert_eq!((truck.visits, truck.brought, truck.moved), (1, 0, 4));
    assert!((truck.wait - INTERVAL * 0.8).abs() < 1e-6, "{truck:?}");
    // 2台なら、半分の間隔で来る
    game.work_speed.shipping = 2.0;
    assert!((shown(&game).wait - INTERVAL * 0.3).abs() < 1e-6);
    // 間隔が縮んで、もう過ぎている
    game.work_speed.shipping = 10.0;
    assert_eq!(shown(&game).wait, 0.0);
    assert_eq!(game.snapshot().nodes[1].truck, None, "加工には来ない");
}

#[test]
fn 納品のトラックが次に来るまでの時間と_積んで来る数と_下ろした数を写す() {
    let mut game = game_with(&[("s1", Supply, 0.0)]);
    game.balance.supply_truck_load = 4;
    let shown = |game: &Game| game.snapshot().nodes[0].truck.unwrap();
    let first = TruckView {
        wait: INTERVAL,
        visits: 0,
        brought: 4,
        moved: 0,
    };
    assert_eq!(shown(&game), first, "最初の1台は、1個分の時間で来る");
    store(&mut game, "s1", FULL - 3);
    run(&mut game, INTERVAL * 1.2);
    let truck = shown(&game);
    assert_eq!((truck.visits, truck.brought, truck.moved), (1, 4, 3));
    assert!((truck.wait - INTERVAL * 3.8).abs() < 1e-6, "{truck:?}");
}

#[test]
fn 次に流れるラインは_接続した順に交互に移る() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2"), ("s1", "p3")]);
    let shown: Vec<_> = (0..4)
        .map(|_| {
            let next = next_lines(&game);
            assert_eq!(send_from(&mut game, &["s1"]), next, "示したとおりに流れる");
            next.concat()
        })
        .collect();
    assert_eq!(shown, ["p1", "p2", "p3", "p1"]);
}

#[test]
fn 次に流れるラインは_満杯の送り先を飛ばして示す() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2"), ("s1", "p3")]);
    store(&mut game, "p1", FULL);
    assert_eq!(next_lines(&game), ["p2"]);

    // すべて満杯なら、順番のラインを示す
    send_from(&mut game, &["s1"]);
    store(&mut game, "p2", FULL);
    store(&mut game, "p3", FULL);
    assert_eq!(next_lines(&game), ["p3"]);
}

#[test]
fn 次に流れるラインは_合流の番でない送り先を飛ばして示す() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2"), ("s2", "p1")]);
    store(&mut game, "p1", FULL - 2);
    for _ in 0..2 {
        send_from(&mut game, &["s1"]);
    }
    // p1 の残り1枠は、まだ送っていない s2 の番
    assert_eq!(next_lines(&game), ["p2", "p1"]);
    assert_eq!(
        send_from(&mut game, &["s1"]),
        ["p2"],
        "示したとおりに流れる"
    );
}

#[test]
fn 次に流れるラインは_送り元ごとに撤去中を除いて示す() {
    let mut game = branching(&[("s1", "p1"), ("s1", "p2"), ("s2", "p3")]);
    assert_eq!(next_lines(&game), ["p1", "p3"]);

    send_from(&mut game, &["s1"]);
    assert_eq!(game.remove(LineId(1)), Ok(Removal::Draining));
    assert_eq!(next_lines(&game), ["p2", "p3"]);
}

#[test]
fn 画面に渡す名前は仕様書と同じ() {
    let mut game = game_with(&[("s1", Supply, 0.0), ("p1", Process, 200.0)]);
    game.connect(&id("s1"), &id("p1")).unwrap();
    game.lines[0].items.push_back(InTransit {
        item: item(3, ItemKind::Raw),
        progress: 0.5,
    });
    store(&mut game, "p1", 1);
    let stage = game.stage().clone();
    assert_eq!(
        serde_json::to_value(game.snapshot()).unwrap(),
        json!({
            "stage": {
                "id": stage.id.0,
                "name": stage.name,
                "feature": stage.feature(),
                "targetShipped": stage.target_shipped,
                "difficulty": "EASY",
                "flow": ["SUPPLY", "PROCESS", "PACKING", "SHIPPING"],
            },
            "board": { "width": game.balance.world_width, "height": game.balance.world_height },
            "phase": "PLAYING",
            "challenging": false,
            "elapsedSeconds": 0.0,
            "week": 1,
            "day": 1,
            "daysPerWeek": game.balance.days_per_week,
            "dayProgress": 0.0,
            "shippedCount": 0,
            "conveyorStock": game.conveyor_stock(),
            "conveyorTotal": game.balance.initial_conveyor_stock,
            "averageLineCost": 6.0,
            "maxConnections": game.max_connections(),
            "normalSpeed": game.balance.normal_speed,
            "beltSpeed": SPEED,
            "nodes": [
                { "id": "s1", "kind": "SUPPLY", "x": 0.0, "y": 0.0, "items": [], "maxCap": CAP, "overflow": 0.0, "warned": false, "stranded": false, "shipped": 0, "truck": { "wait": INTERVAL, "visits": 0, "brought": 1, "moved": 0 }, "relieved": 0 },
                { "id": "p1", "kind": "PROCESS", "x": 200.0, "y": 0.0, "items": ["raw"], "maxCap": CAP, "overflow": 0.0, "warned": false, "stranded": false, "shipped": 0, "truck": null, "relieved": 0 },
            ],
            "upcoming": null,
            "lines": [{
                "id": 1, "from": "s1", "to": "p1", "draining": false, "next": true, "refund": 6,
                "items": [{ "id": 3, "kind": "raw", "progress": 0.5 }],
            }],
            "offers": [],
            "overflowedNode": null,
        })
    );

    let name = |value: serde_json::Result<serde_json::Value>| value.unwrap();
    let phases =
        [Phase::Upgrade, Phase::Clear, Phase::GameOver].map(|p| name(serde_json::to_value(p)));
    assert_eq!(phases, ["UPGRADE", "CLEAR", "GAMEOVER"]);
    let upgrades = [
        "conveyor_stock",
        "express_belt",
        "process_boost",
        "buffer_expand",
        "extra_truck",
    ];
    for upgrade in upgrades {
        let parsed: Upgrade = serde_json::from_value(json!(upgrade)).unwrap();
        assert_eq!(name(serde_json::to_value(parsed)), upgrade);
    }
    let items = [ItemKind::Raw, ItemKind::Processed, ItemKind::Packed];
    let items = items.map(|kind| name(serde_json::to_value(kind)));
    assert_eq!(items, ["raw", "processed", "packed"]);
    let removals = [Removal::Completed, Removal::Draining].map(|r| name(serde_json::to_value(r)));
    assert_eq!(removals, ["completed", "draining"]);
    assert_eq!(
        name(serde_json::to_value(GameError::NotEnoughStock {
            required: 5
        })),
        json!({ "kind": "not_enough_stock", "required": 5 })
    );
    assert_eq!(
        name(serde_json::to_value(GameError::WrongOrder)),
        json!({ "kind": "wrong_order" })
    );
}

#[test]
fn 次に出るノードの予告を写す() {
    let config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let balance = &config.balance;
    let mut game = Game::new(&config, &config.stages[0].id, SEED).unwrap();
    assert_eq!(json!(game.snapshot())["upcoming"], json!(null));
    run(
        &mut game,
        balance.node_spawn_interval_seconds - balance.spawn_preview_seconds + 1.0,
    );
    let upcoming = *game.upcoming().unwrap();
    assert_eq!(
        json!(game.snapshot())["upcoming"],
        json!({ "kind": "SUPPLY", "x": upcoming.x, "y": upcoming.y })
    );
}

#[test]
fn 限界に挑戦の間であることを写す() {
    let mut game = game_with(&[]);
    game.phase = Phase::Clear;
    assert!(!game.snapshot().challenging);
    game.start_challenge().unwrap();
    assert!(game.snapshot().challenging);
}
