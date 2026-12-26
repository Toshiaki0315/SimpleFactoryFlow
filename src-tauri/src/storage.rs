//! 記録のファイルへの保存。

use std::fs::{self, File};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;

use factory_core::config::StageId;
use factory_core::records::Records;
use serde::{Deserialize, Serialize};

use crate::lock::lock;

/// ファイルの形の版。形を変えたら増やす。
const VERSION: u32 = 1;

const FILE_NAME: &str = "records.json";
/// 読めなかったファイルの控え。
const BACKUP_NAME: &str = "records.json.bak";
/// 書きかけのファイル。書き終えてから置き換える。
const DRAFT_NAME: &str = "records.json.tmp";

/// ファイルに書く内容。
#[derive(Serialize, Deserialize)]
struct RecordsFile {
    version: u32,
    #[serde(flatten)]
    records: Records,
}

/// 記録を扱えなかった理由。画面の文言は TypeScript 側で決める。
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[cfg_attr(test, derive(ts_rs::TS), ts(export))]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum StorageError {
    /// ファイルに書けなかった。
    SaveFailed,
}

/// 記録と、その保存先。
pub struct Storage {
    /// 保存先のフォルダ。読めなかったファイルの控えを残せなければ、上書きしないように `None`。
    folder: Option<PathBuf>,
    state: Mutex<State>,
}

struct State {
    records: Records,
    /// ファイルに書いていない変更があるか。
    unsaved: bool,
}

impl Storage {
    /// `folder` にある記録を読む。読めなければ控えに移し、初期値で始める。
    pub fn open(folder: &Path) -> Self {
        let (records, writable) = match read(folder) {
            Ok(records) => (records, true),
            Err(error) if error.kind() == ErrorKind::NotFound => (Records::default(), true),
            Err(_) => {
                let moved = fs::rename(folder.join(FILE_NAME), folder.join(BACKUP_NAME));
                (Records::default(), moved.is_ok())
            }
        };
        Self {
            folder: writable.then(|| folder.to_owned()),
            state: Mutex::new(State {
                records,
                unsaved: false,
            }),
        }
    }

    /// 保存してある記録。書けなかった変更が残っていれば、もう一度書いてみる。
    pub fn records(&self) -> Result<Records, StorageError> {
        let mut state = lock(&self.state);
        self.save(&mut state)?;
        Ok(state.records.clone())
    }

    /// クリアしたことを残す。
    pub fn add_clear(&self, stage: &StageId, seconds: f64) -> Result<(), StorageError> {
        let mut state = lock(&self.state);
        state.records.add_clear(stage, seconds);
        state.unsaved = true;
        self.save(&mut state)
    }

    /// 初回案内を見たことを残す。
    pub fn mark_tutorial_seen(&self) -> Result<(), StorageError> {
        let mut state = lock(&self.state);
        if !state.records.tutorial_seen {
            state.records.tutorial_seen = true;
            state.unsaved = true;
        }
        self.save(&mut state)
    }

    /// 書いていない変更があれば書く。
    fn save(&self, state: &mut State) -> Result<(), StorageError> {
        if !state.unsaved {
            return Ok(());
        }
        let folder = self.folder.as_deref().ok_or(StorageError::SaveFailed)?;
        write(folder, &state.records).map_err(|_| StorageError::SaveFailed)?;
        state.unsaved = false;
        Ok(())
    }
}

fn read(folder: &Path) -> io::Result<Records> {
    let file: RecordsFile = serde_json::from_slice(&fs::read(folder.join(FILE_NAME))?)?;
    if file.version == VERSION && file.records.is_valid() {
        Ok(file.records)
    } else {
        Err(ErrorKind::InvalidData.into())
    }
}

/// 途中で終了しても前の記録が残るように、別のファイルに書き終えてから置き換える。
fn write(folder: &Path, records: &Records) -> io::Result<()> {
    let content = serde_json::to_vec_pretty(&RecordsFile {
        version: VERSION,
        records: records.clone(),
    })?;
    fs::create_dir_all(folder)?;
    let draft = folder.join(DRAFT_NAME);
    let mut file = File::create(&draft)?;
    file.write_all(&content)?;
    file.sync_all()?;
    fs::rename(draft, folder.join(FILE_NAME))
}

#[cfg(test)]
pub mod tests;
