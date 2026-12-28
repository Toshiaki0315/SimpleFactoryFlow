//! 遊んだ記録。ファイルへの保存は行わない。

use std::collections::BTreeMap;

use serde::{Deserialize, Serialize};

use crate::config::StageId;

/// ゲームをまたいで残す記録。
#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct Records {
    /// 初回案内を見たか。
    pub tutorial_seen: bool,
    /// クリアしたことのあるステージの記録。
    pub stages: BTreeMap<StageId, StageRecord>,
    /// 限界に挑戦の、ステージごとの最多出荷数。前の形のファイルには、ない。
    #[serde(default)]
    pub challenges: BTreeMap<StageId, u32>,
}

/// 1つのステージの記録。
#[derive(Debug, Clone, Copy, PartialEq, Serialize, Deserialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(rename_all = "camelCase")]
pub struct StageRecord {
    pub clear_count: u32,
    /// 最短のクリアタイム（ゲーム内の秒）。
    pub best_time_seconds: f64,
}

impl Records {
    /// クリアしたことを残す。
    pub fn add_clear(&mut self, stage: &StageId, seconds: f64) {
        let record = self.stages.entry(stage.clone()).or_insert(StageRecord {
            clear_count: 0,
            best_time_seconds: seconds,
        });
        record.clear_count = record.clear_count.saturating_add(1);
        record.best_time_seconds = record.best_time_seconds.min(seconds);
    }

    /// 限界に挑戦して、パンクするまでの出荷数を残す。
    pub fn add_challenge(&mut self, stage: &StageId, shipped: u32) {
        let best = self.challenges.entry(stage.clone()).or_insert(shipped);
        *best = shipped.max(*best);
    }

    /// ありえない値を含まないか。
    pub fn is_valid(&self) -> bool {
        self.challenges.values().all(|&shipped| shipped > 0)
            && self.stages.values().all(|record| {
                let seconds = record.best_time_seconds;
                record.clear_count > 0 && seconds > 0.0 && seconds.is_finite()
            })
    }
}

#[cfg(test)]
mod tests;
