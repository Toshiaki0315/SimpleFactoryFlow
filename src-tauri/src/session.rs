//! 進行中のゲームと、それを実時間で進めるループ。

use std::sync::mpsc::{self, Receiver, RecvTimeoutError, Sender};
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};
use std::time::{Duration, Instant};

use factory_core::config::{GameConfig, StageId};
use factory_core::snapshot::{Snapshot, StageSummary};
use factory_core::state::{Game, GameError, Phase};
use factory_core::step::TICK_SECONDS;

use crate::clock::{Clock, Speed};
use crate::lock::lock;
use crate::storage::Storage;

/// アプリに1つだけ置く。同時に動くゲームは1つまで。
pub struct Session {
    /// 難易度ごとの設定。
    configs: Vec<GameConfig>,
    storage: Arc<Storage>,
    current: Mutex<Option<GameLoop>>,
}

impl Session {
    /// クリアしたら `storage` に記録を残す。
    pub fn new(configs: Vec<GameConfig>, storage: Arc<Storage>) -> Self {
        Self {
            configs,
            storage,
            current: Mutex::new(None),
        }
    }

    /// 選べるステージの一覧。難易度ごとにまとめて並べる。
    pub fn stages(&self) -> Vec<StageSummary> {
        self.configs
            .iter()
            .flat_map(GameConfig::summaries)
            .collect()
    }

    /// ゲームを1倍速で始める。前のゲームがあれば、ループごと終わらせる。
    ///
    /// 状態が変わるたびに `send` を呼ぶ。`send` が `false` を返したら、ループを終える。
    pub fn start(
        &self,
        stage: &StageId,
        seed: u64,
        send: impl FnMut(Snapshot) -> bool + Send + 'static,
    ) -> Result<(), GameError> {
        let config = self
            .configs
            .iter()
            .find(|config| config.stages.iter().any(|each| each.id == *stage))
            .ok_or(GameError::UnknownStage)?;
        let game = Game::new(config, stage, seed)?;
        // 同時に呼ばれても2つ動かないように、入れ替えが終わるまでロックを持つ
        let mut current = lock(&self.current);
        if let Some(previous) = current.take() {
            previous.stop();
        }
        *current = Some(GameLoop::spawn(
            Play::new(game, config.balance.normal_speed),
            Arc::clone(&self.storage),
            send,
        ));
        Ok(())
    }

    /// 再生速度を変える。
    pub fn set_speed(&self, speed: Speed) -> Result<(), GameError> {
        self.with_play(|play| {
            play.speed = speed;
            Ok(())
        })
    }

    /// 進行中のゲームを操作する。
    pub fn with_game<T>(
        &self,
        operation: impl FnOnce(&mut Game) -> Result<T, GameError>,
    ) -> Result<T, GameError> {
        self.with_play(|play| operation(&mut play.game))
    }

    fn with_play<T>(
        &self,
        operation: impl FnOnce(&mut Play) -> Result<T, GameError>,
    ) -> Result<T, GameError> {
        let current = lock(&self.current);
        let running = current.as_ref().ok_or(GameError::NotPlaying)?;
        operation(&mut lock(&running.play))
    }
}

/// 記録に残す出来事。
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum Finish {
    Cleared,
    /// 限界に挑戦して、パンクした。
    ChallengeEnded,
}

/// 1回分のゲームと、その進み方。
struct Play {
    game: Game,
    clock: Clock,
    speed: Speed,
}

impl Play {
    fn new(game: Game, normal_speed: f64) -> Self {
        Self {
            game,
            clock: Clock::new(normal_speed),
            speed: Speed::Normal,
        }
    }

    /// 実時間が `elapsed` だけ過ぎた分を進め、その間に起きた、記録に残す出来事を返す。
    fn advance(&mut self, elapsed: Duration) -> Option<Finish> {
        let before = self.game.phase();
        for _ in 0..self.clock.ticks(elapsed, self.speed) {
            self.game.step();
        }
        match self.game.phase() {
            phase if phase == before => None,
            Phase::Clear => Some(Finish::Cleared),
            Phase::GameOver if self.game.is_challenging() => Some(Finish::ChallengeEnded),
            _ => None,
        }
    }
}

/// 別スレッドで動く、1回分のゲームのループ。
struct GameLoop {
    play: Arc<Mutex<Play>>,
    /// 手放すと、ループが終わる。
    stop: Sender<()>,
    thread: JoinHandle<()>,
}

impl GameLoop {
    fn spawn(
        play: Play,
        storage: Arc<Storage>,
        send: impl FnMut(Snapshot) -> bool + Send + 'static,
    ) -> Self {
        let play = Arc::new(Mutex::new(play));
        let (stop, stopped) = mpsc::channel();
        let shared = Arc::clone(&play);
        let thread = thread::spawn(move || run(&shared, &storage, &stopped, send));
        Self { play, stop, thread }
    }

    /// ループを終わらせ、終わるまで待つ。
    fn stop(self) {
        drop(self.stop);
        // 開発版では、ループが異常終了していても次を始められる。配布版では、そのときアプリごと終わる
        let _ = self.thread.join();
    }
}

/// 止められるまで、1刻みの長さごとにゲームを進め、変化があれば送る。クリアしたときと、限界に挑戦してパンクしたときは、記録を残す。
fn run(
    play: &Mutex<Play>,
    storage: &Storage,
    stopped: &Receiver<()>,
    mut send: impl FnMut(Snapshot) -> bool,
) {
    let interval = Duration::from_secs_f64(TICK_SECONDS);
    let mut last = Instant::now();
    let mut sent = None;
    loop {
        let now = Instant::now();
        let (snapshot, finish) = {
            let mut play = lock(play);
            let finish = play.advance(now - last);
            (play.game.snapshot(), finish)
        };
        last = now;
        // 結果が届いた画面が、すぐに記録を読めるように先に残す。失敗は、画面が記録を読むときに伝わる
        let stage = &snapshot.stage.id;
        let _ = match finish {
            Some(Finish::Cleared) => storage.add_clear(stage, snapshot.elapsed_seconds),
            Some(Finish::ChallengeEnded) => storage.add_challenge(stage, snapshot.shipped_count),
            None => Ok(()),
        };
        // 送る間に操作を待たせないように、ロックを放してから送る
        if sent.as_ref() != Some(&snapshot) {
            if !send(snapshot.clone()) {
                return;
            }
            sent = Some(snapshot);
        }
        if stopped.recv_timeout(interval) != Err(RecvTimeoutError::Timeout) {
            return;
        }
    }
}

#[cfg(test)]
mod tests;
