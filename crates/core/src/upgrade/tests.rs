use std::collections::{HashMap, HashSet};

use super::Upgrade;
use crate::config::GameConfig;
use crate::difficulty::Difficulty;
use crate::item::{InTransit, ItemKind};
use crate::node::NodeKind;
use crate::state::{Game, GameError, Phase};
use crate::tests::{CAP, SPEED, STOCK, UNIT, game_with, id, item, node, run};

/// 週末まで進める。
fn finish_week(game: &mut Game) {
    for _ in 0..10_000 {
        if game.phase() != Phase::Playing {
            break;
        }
        game.step();
    }
    assert_eq!(game.phase(), Phase::Upgrade);
}

/// 実際の数値で、長く続けられるゲームを始める。
fn long_game(seed: u64) -> Game {
    let config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let mut game = Game::new(&config, &config.stages[0].id, seed).unwrap();
    game.balance.overflow_duration = f64::INFINITY;
    game.stage.target_shipped = u32::MAX;
    game
}

/// すぐに週末になるゲームで、最初の週末の提示を調べる。
fn first_offers(seed: u64) -> Vec<Upgrade> {
    let mut game = long_game(seed);
    game.balance.day_seconds = 0.01;
    game.balance.days_per_week = 1;
    finish_week(&mut game);
    game.offers().to_vec()
}

/// 週の切り替わりでは数値が変わらないゲームで、`upgrades` を順に選ぶ。
fn upgraded(nodes: &[(&str, NodeKind, f64)], upgrades: &[Upgrade]) -> Game {
    let mut game = game_with(nodes);
    game.stage.supply_weekly_factor = 1.0;
    let balance = &mut game.balance;
    balance.supply_interval_min = 0.1;
    balance.weekly_conveyor_stock = 0;
    balance.weekly_max_connections = 0;
    balance.upgrade_conveyor_stock = 30;
    balance.upgrade_belt_speed_multiplier = 1.5;
    balance.upgrade_line_cost_multiplier = 0.5;
    balance.upgrade_process_speed_multiplier = 2.0;
    balance.upgrade_trucks = 2;
    balance.upgrade_max_cap = 4;
    for &upgrade in upgrades {
        choose(&mut game, upgrade);
    }
    game
}

/// 週末に `upgrade` だけが提示されたことにして、選ぶ。
fn choose(game: &mut Game, upgrade: Upgrade) {
    game.phase = Phase::Upgrade;
    game.offers = vec![upgrade];
    game.choose_upgrade(upgrade).unwrap();
}

/// 1秒に1個こなすノードが、4.1秒でこなす数。
fn throughput(kind: NodeKind, upgrades: &[Upgrade]) -> usize {
    let mut game = upgraded(&[("a", kind, 0.0)], upgrades);
    if kind != NodeKind::Supply {
        game.nodes[0].input = (0..50).map(|n| item(n, ItemKind::Raw)).collect();
    }
    run(&mut game, 4.1);
    node(&game, "a").output.len() + game.shipped_count() as usize
}

#[test]
fn 三つを重複なしで提示し_先頭はコンベア増強になる() {
    for seed in 0..200 {
        let offers = first_offers(seed);
        assert_eq!(offers.len(), 3);
        assert_eq!(offers[0], Upgrade::ConveyorStock);
        assert_eq!(offers.iter().collect::<HashSet<_>>().len(), 3, "{offers:?}");
    }
}

#[test]
fn 残りの二つは四種から偏りなく選ばれる() {
    let mut pairs = HashMap::new();
    for seed in 0..1200 {
        let offers = first_offers(seed);
        *pairs.entry((offers[1], offers[2])).or_insert(0) += 1;
    }
    assert_eq!(pairs.len(), 12, "並び順も含めて12通り");
    assert!(
        pairs.values().all(|n| (65..=135).contains(n)),
        "平均100回: {pairs:?}"
    );
}

#[test]
fn 提示は週によって変わる() {
    let mut game = long_game(1);
    let mut seen = HashSet::new();
    for _ in 0..10 {
        finish_week(&mut game);
        seen.insert(game.offers().to_vec());
        game.choose_upgrade(Upgrade::ConveyorStock).unwrap();
    }
    assert!(seen.len() > 3, "{seen:?}");
}

#[test]
fn 同じシードと操作なら同じ結果になり_シードが違えば変わる() {
    let play = |seed| {
        let mut game = long_game(seed);
        let mut offers = Vec::new();
        for week in 0..4 {
            finish_week(&mut game);
            offers.push(game.offers().to_vec());
            let upgrade = game.offers()[week % 3];
            game.choose_upgrade(upgrade).unwrap();
        }
        (game, offers)
    };
    assert_eq!(play(5), play(5));
    let results: HashSet<_> = (0..5).map(|seed| play(seed).1).collect();
    assert_eq!(results.len(), 5);
}

#[test]
fn コンベア増強は残量だけを増やす() {
    let base = upgraded(&[], &[]).max_connections();
    for times in 0..3 {
        let game = upgraded(&[], &vec![Upgrade::ConveyorStock; times as usize]);
        assert_eq!(game.conveyor_stock(), STOCK + 30 * times);
        assert_eq!(game.max_connections(), base);
    }
}

