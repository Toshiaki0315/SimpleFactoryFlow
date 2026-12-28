//! Web 版の画面から、ゲームを呼ぶ窓口。
//!
//! アプリの `src-tauri` にあたる。コマンドの名前と引数は、アプリと同じにする。
//! ブラウザのタイマーと保存先は画面側が受け持ち、値は JSON の文字列でやり取りする。

use std::time::Duration;

use factory_core::config::StageId;
use factory_core::line::LineId;
use factory_core::node::NodeId;
use factory_core::snapshot::Snapshot;
use factory_core::state::{Game, GameError};
use factory_core::upgrade::Upgrade;
use factory_play::clock::Speed;
use factory_play::ledger::{Change, Ledger, parse, to_json};
use factory_play::play::{Catalog, Play};
use serde::{Deserialize, Serialize};
use wasm_bindgen::prelude::wasm_bindgen;

/// 画面から届くコマンド。
#[derive(Deserialize)]
#[serde(
    tag = "command",
    rename_all = "snake_case",
    rename_all_fields = "camelCase"
)]
enum Command {
    ListStages,
    StartGame { stage_id: StageId, seed: u64 },
    SetSpeed { speed: Speed },
    ConnectionCandidates { from_id: NodeId },
    ConnectNodes { from_id: NodeId, to_id: NodeId },
    RemoveLine { line_id: LineId },
    ChooseUpgrade { upgrade_id: Upgrade },
    StartChallenge,
    LoadRecords,
    MarkTutorialSeen,
}

/// 時間を進めた結果。
#[derive(Serialize)]
struct Advanced<'a> {
    /// 前に渡したときから変わっていれば、今の状態。
    snapshot: Option<&'a Snapshot>,
    /// 記録に残す出来事があったか。
    recorded: bool,
}

/// 記録の保存先に対して、画面側がすること。
#[derive(Serialize)]
struct Merge {
    /// 今の中身が壊れているので、控えに移す。
    backup: bool,
    /// 新しく書く中身。書くものがなければ `None`。
    write: Option<String>,
}

/// 進行中のゲームと記録。ページに1つだけ置く。
#[wasm_bindgen]
pub struct Host {
    catalog: Catalog,
    play: Option<Play>,
    /// 最後に画面へ渡した状態。
    sent: Option<Snapshot>,
    ledger: Ledger,
}

impl Host {
    fn with(catalog: Catalog) -> Self {
        Self {
            catalog,
            play: None,
            sent: None,
            ledger: Ledger::default(),
        }
    }

    fn play(&mut self) -> Result<&mut Play, GameError> {
        self.play.as_mut().ok_or(GameError::NotPlaying)
    }

    fn game(&mut self) -> Result<&mut Game, GameError> {
        self.play().map(Play::game)
    }

    fn start(&mut self, stage: &StageId, seed: u64) -> Result<(), GameError> {
        self.play = Some(self.catalog.start(stage, seed)?);
        self.sent = None;
        Ok(())
    }

    fn set_speed(&mut self, speed: Speed) -> Result<(), GameError> {
        self.play()?.set_speed(speed);
        Ok(())
    }
}

#[wasm_bindgen]
impl Host {
    /// 埋め込んだ設定を読み込む。
    #[wasm_bindgen(constructor)]
    pub fn new() -> Result<Self, String> {
        Catalog::embedded()
            .map(Self::with)
            .map_err(|error| error.to_string())
    }

