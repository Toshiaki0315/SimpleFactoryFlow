use super::{Game, GameError, Phase};
use crate::config::{GameConfig, StageId};
use crate::difficulty::Difficulty;
use crate::node::NodeKind::{Packing, Supply};
use crate::tests::SEED;

#[test]
fn 開始時は初期ラインが引かれ_その分の残量が減っている() {
    let config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let game = Game::new(&config, &config.stages[1].id, SEED).unwrap();

    assert_eq!(game.phase(), Phase::Playing);
    assert_eq!(game.stage(), &config.stages[1]);
    assert_eq!(game.nodes().len(), config.initial_nodes.len());
    let ends: Vec<_> = game.lines().iter().map(|l| (&l.from, &l.to)).collect();
    let expected: Vec<_> = config
        .initial_connections
        .iter()
        .map(|c| (&c.from, &c.to))
        .collect();
    assert_eq!(ends, expected);

    let used: u32 = game.lines().iter().map(|line| line.cost).sum();
    assert!(used > 0);
    assert_eq!(
        game.conveyor_stock() + used,
        config.balance.initial_conveyor_stock
    );
    assert_eq!(
        game.max_connections(),
        config.balance.initial_max_connections
    );
}

#[test]
fn 存在しないステージでは開始できない() {
    let config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let unknown = StageId("stage-99".to_owned());
    assert_eq!(
        Game::new(&config, &unknown, SEED),
        Err(GameError::UnknownStage)
    );
}

#[test]
fn 初期ラインが接続の規則に反していたら開始できない() {
    let start = |change: fn(&mut GameConfig)| {
        let mut config = GameConfig::embedded(Difficulty::Easy).unwrap();
        change(&mut config);
        let stage = config.stages[0].id.clone();
        Game::new(&config, &stage, SEED).map(|_| ())
    };

    assert_eq!(start(|_| {}), Ok(()));
    assert_eq!(
        start(|config| {
            let line = &mut config.initial_connections[0];
            std::mem::swap(&mut line.from, &mut line.to);
        }),
        Err(GameError::WrongOrder)
    );
    assert_eq!(
        start(|config| config.balance.initial_max_connections = 1),
        Err(GameError::TooManyLines)
    );
    assert!(matches!(
        start(|config| config.balance.initial_conveyor_stock = 1),
        Err(GameError::NotEnoughStock { .. })
    ));
}

#[test]
fn ステージの個性は_そのステージの配置と出現にだけ効く() {
    let mut plain = GameConfig::embedded(Difficulty::Easy).unwrap();
    for stage in &mut plain.stages {
        stage.layout = None;
    }
    let config = plain
        .with_layouts(
            "stage-layouts.json",
            r#"{ "stage-2": {
                "feature": "仕入れが下に寄る",
                "initialPositions": { "n1": { "x": 200, "y": 500 } },
                "spawnAreas": { "SUPPLY": { "minX": 150, "maxX": 250, "minY": 400, "maxY": 600 } },
                "spawnWeights": { "SUPPLY": 7 }
            } }"#,
        )
        .unwrap();
    let start = |stage: usize| Game::new(&config, &config.stages[stage].id, SEED).unwrap();
    let common = &config.balance;

    let game = start(1);
    assert_eq!((game.nodes()[0].x, game.nodes()[0].y), (200.0, 500.0));
    assert_eq!(game.nodes()[1].x, config.initial_nodes[1].x);
    assert_eq!(game.balance.spawn_areas[&Supply].min_y, 400.0);
    assert_eq!(
        game.balance.spawn_areas[&Packing],
        common.spawn_areas[&Packing]
    );
    assert_eq!(game.balance.spawn_weights[&Supply], 7);
    assert_eq!(
        game.balance.spawn_weights[&Packing],
        common.spawn_weights[&Packing]
    );
    // ラインの残量は、動かした位置からの距離で決まる
    let line = &game.lines()[0];
    let distance = game.nodes()[0].distance_from(game.nodes()[1].x, game.nodes()[1].y);
    assert_eq!(
        line.cost,
        (distance / common.stock_unit_pixels).ceil() as u32
    );

    assert_eq!(start(2).balance.spawn_weights, common.spawn_weights);
}
