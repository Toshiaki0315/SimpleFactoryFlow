use crate::config::GameConfig;
use crate::difficulty::Difficulty;
use crate::item::ItemKind;
use crate::node::NodeKind;
use crate::state::{Game, Phase};
use crate::tests::{DISPATCH, SPEED, STOCK, game_with, id, item, node, node_mut, run, ticks};
use crate::upgrade::Upgrade;

/// 1日の長さ（秒）。
const DAY: f64 = 2.0;
const DAYS_PER_WEEK: u32 = 3;
const WEEK: f64 = 6.0;
/// 切り替わりの前後を見分けるための、わずかな時間（秒）。
const MARGIN: f64 = 0.1;

fn weekly_game(nodes: &[(&str, NodeKind, f64)]) -> Game {
    let mut game = game_with(nodes);
    game.balance.day_seconds = DAY;
    game.balance.days_per_week = DAYS_PER_WEEK;
    game
}

fn date(game: &Game) -> (u32, u32) {
    (game.week(), game.day())
}

/// 週末まで進めて、提示された `index` 番目を選ぶ。
fn pass_week(game: &mut Game, index: usize) {
    run(game, WEEK + MARGIN);
    assert_eq!(game.phase(), Phase::Upgrade);
    let upgrade = game.offers()[index];
    game.choose_upgrade(upgrade).unwrap();
}

#[test]
fn 日付は1週目の1日目から_1日の長さごとに進む() {
    let mut game = weekly_game(&[]);
    assert_eq!(date(&game), (1, 1));
    run(&mut game, DAY - MARGIN);
    assert_eq!(date(&game), (1, 1));
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(date(&game), (1, 2));
    run(&mut game, DAY);
    assert_eq!(date(&game), (1, 3));
}

#[test]
fn 一日の長さが刻みで割り切れなくても_日付がずれない() {
    let mut game = weekly_game(&[]);
    game.balance.day_seconds = 0.11;
    game.balance.days_per_week = 1000;
    run(&mut game, 0.11 * 100.5);
    assert_eq!(date(&game), (1, 101));
}

#[test]
fn 一日の進み具合は_0から1へ進み_次の日にまた0へ戻る() {
    let mut game = weekly_game(&[]);
    assert_eq!(game.day_progress(), 0.0);
    for day in 1..=2 {
        for (part, seconds) in [(0.25, DAY / 4.0), (0.75, DAY / 2.0)] {
            run(&mut game, seconds);
            assert_eq!(game.day(), day);
            assert!((game.day_progress() - part).abs() < 0.02, "{part}");
        }
        run(&mut game, DAY / 4.0);
        assert!(game.day_progress() < 0.02);
    }
}

#[test]
fn 週末は_最終日が終わったところを示す() {
    let mut game = weekly_game(&[]);
    run(&mut game, WEEK + MARGIN);
    assert_eq!(game.phase(), Phase::Upgrade);
    assert_eq!(game.day_progress(), 1.0);
    game.choose_upgrade(Upgrade::ConveyorStock).unwrap();
    assert!(game.day_progress() < 0.02);
}

#[test]
fn 一日の進み具合は_刻みで割り切れなくても_0から1に収まる() {
    for seconds in [0.1, 0.11] {
        let mut game = weekly_game(&[]);
        game.balance.day_seconds = seconds;
        game.balance.days_per_week = 1000;
        for _ in 0..1000 {
            game.step();
            assert!((0.0..=1.0).contains(&game.day_progress()));
        }
    }
}

#[test]
fn 最終日が終わると週末になる() {
    let mut game = weekly_game(&[]);
    run(&mut game, WEEK - MARGIN);
    assert_eq!(game.phase(), Phase::Playing);
    assert!(game.offers().is_empty(), "プレイ中は提示しない");
    run(&mut game, 2.0 * MARGIN);
    assert_eq!(game.phase(), Phase::Upgrade);
    assert_eq!(game.offers().len(), 3);
    assert_eq!(date(&game), (1, DAYS_PER_WEEK));
}

#[test]
fn 週末に達した刻みでは物資も作業も進まない() {
    let mut game = weekly_game(&[
        ("p", NodeKind::Process, 0.0),
        ("k", NodeKind::Packing, SPEED * 100.0),
    ]);
    game.connect(&id("p"), &id("k")).unwrap();
    node_mut(&mut game, "p").output = [1, 2].map(|n| item(n, ItemKind::Processed)).into();
    run(&mut game, DISPATCH + MARGIN);

    for _ in 0..1000 {
        let (nodes, lines) = (game.nodes().to_vec(), game.lines().to_vec());
        game.step();
        let stopped = game.nodes() == nodes && game.lines() == lines;
        assert_eq!(stopped, game.phase() == Phase::Upgrade);
        if stopped {
            return;
        }
    }
    panic!("週末にならない");
}