    /// コマンドを実行する。引数と一緒に `command` に名前を入れた JSON を受け取り、戻り値を JSON で返す。
    ///
    /// 断ったときは、理由の JSON で失敗する。
    pub fn call(&mut self, request: &str) -> Result<String, String> {
        let command =
            serde_json::from_str(request).map_err(|error| json_or_empty(&error.to_string()))?;
        match command {
            Command::ListStages => answer(Ok(self.catalog.stages())),
            Command::StartGame { stage_id, seed } => answer(self.start(&stage_id, seed)),
            Command::SetSpeed { speed } => answer(self.set_speed(speed)),
            Command::ConnectionCandidates { from_id } => {
                answer(self.game().map(|game| game.connection_candidates(&from_id)))
            }
            Command::ConnectNodes { from_id, to_id } => {
                answer(self.game().and_then(|game| game.connect(&from_id, &to_id)))
            }
            Command::RemoveLine { line_id } => {
                answer(self.game().and_then(|game| game.remove(line_id)))
            }
            Command::ChooseUpgrade { upgrade_id } => {
                answer(self.game().and_then(|game| game.choose_upgrade(upgrade_id)))
            }
            Command::StartChallenge => answer(self.game().and_then(Game::start_challenge)),
            Command::LoadRecords => answer(Ok(self.ledger.records())),
            Command::MarkTutorialSeen => {
                if !self.ledger.records().tutorial_seen {
                    self.ledger.pending.push(Change::TutorialSeen);
                }
                answer(Ok(()))
            }
        }
    }

    /// 実時間が `milliseconds` ミリ秒だけ過ぎた分を進め、`Advanced` の JSON を返す。
    pub fn advance(&mut self, milliseconds: f64) -> Result<String, String> {
        let elapsed = Duration::try_from_secs_f64(milliseconds / 1000.0).unwrap_or_default();
        let change = self.play.as_mut().and_then(|play| play.advance(elapsed));
        let recorded = change.is_some();
        self.ledger.pending.extend(change);
        let now = self.play.as_mut().map(|play| play.game().snapshot());
        let changed = now != self.sent;
        self.sent = now;
        to_text(&Advanced {
            snapshot: self.sent.as_ref().filter(|_| changed),
            recorded,
        })
    }

    /// 保存先の今の中身 `stored` に、まだ書いていない変更を足す。すべきことを `Merge` の JSON で返す。
    ///
    /// 言われたとおりに書けたら、`records_written` を呼ぶ。書けなければ、変更は覚えておく。
    #[wasm_bindgen(js_name = mergeRecords)]
    pub fn merge_records(&mut self, stored: Option<String>) -> Result<String, String> {
        let mut backup = false;
        if let Some(stored) = stored {
            match parse(stored.as_bytes()) {
                Some(records) => self.ledger.known = records,
                None => {
                    backup = true;
                    // 記録は案内を閉じたときに初めてできる。あった以上、案内はもう見ている。
                    // 変更にしておけば、覚えている分から書き直せる
                    if !self.ledger.pending.contains(&Change::TutorialSeen) {
                        self.ledger.pending.push(Change::TutorialSeen);
                    }
                }
            }
        }
        let changed = !self.ledger.pending.is_empty();
        let write = changed.then(|| records_text(&self.ledger)).transpose()?;
        to_text(&Merge { backup, write })
    }

    /// `merge_records` の言うとおりに、保存先へ書けた。
    #[wasm_bindgen(js_name = recordsWritten)]
    pub fn records_written(&mut self) {
        self.ledger.written();
    }
}

fn records_text(ledger: &Ledger) -> Result<String, String> {
    let content = to_json(&ledger.records()).map_err(|error| error.to_string())?;
    String::from_utf8(content).map_err(|error| error.to_string())
}

/// コマンドの結果を、成功も失敗も JSON にする。
fn answer<T: Serialize>(result: Result<T, GameError>) -> Result<String, String> {
    match result {
        Ok(value) => to_text(&value),
        Err(error) => Err(json_or_empty(&error)),
    }
}

fn to_text(value: &impl Serialize) -> Result<String, String> {
    serde_json::to_string(value).map_err(|error| json_or_empty(&error.to_string()))
}

fn json_or_empty(value: &impl Serialize) -> String {
    serde_json::to_string(value).unwrap_or_default()
}

#[cfg(test)]
mod tests;