#[test]
fn 高速コンベアは搬送を速くする() {
    for (upgrades, speed) in [
        (vec![], 1.0),
        (vec![Upgrade::ExpressBelt], 1.5),
        (vec![Upgrade::ExpressBelt; 2], 2.25),
        (vec![Upgrade::ProcessBoost, Upgrade::ExtraTruck], 1.0),
    ] {
        let nodes = [
            ("p", NodeKind::Process, 0.0),
            ("k", NodeKind::Packing, SPEED * 10.0),
        ];
        let mut game = upgraded(&nodes, &upgrades);
        game.connect(&id("p"), &id("k")).unwrap();
        game.lines[0].items.push_back(InTransit {
            item: item(1, ItemKind::Processed),
            progress: 0.0,
        });
        run(&mut game, 1.0);
        let moved = game.lines()[0].items[0].progress;
        assert!((moved - speed / 10.0).abs() < 1e-9, "{upgrades:?}: {moved}");
    }
}

/// 距離が単位の10倍になる、仕入れ2つと生産1つ。
const TEN_UNITS: [(&str, NodeKind, f64); 3] = [
    ("s", NodeKind::Supply, 0.0),
    ("t", NodeKind::Supply, 0.0),
    ("p", NodeKind::Process, UNIT * 10.0),
];

#[test]
fn 高速コンベアは_これから引くラインに使う残量を減らす() {
    for (upgrades, cost) in [
        (vec![], 10),
        (vec![Upgrade::ExpressBelt], 5),
        // 2.5 を切り上げる
        (vec![Upgrade::ExpressBelt; 2], 3),
        (vec![Upgrade::ConveyorStock, Upgrade::BufferExpand], 10),
    ] {
        let mut game = upgraded(&TEN_UNITS, &upgrades);
        assert_eq!(game.average_line_cost(), Some(cost.into()), "{upgrades:?}");
        let stock = game.conveyor_stock();
        game.connect(&id("s"), &id("p")).unwrap();
        assert_eq!(stock - game.conveyor_stock(), cost, "{upgrades:?}");
    }
}

#[test]
fn 高速コンベアは_今あるラインも安くし_差額をその場で返す() {
    let mut game = upgraded(&TEN_UNITS, &[]);
    for from in ["s", "t"] {
        game.connect(&id(from), &id("p")).unwrap();
    }
    // 片方は、流れ切るのを待って撤去する
    game.lines[1].items.push_back(InTransit {
        item: item(1, ItemKind::Raw),
        progress: 0.0,
    });
    let draining = game.lines()[1].id;
    game.remove(draining).unwrap();
    assert_eq!(game.conveyor_stock(), STOCK - 20);

    for (cost, stock) in [(5, STOCK - 10), (3, STOCK - 6)] {
        choose(&mut game, Upgrade::ExpressBelt);
        assert!(game.lines().iter().all(|line| line.cost == cost));
        assert_eq!(game.conveyor_stock(), stock);
        assert_eq!(game.conveyor_total(), STOCK, "持っている全量は変わらない");
    }

    run(&mut game, 10.0);
    assert_eq!(game.lines().len(), 1, "撤去が終わる");
    assert_eq!(game.conveyor_stock(), STOCK - 3, "引き直しても得をしない");
}

#[test]
fn 工程スピードupは生産と組立と梱包だけを速くする() {
    for (times, fast) in [(0, 4), (1, 8), (2, 16)] {
        let upgrades = vec![Upgrade::ProcessBoost; times];
        let made = NodeKind::ALL.map(|kind| throughput(kind, &upgrades));
        assert_eq!(made, [4, fast, fast, fast, 4], "{times}回");
    }
}

#[test]
fn 追加出荷トラックは_トラックの台数だけ_出荷に来る回数を増やす() {
    for (times, fast) in [(0, 4), (1, 12), (2, 20)] {
        let upgrades = vec![Upgrade::ExtraTruck; times];
        let made = NodeKind::ALL.map(|kind| throughput(kind, &upgrades));
        assert_eq!(made, [4, 4, 4, 4, fast], "{times}回");
    }
}

#[test]
fn バッファ増設は全ノードの上限を増やす() {
    let nodes = NodeKind::ALL.map(|kind| ("a", kind, 0.0));
    for times in 0..3 {
        let game = upgraded(&nodes, &vec![Upgrade::BufferExpand; times as usize]);
        assert_eq!(game.nodes().len(), nodes.len());
        for node in game.nodes() {
            assert_eq!(node.max_cap, CAP + 4 * times, "{:?}", node.kind);
        }
    }
}

/// 拒否の理由が一致し、ゲームの状態が変わっていないことを確かめる。
fn assert_rejected(game: &mut Game, upgrade: Upgrade, reason: GameError) {
    let before = game.clone();
    assert_eq!(game.choose_upgrade(upgrade), Err(reason));
    assert_eq!(*game, before);
}

#[test]
fn 提示していない種類は選べない() {
    let mut game = long_game(3);
    finish_week(&mut game);
    let missing: Vec<Upgrade> = [
        Upgrade::ExpressBelt,
        Upgrade::ProcessBoost,
        Upgrade::BufferExpand,
        Upgrade::ExtraTruck,
    ]
    .into_iter()
    .filter(|upgrade| !game.offers().contains(upgrade))
    .collect();
    assert_eq!(missing.len(), 2);
    for upgrade in missing {
        assert_rejected(&mut game, upgrade, GameError::NotOffered);
    }
}

#[test]
fn 週末以外は選べない() {
    for phase in [Phase::Playing, Phase::Clear, Phase::GameOver] {
        let mut game = game_with(&[]);
        game.phase = phase;
        assert_rejected(&mut game, Upgrade::ConveyorStock, GameError::NotUpgrading);
    }
}
