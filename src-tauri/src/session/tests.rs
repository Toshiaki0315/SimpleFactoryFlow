use std::sync::Arc;
use std::sync::mpsc::{self, Receiver};
use std::thread;
use std::time::{Duration, Instant};

use factory_core::config::{GameConfig, StageId};
use factory_core::difficulty::Difficulty;
use factory_core::node::NodeId;
use factory_core::records::Records;
use factory_core::snapshot::Snapshot;
use factory_core::state::{Game, GameError, Phase};

use super::{Play, Session};
use crate::clock::Speed;
use crate::storage::tests::TempFolder;
use crate::storage::{Storage, StorageError};

const SEED: u64 = 1;
/// 起きるはずのことを待つ時間の上限。混んだ環境でも足りるように長くする。
const PATIENCE: Duration = Duration::from_secs(10);
/// 起きないはずのことを見張る時間。ループの数回分より長くする。
const QUIET: Duration = Duration::from_millis(200);

/// 記録を残さないテストで使う。保存先のフォルダは作られない。
fn session() -> Session {
    let nowhere = std::env::temp_dir().join("simple-factory-flow-test-unused");
    let storage = Arc::new(Storage::open(&nowhere));
    let configs = Difficulty::ALL.map(|level| GameConfig::embedded(level).unwrap());
    Session::new(configs.into(), storage)
}

/// 1秒もかからずに決着する設定。
fn quick_config() -> GameConfig {
    quick(GameConfig::embedded(Difficulty::Easy).unwrap())
}

