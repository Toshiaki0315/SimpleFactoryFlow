use std::time::Duration;

use factory_core::config::{GameConfig, StageId};
use factory_core::difficulty::Difficulty;
use factory_core::state::{GameError, Phase};

use super::{Catalog, Play};
use crate::clock::Speed;
use crate::ledger::Change;

const SEED: u64 = 1;
const STEP: Duration = Duration::from_millis(100);

/// 1秒もかからずに決着する設定。
fn quick_config() -> GameConfig {
    let mut config = GameConfig::embedded(Difficulty::Easy).unwrap();
    config.balance.base_belt_speed = 1e5;
    config.balance.dispatch_interval = 0.05;
    for node in &mut config.initial_nodes {
        node.interval = 0.05;
    }
    config.stages[0].target_shipped = 1;
    config
}

fn stage(number: u32) -> StageId {
    StageId(format!("stage-{number}"))
}

fn start(config: GameConfig) -> Play {
    Catalog::new(vec![config]).start(&stage(1), SEED).unwrap()
}

/// 10秒分を進め、その間に起きた、記録に残す変更を返す。
fn run(play: &mut Play) -> Vec<Change> {
    (0..100).filter_map(|_| play.advance(STEP)).collect()
}

#[test]
fn 選べるステージを_難易度ごとに_設定の順に返す() {
    let stages = Catalog::embedded().unwrap().stages();
    let names: Vec<_> = stages.iter().map(|stage| stage.id.0.as_str()).collect();
    assert_eq!(
        names,
        [
            "stage-1",
            "stage-2",
            "stage-3",
            "stage-1-hard",
            "stage-2-hard",
            "stage-3-hard"
        ]
    );
}

#[test]
fn 選んだステージを_その難易度で始める() {
    let catalog = Catalog::embedded().unwrap();
    for (id, difficulty) in [
        ("stage-2", Difficulty::Easy),
        ("stage-2-hard", Difficulty::Hard),
    ] {
        let mut play = catalog.start(&StageId(id.to_owned()), SEED).unwrap();
        let summary = play.game().snapshot().stage;
        assert_eq!(
            (summary.id.0.as_str(), summary.difficulty),
            (id, difficulty)
        );
    }
    let missing = catalog.start(&stage(9), SEED).err();
    assert_eq!(missing, Some(GameError::UnknownStage));
}

#[test]
fn 過ぎた時間と速度の分だけ_ゲームが進む() {
    let mut config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let normal = 1.5;
    config.balance.normal_speed = normal;
    let mut play = start(config);
    let mut run = |speed| {
        play.set_speed(speed);
        let before = play.game().snapshot().elapsed_seconds;
        for _ in 0..20 {
            play.advance(STEP);
        }
        play.game().snapshot().elapsed_seconds - before
    };
    assert!((run(Speed::Normal) - 2.0 * normal).abs() < 0.05);
    assert!((run(Speed::Double) - 4.0 * normal).abs() < 0.05);
    assert_eq!(run(Speed::Paused), 0.0);
    assert!((run(Speed::Normal) - 2.0 * normal).abs() < 0.05);
}

#[test]
fn クリアしたら_かかった時間を1回だけ伝える() {
    let mut play = start(quick_config());
    let changes = run(&mut play);
    let snapshot = play.game().snapshot();
    assert_eq!(snapshot.phase, Phase::Clear);
    let seconds = snapshot.elapsed_seconds;
    let stage = stage(1);
    assert_eq!(changes, [Change::Clear { stage, seconds }]);
}

#[test]
fn ふつうのゲームオーバーは_記録に残さない() {
    let mut config = quick_config();
    config.initial_connections.clear();
    config.balance.overflow_duration = 0.1;
    let mut play = start(config);
    assert_eq!(run(&mut play), []);
    assert_eq!(play.game().snapshot().phase, Phase::GameOver);
}

#[test]
fn 限界に挑戦してパンクしたら_出荷数を1回だけ伝える() {
    let mut config = quick_config();
    config.balance.overflow_duration = 0.5;
    let mut play = start(config);
    run(&mut play);
    let game = play.game();
    game.start_challenge().unwrap();
    // 出口をなくして、仕入れを詰まらせる
    for line in game.lines().iter().map(|line| line.id).collect::<Vec<_>>() {
        game.remove(line).unwrap();
    }
    let changes = run(&mut play);
    let snapshot = play.game().snapshot();
    assert_eq!(snapshot.phase, Phase::GameOver);
    let shipped = snapshot.shipped_count;
    let stage = stage(1);
    assert_eq!(changes, [Change::Challenge { stage, shipped }]);
}
