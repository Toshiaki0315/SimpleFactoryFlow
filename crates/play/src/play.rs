//! 1回分のゲームと、それを実時間で進める方法。

use std::time::Duration;

use factory_core::config::{ConfigError, GameConfig, StageId};
use factory_core::difficulty::Difficulty;
use factory_core::snapshot::StageSummary;
use factory_core::state::{Game, GameError, Phase};

use crate::clock::{Clock, Speed};
use crate::ledger::Change;

/// 遊べるステージの、難易度ごとの設定。
pub struct Catalog {
    configs: Vec<GameConfig>,
}

impl Catalog {
    pub fn new(configs: Vec<GameConfig>) -> Self {
        Self { configs }
    }

    /// 埋め込んだ、すべての難易度の設定を読み込む。
    pub fn embedded() -> Result<Self, ConfigError> {
        let configs = Difficulty::ALL.into_iter().map(GameConfig::embedded);
        Ok(Self::new(configs.collect::<Result<_, _>>()?))
    }

    /// 選べるステージの一覧。難易度ごとにまとめて並べる。
    pub fn stages(&self) -> Vec<StageSummary> {
        self.configs
            .iter()
            .flat_map(GameConfig::summaries)
            .collect()
    }

    /// ステージの初期状態から、1倍速で始める。
    pub fn start(&self, stage: &StageId, seed: u64) -> Result<Play, GameError> {
        let config = self
            .configs
            .iter()
            .find(|config| config.stages.iter().any(|each| each.id == *stage))
            .ok_or(GameError::UnknownStage)?;
        Ok(Play {
            game: Game::new(config, stage, seed)?,
            clock: Clock::new(config.balance.normal_speed),
            speed: Speed::Normal,
        })
    }
}

/// 1回分のゲームと、その進み方。
pub struct Play {
    game: Game,
    clock: Clock,
    speed: Speed,
}

impl Play {
    /// 操作や表示に使う、ゲームの状態。
    pub fn game(&mut self) -> &mut Game {
        &mut self.game
    }

    /// 再生速度を変える。
    pub fn set_speed(&mut self, speed: Speed) {
        self.speed = speed;
    }

    /// 実時間が `elapsed` だけ過ぎた分を進める。その間に決着したら、記録に残す変更を返す。
    pub fn advance(&mut self, elapsed: Duration) -> Option<Change> {
        let before = self.game.phase();
        for _ in 0..self.clock.ticks(elapsed, self.speed) {
            self.game.step();
        }
        let phase = self.game.phase();
        if phase == before {
            return None;
        }
        let stage = self.game.stage().id.clone();
        match phase {
            Phase::Clear => Some(Change::Clear {
                stage,
                seconds: self.game.snapshot().elapsed_seconds,
            }),
            Phase::GameOver if self.game.is_challenging() => Some(Change::Challenge {
                stage,
                shipped: self.game.shipped_count(),
            }),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests;
