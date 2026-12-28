//! ゲームの数値とステージの読み込み。数値の正は `data/*.json`。
//!
//! 難は、易と違う数値だけを `hard-balance.json` に持つ。
//! ステージの個性は、共通の値と違うところだけを `stage-layouts.json`（難は `hard-stage-layouts.json`）に持つ。

mod balance;
mod error;
mod layout;
mod stages;

use std::collections::BTreeMap;

use serde::de::DeserializeOwned;
use serde_json::{Map, Value};

pub use balance::{Area, Balance};
pub use error::ConfigError;
pub use layout::Layout;
pub use stages::{InitialConnection, InitialNode, Stage, StageId};

use crate::difficulty::Difficulty;
use stages::StagesFile;

const BALANCE_JSON: &str = include_str!("../../../data/balance.json");
const STAGES_JSON: &str = include_str!("../../../data/stages.json");
const STAGE_LAYOUTS_JSON: &str = include_str!("../../../data/stage-layouts.json");
const HARD_BALANCE_JSON: &str = include_str!("../../../data/hard-balance.json");
const HARD_STAGES_JSON: &str = include_str!("../../../data/hard-stages.json");
const HARD_STAGE_LAYOUTS_JSON: &str = include_str!("../../../data/hard-stage-layouts.json");

/// 1つの難易度の、検証済みの設定一式。
#[derive(Debug, Clone, PartialEq)]
pub struct GameConfig {
    pub difficulty: Difficulty,
    pub balance: Balance,
    pub stages: Vec<Stage>,
    pub initial_nodes: Vec<InitialNode>,
    pub initial_connections: Vec<InitialConnection>,
}

impl GameConfig {
    /// アプリに埋め込んだ `data/*.json` を読み込む。
    pub fn embedded(difficulty: Difficulty) -> Result<Self, ConfigError> {
        match difficulty {
            Difficulty::Easy => Self::from_json(difficulty, BALANCE_JSON, STAGES_JSON)?
                .with_layouts("stage-layouts.json", STAGE_LAYOUTS_JSON),
            Difficulty::Hard => {
                let balance = overlay(BALANCE_JSON, HARD_BALANCE_JSON)?;
                Self::from_json(difficulty, &balance, HARD_STAGES_JSON)?
                    .with_layouts("hard-stage-layouts.json", HARD_STAGE_LAYOUTS_JSON)
            }
        }
    }

    /// ステージごとの個性を加える。`text` は、ステージの ID ごとに `Layout` を書いた JSON。
    pub fn with_layouts(mut self, file: &'static str, text: &str) -> Result<Self, ConfigError> {
        for (id, layout) in parse::<BTreeMap<StageId, Layout>>(file, text)? {
            let stage = self.stages.iter_mut().find(|stage| stage.id == id);
            let Some(stage) = stage else {
                return Err(ConfigError::Invalid {
                    field: id.0,
                    reason: "存在しないステージです",
                });
            };
            layout
                .validate(&self.balance, &self.initial_nodes, self.difficulty.flow())
                .map_err(|error| error.within(&id.0))?;
            stage.layout = Some(layout);
        }
        Ok(self)
    }

    /// JSON を読み込み、不正な値があれば拒否する。ステージの個性は加えない。
    pub fn from_json(
        difficulty: Difficulty,
        balance: &str,
        stages: &str,
    ) -> Result<Self, ConfigError> {
        let flow = difficulty.flow();
        let balance: Balance = parse("balance.json", balance)?;
        balance.validate(flow)?;
        let file = match difficulty {
            Difficulty::Easy => "stages.json",
            Difficulty::Hard => "hard-stages.json",
        };
        let stages: StagesFile = parse(file, stages)?;
        let initial_nodes = stages.validate(&balance, flow)?;
        Ok(Self {
            difficulty,
            balance,
            initial_nodes,
            stages: stages.stages,
            initial_connections: stages.initial_connections,
        })
    }
}

/// 易の数値に、難で違う項目を重ねる。項目の中身は混ぜず、まるごと置き換える。
fn overlay(base: &str, changes: &str) -> Result<String, ConfigError> {
    let mut merged: Map<String, Value> = parse("balance.json", base)?;
    merged.extend(parse::<Map<String, Value>>("hard-balance.json", changes)?);
    Ok(Value::Object(merged).to_string())
}

fn parse<T: DeserializeOwned>(file: &'static str, text: &str) -> Result<T, ConfigError> {
    serde_json::from_str(text).map_err(|error| ConfigError::Parse {
        file,
        message: error.to_string(),
    })
}

#[cfg(test)]
mod tests;
