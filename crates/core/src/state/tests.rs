use super::{Game, GameError, Phase};
use crate::config::{GameConfig, StageId};
use crate::difficulty::Difficulty;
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
