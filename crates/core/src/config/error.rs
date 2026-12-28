use thiserror::Error;

use crate::node::NodeId;

/// 設定を読み込めない理由。
#[derive(Debug, Clone, PartialEq, Eq, Error)]
pub enum ConfigError {
    #[error("{file} を読み取れません: {message}")]
    Parse { file: &'static str, message: String },
    #[error("{field} が不正です: {reason}")]
    Invalid { field: String, reason: &'static str },
    #[error("初期接続が、存在しないノード {0} を指しています")]
    UnknownNode(NodeId),
}

impl ConfigError {
    /// 不正な項目の名前に、それを含む項目 `parent` を添える。
    pub(super) fn within(self, parent: &str) -> Self {
        match self {
            Self::Invalid { field, reason } => Self::Invalid {
                field: format!("{parent}.{field}"),
                reason,
            },
            other => other,
        }
    }
}

/// 条件を満たさなければ `ConfigError::Invalid` にする。
pub(super) fn require(ok: bool, field: &str, reason: &'static str) -> Result<(), ConfigError> {
    if ok {
        return Ok(());
    }
    Err(ConfigError::Invalid {
        field: field.to_owned(),
        reason,
    })
}

pub(super) fn require_positive(field: &str, value: f64) -> Result<(), ConfigError> {
    require(value > 0.0, field, "0 より大きい値が必要です")
}
