//! 保存する記録の形と、まだ書いていない変更。

use factory_core::config::StageId;
use factory_core::records::Records;
use serde::{Deserialize, Serialize};

/// 保存する形の版。前の版のアプリが読むと困る変え方をしたら増やす。
///
/// 増やすと、前の版のアプリには壊れて見え、控えに移される。項目を足すだけなら、増やさない。
const VERSION: u32 = 1;

/// 保存する内容。
#[derive(Serialize, Deserialize)]
struct SavedRecords {
    version: u32,
    #[serde(flatten)]
    records: Records,
}

/// 記録を扱えなかった理由。画面の文言は TypeScript 側で決める。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StorageError {
    /// 保存先を開けなかった。前の記録は、残っているかもしれない。
    ReadFailed,
    /// 保存先に書けなかった。
    SaveFailed,
}

/// 記録に加える変更。
#[derive(Debug, Clone, PartialEq)]
pub enum Change {
    Clear { stage: StageId, seconds: f64 },
    Challenge { stage: StageId, shipped: u32 },
    TutorialSeen,
}

/// 保存先の記録と、そこに足す変更。
///
/// 同じ保存先を使うアプリや画面が、同時に動くことがある。互いの記録を消さないように、
/// 書くたびに保存先を読み直し、自分の変更だけを足す。
#[derive(Debug, Default)]
pub struct Ledger {
    /// 最後に分かった、保存先の中の記録。
    pub known: Records,
    /// 保存先に書いていない変更。
    pub pending: Vec<Change>,
}

impl Ledger {
    /// 書いていない変更も含めた記録。
    pub fn records(&self) -> Records {
        let mut records = self.known.clone();
        for change in &self.pending {
            match change {
                Change::Clear { stage, seconds } => records.add_clear(stage, *seconds),
                Change::Challenge { stage, shipped } => records.add_challenge(stage, *shipped),
                Change::TutorialSeen => records.tutorial_seen = true,
            }
        }
        records
    }

    /// `records()` を保存先に書き終えたことにする。
    pub fn written(&mut self) {
        self.known = self.records();
        self.pending.clear();
    }
}

/// 保存先の中身を記録に直す。壊れている、版が違う、ありえない値があるときは `None`。
pub fn parse(content: &[u8]) -> Option<Records> {
    let saved: SavedRecords = serde_json::from_slice(content).ok()?;
    (saved.version == VERSION && saved.records.is_valid()).then_some(saved.records)
}

/// 記録を、保存する形にする。
pub fn to_json(records: &Records) -> serde_json::Result<Vec<u8>> {
    serde_json::to_vec_pretty(&SavedRecords {
        version: VERSION,
        records: records.clone(),
    })
}

#[cfg(test)]
mod tests;
