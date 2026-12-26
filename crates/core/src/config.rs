//! ゲームの数値とステージの読み込み。数値の正は `data/*.json`。

mod balance;
mod error;
mod stages;

use serde::de::DeserializeOwned;

pub use balance::{Area, Balance};
pub use error::ConfigError;
pub use stages::{InitialConnection, InitialNode, Stage, StageId};

use stages::StagesFile;

const BALANCE_JSON: &str = include_str!("../../../data/balance.json");
const STAGES_JSON: &str = include_str!("../../../data/stages.json");

/// 検証済みの設定一式。
#[derive(Debug, Clone, PartialEq)]
pub struct GameConfig {
    pub balance: Balance,
    pub stages: Vec<Stage>,
    pub initial_nodes: Vec<InitialNode>,
    pub initial_connections: Vec<InitialConnection>,
}

impl GameConfig {
    /// アプリに埋め込んだ `data/*.json` を読み込む。
    pub fn embedded() -> Result<Self, ConfigError> {
        Self::from_json(BALANCE_JSON, STAGES_JSON)
    }

    /// JSON を読み込み、不正な値があれば拒否する。
    pub fn from_json(balance: &str, stages: &str) -> Result<Self, ConfigError> {
        let balance: Balance = parse("balance.json", balance)?;
        balance.validate()?;
        let stages: StagesFile = parse("stages.json", stages)?;
        let initial_nodes = stages.validate(&balance)?;
        Ok(Self {
            balance,
            initial_nodes,
            stages: stages.stages,
            initial_connections: stages.initial_connections,
        })
    }
}

fn parse<T: DeserializeOwned>(file: &'static str, text: &str) -> Result<T, ConfigError> {
    serde_json::from_str(text).map_err(|error| ConfigError::Parse {
        file,
        message: error.to_string(),
    })
}

#[cfg(test)]
mod tests;