#[test]
fn 選ぶと次の週の1日目が始まり_同じ長さだけ続く() {
    let mut game = weekly_game(&[]);
    for week in 1..=3 {
        assert_eq!(date(&game), (week, 1));
        assert_eq!(game.phase(), Phase::Playing);
        assert!(game.offers().is_empty());
        run(&mut game, WEEK - MARGIN);
        assert_eq!(game.phase(), Phase::Playing);
        run(&mut game, 2.0 * MARGIN);
        assert_eq!(game.phase(), Phase::Upgrade);
        game.choose_upgrade(Upgrade::ConveyorStock).unwrap();
    }
}

#[test]
fn 週が変わるたびに残量が支給される() {
    let mut game = weekly_game(&[]);
    game.balance.weekly_conveyor_stock = 7;
    run(&mut game, WEEK - MARGIN);
    assert_eq!(game.conveyor_stock(), STOCK, "日が変わっただけでは増えない");
    for weeks in 1..=2 {
        // 残量を増やすコンベア増強は選ばない
        pass_week(&mut game, 1);
        assert_eq!(game.conveyor_stock(), STOCK + 7 * weeks);
    }
}

#[test]
fn 週が変わるたびに_どれを選んでも_接続数の上限が増える() {
    let mut game = weekly_game(&[]);
    game.balance.weekly_max_connections = 3;
    let before = game.max_connections();
    run(&mut game, WEEK - MARGIN);
    assert_eq!(
        game.max_connections(),
        before,
        "日が変わっただけでは増えない"
    );
    for (weeks, choice) in [(1, 0), (2, 1), (3, 2)] {
        pass_week(&mut game, choice);
        assert_eq!(game.max_connections(), before + 3 * weeks);
    }
}

#[test]
fn 週が変わるたびにすべての仕入れが加速し_下限で止まる() {
    let mut game = weekly_game(&[
        ("a", NodeKind::Supply, 0.0),
        ("b", NodeKind::Supply, 0.0),
        ("p", NodeKind::Process, 0.0),
    ]);
    game.stage.supply_weekly_factor = 0.9;
    game.balance.supply_interval_min = 1.5;
    for (name, interval) in [("a", 3.0), ("b", 2.0), ("p", 3.0)] {
        node_mut(&mut game, name).interval = interval;
    }
    for (a, b) in [(2.7, 1.8), (2.43, 1.62), (2.187, 1.5), (1.9683, 1.5)] {
        pass_week(&mut game, 0);
        for (name, expected) in [("a", a), ("b", b), ("p", 3.0)] {
            let interval = node(&game, name).interval;
            assert!(
                (interval - expected).abs() < 1e-9,
                "{name}: {interval} ≠ {expected}"
            );
        }
    }
}

#[test]
fn 選んだ種類によらず週が変わる() {
    for upgrade in [
        Upgrade::ConveyorStock,
        Upgrade::ExpressBelt,
        Upgrade::ProcessBoost,
        Upgrade::BufferExpand,
        Upgrade::ExtraTruck,
    ] {
        let mut game = weekly_game(&[]);
        run(&mut game, WEEK + MARGIN);
        game.offers = vec![upgrade];
        assert_eq!(game.choose_upgrade(upgrade), Ok(()));
        assert_eq!(date(&game), (2, 1), "{upgrade:?}");
    }
}

#[test]
fn 本番の数値で_日付と週末がちょうどの刻みで切り替わる() {
    let mut config = GameConfig::embedded(Difficulty::Easy).unwrap();
    config.balance.overflow_duration = f64::INFINITY;
    config.stages[0].target_shipped = u32::MAX;
    let day = ticks(config.balance.day_seconds);
    let mut game = Game::new(&config, &config.stages[0].id, 1).unwrap();
    for week in 0..5 {
        for passed in 1..=config.balance.days_per_week {
            let date = game.day();
            for _ in 1..day {
                game.step();
            }
            assert_eq!((game.day(), game.phase()), (date, Phase::Playing));
            game.step();
            let ended = passed == config.balance.days_per_week;
            assert_eq!(game.phase() == Phase::Upgrade, ended, "{week}週 {passed}日");
            assert!(ended || game.day() == date + 1, "{week}週 {passed}日");
        }
        game.choose_upgrade(Upgrade::ConveyorStock).unwrap();
    }
}