fn quick(mut config: GameConfig) -> GameConfig {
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

fn id(name: &str) -> NodeId {
    NodeId(name.to_owned())
}

/// ゲームを始め、画面に届くスナップショットの受け口を返す。
fn start(session: &Session) -> Receiver<Snapshot> {
    start_stage(session, "stage-1")
}

fn start_stage(session: &Session, id: &str) -> Receiver<Snapshot> {
    let (sender, screen) = mpsc::channel();
    session
        .start(&StageId(id.to_owned()), SEED, move |snapshot| {
            sender.send(snapshot).is_ok()
        })
        .unwrap();
    screen
}

/// 条件に合うスナップショットが届くまで待つ。
fn wait_for(screen: &Receiver<Snapshot>, condition: impl Fn(&Snapshot) -> bool) -> Snapshot {
    let deadline = Instant::now() + PATIENCE;
    loop {
        let left = deadline.saturating_duration_since(Instant::now());
        let snapshot = screen.recv_timeout(left).unwrap();
        if condition(&snapshot) {
            return snapshot;
        }
    }
}

/// 進行中のゲームの、今の状態。
fn now(session: &Session) -> Snapshot {
    session.with_game(|game| Ok(game.snapshot())).unwrap()
}

/// しばらくの間に届いたスナップショットをすべて受け取る。
fn drain(screen: &Receiver<Snapshot>) -> Vec<Snapshot> {
    thread::sleep(QUIET);
    screen.try_iter().collect()
}

#[test]
fn 選べるステージを_難易度ごとに_設定の順に返す() {
    let names: Vec<_> = session().stages().into_iter().map(|s| s.id.0).collect();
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
fn 選んだステージの難易度で始まる() {
    let session = session();
    let screen = start_stage(&session, "stage-2-hard");
    let snapshot = screen.recv_timeout(PATIENCE).unwrap();
    assert_eq!(snapshot.stage.difficulty, Difficulty::Hard);
    assert_eq!(snapshot.stage.id.0, "stage-2-hard");
    let screen = start_stage(&session, "stage-2");
    let snapshot = screen.recv_timeout(PATIENCE).unwrap();
    assert_eq!(snapshot.stage.difficulty, Difficulty::Easy);
}

#[test]
fn 難のクリアは_易と分けて記録する() {
    let folder = TempFolder::new();
    let storage = Arc::new(Storage::open(folder.path()));
    let mut hard = quick(GameConfig::embedded(Difficulty::Hard).unwrap());
    hard.balance.normal_speed = 5.0;
    let session = Session::new(vec![quick_config(), hard], Arc::clone(&storage));
    let screen = start_stage(&session, "stage-1-hard");
    wait_for(&screen, |s| s.phase == Phase::Clear);
    let records = storage.records().unwrap();
    let names: Vec<_> = records.stages.keys().map(|id| id.0.as_str()).collect();
    assert_eq!(names, ["stage-1-hard"]);
}

#[test]
fn 過ぎた時間と速度の分だけ_ゲームが進む() {
    let config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let normal = 1.5;
    let mut play = Play::new(Game::new(&config, &stage(1), SEED).unwrap(), normal);
    let mut run = |speed| {
        play.speed = speed;
        let before = play.game.snapshot().elapsed_seconds;
        for _ in 0..20 {
            play.advance(Duration::from_millis(100));
        }
        play.game.snapshot().elapsed_seconds - before
    };
    assert!((run(Speed::Normal) - 2.0 * normal).abs() < 0.05);
    assert!((run(Speed::Double) - 4.0 * normal).abs() < 0.05);
    assert_eq!(run(Speed::Paused), 0.0);
    assert!((run(Speed::Normal) - 2.0 * normal).abs() < 0.05);
}

#[test]
fn 設定の倍率の速さで_ゲームが進む() {
    let mut config = GameConfig::embedded(Difficulty::Easy).unwrap();
    // 混んだ環境でも見分けられるように、大きくする
    config.balance.normal_speed = 20.0;
    let nowhere = std::env::temp_dir().join("simple-factory-flow-test-unused");
    let session = Session::new(vec![config], Arc::new(Storage::open(&nowhere)));
    let started = Instant::now();
    let screen = start(&session);
    wait_for(&screen, |s| s.elapsed_seconds > 5.0);
    assert!(started.elapsed() < Duration::from_secs(4));
}

#[test]
fn 始めると_進んだ状態が画面に届き続ける() {
    let session = session();
    let screen = start(&session);
    let first = screen.recv_timeout(PATIENCE).unwrap();
    assert_eq!(first.stage.id, stage(1));
    let later = wait_for(&screen, |s| s.elapsed_seconds > first.elapsed_seconds + 0.2);
    assert_eq!((later.week, later.day), (1, 1));
}

#[test]
fn 停止中は時間が進まず_配線の変更だけが画面に届く() {
    let session = session();
    let screen = start(&session);
    wait_for(&screen, |s| s.elapsed_seconds > 0.0);
    session.set_speed(Speed::Paused).unwrap();
    let paused = now(&session);
    // 止める前に送った分を取り除く
    drain(&screen);
    assert_eq!(drain(&screen), [], "変化がなければ送らない");

    let line = session
        .with_game(|game| game.connect(&id("n1"), &id("n4")))
        .unwrap();
    let changed = wait_for(&screen, |_| true);
    assert_eq!(changed.lines.last().map(|l| l.id), Some(line));
    assert_eq!(changed.elapsed_seconds, paused.elapsed_seconds);

    session.set_speed(Speed::Normal).unwrap();
    wait_for(&screen, |s| s.elapsed_seconds > paused.elapsed_seconds);
}

#[test]
fn やり直しを繰り返しても_前のループは残らない() {
    let session = session();
    // ループが終わると、渡した関数ごと捨てられて数が減る
    let running = Arc::new(());
    let (sender, screen) = mpsc::channel();
    for round in 0..20 {
        let (running, sender) = (Arc::clone(&running), sender.clone());
        session
            .start(&stage(1), SEED, move |snapshot| {
                let _running = &running;
                sender.send((round, snapshot)).is_ok()
            })
            .unwrap();
    }
    assert_eq!(Arc::strong_count(&running), 2, "動いているループは1つだけ");

    while screen.try_recv().is_ok() {}
    let (round, _) = screen.recv_timeout(PATIENCE).unwrap();
    assert_eq!(round, 19);
}

#[test]
fn やり直すと_最初の状態から1倍速で始まる() {
    let session = session();
    let screen = start(&session);
    wait_for(&screen, |s| s.elapsed_seconds > 0.3);
    session.set_speed(Speed::Paused).unwrap();

    let screen = start(&session);
    let first = screen.recv_timeout(PATIENCE).unwrap();
    assert!(first.elapsed_seconds < 0.3);
    wait_for(&screen, |s| s.elapsed_seconds > 0.3);
}

#[test]
fn 画面に送れなくなったら_ループを終える() {
    let session = session();
    let running = Arc::new(());
    let token = Arc::clone(&running);
    session
        .start(&stage(1), SEED, move |_| {
            let _token = &token;
            false
        })
        .unwrap();
    let deadline = Instant::now() + PATIENCE;
    while Arc::strong_count(&running) > 1 {
        assert!(Instant::now() < deadline, "ループが終わらない");
        thread::sleep(Duration::from_millis(5));
    }
    // ループが終わっていても、操作とやり直しはできる
    assert_eq!(session.set_speed(Speed::Paused), Ok(()));
    wait_for(&start(&session), |s| s.elapsed_seconds > 0.1);
}

#[test]
fn 画面に送っている間も_操作を受け付ける() {
    let session = Arc::new(session());
    let (entered, sending) = mpsc::channel();
    let (_release, gate) = mpsc::channel::<()>();
    session
        .start(&stage(1), SEED, move |_| {
            let _ = entered.send(());
            gate.recv().is_ok()
        })
        .unwrap();
    sending.recv_timeout(PATIENCE).unwrap();

    // 送信が終わらないうちに操作する
    let (done, finished) = mpsc::channel();
    let operator = Arc::clone(&session);
    thread::spawn(move || done.send(operator.set_speed(Speed::Paused)));
    assert_eq!(finished.recv_timeout(PATIENCE), Ok(Ok(())));
}

#[test]
fn 存在しないステージなら始めず_今のゲームを続ける() {
    let session = session();
    let screen = start(&session);
    assert_eq!(
        session.start(&stage(99), SEED, |_| true),
        Err(GameError::UnknownStage)
    );
    let before = now(&session);
    wait_for(&screen, |s| s.elapsed_seconds > before.elapsed_seconds);
}

#[test]
fn ゲームを始めるまでは_操作を受け付けない() {
    let session = session();
    assert_eq!(session.set_speed(Speed::Normal), Err(GameError::NotPlaying));
    assert_eq!(
        session.with_game(|game| game.connect(&id("n1"), &id("n4"))),
        Err(GameError::NotPlaying)
    );
}

#[test]
fn クリアすると_画面に届く前に1回だけ記録する() {
    let folder = TempFolder::new();
    let storage = Arc::new(Storage::open(folder.path()));
    let session = Session::new(vec![quick_config()], Arc::clone(&storage));
    let clears = |records: &Records| records.stages.get(&stage(1)).copied();
    for count in 1..=2 {
        let (sender, screen) = mpsc::channel();
        let reader = Arc::clone(&storage);
        session
            .start(&stage(1), SEED, move |snapshot| {
                let saved = (snapshot.phase == Phase::Clear).then(|| reader.records().unwrap());
                sender.send((snapshot, saved)).is_ok()
            })
            .unwrap();
        let (snapshot, saved) = loop {
            let (snapshot, saved) = screen.recv_timeout(PATIENCE).unwrap();
            if let Some(saved) = saved {
                break (snapshot, saved);
            }
        };
        let record = clears(&saved).unwrap();
        assert_eq!(record.clear_count, count);
        assert!(record.best_time_seconds <= snapshot.elapsed_seconds);
        if count == 1 {
            assert_eq!(record.best_time_seconds, snapshot.elapsed_seconds);
        }
        // クリアしたままにしても、増えない
        thread::sleep(QUIET);
        assert_eq!(clears(&storage.records().unwrap()), Some(record));
    }
}

#[test]
fn ゲームオーバーでは_記録しない() {
    let folder = TempFolder::new();
    let storage = Arc::new(Storage::open(folder.path()));
    let mut config = quick_config();
    config.initial_connections.clear();
    config.balance.overflow_duration = 0.1;
    let session = Session::new(vec![config], Arc::clone(&storage));
    let screen = start(&session);
    wait_for(&screen, |s| s.phase == Phase::GameOver);
    thread::sleep(QUIET);
    assert_eq!(storage.records(), Ok(Records::default()));
}

#[test]
fn 限界に挑戦してパンクすると_画面に届く前に_出荷数を1回だけ記録する() {
    let folder = TempFolder::new();
    let storage = Arc::new(Storage::open(folder.path()));
    let mut config = quick_config();
    config.balance.overflow_duration = 0.5;
    let session = Session::new(vec![config], Arc::clone(&storage));
    let (sender, screen) = mpsc::channel();
    let reader = Arc::clone(&storage);
    session
        .start(&stage(1), SEED, move |snapshot| {
            let saved = (snapshot.phase == Phase::GameOver).then(|| reader.records().unwrap());
            sender.send((snapshot, saved)).is_ok()
        })
        .unwrap();
    while screen.recv_timeout(PATIENCE).unwrap().0.phase != Phase::Clear {}
    let cleared = storage.records().unwrap();
    assert!(cleared.challenges.is_empty());

    session
        .with_game(|game| {
            game.start_challenge()?;
            // 出口をなくして、仕入れを詰まらせる
            for line in game.lines().iter().map(|line| line.id).collect::<Vec<_>>() {
                game.remove(line)?;
            }
            Ok(())
        })
        .unwrap();
    let (snapshot, saved) = loop {
        let (snapshot, saved) = screen.recv_timeout(PATIENCE).unwrap();
        if let Some(saved) = saved {
            break (snapshot, saved);
        }
    };
    assert!(snapshot.challenging);
    assert_eq!(
        saved.challenges.get(&stage(1)),
        Some(&snapshot.shipped_count)
    );
    assert_eq!(saved.stages, cleared.stages, "クリアの記録は変えない");
    thread::sleep(QUIET);
    assert_eq!(storage.records(), Ok(saved));
}

#[test]
fn 記録を残せなくても_クリアを画面に送る() {
    let folder = TempFolder::new();
    // 保存先のフォルダと同じ名前のファイルがあると、書けない
    let blocked = folder.path().join("file");
    std::fs::write(&blocked, "").unwrap();
    let storage = Arc::new(Storage::open(&blocked));
    let session = Session::new(vec![quick_config()], Arc::clone(&storage));
    wait_for(&start(&session), |s| s.phase == Phase::Clear);
    assert_eq!(storage.records(), Err(StorageError::SaveFailed));
}
