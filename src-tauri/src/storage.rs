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
/// 壊れていたファイルの控え。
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
    /// ファイルを開けなかった。前の記録は、ファイルに残っているかもしれない。
    ReadFailed,
    /// ファイルに書けなかった。
    SaveFailed,
}

/// 記録と、その保存先。
pub struct Storage {
    /// 保存先のフォルダ。元のファイルを上書きしないように、守るときは `None`。
    folder: Option<PathBuf>,
    /// ファイルを開けず、前の記録が分からないか。
    unreadable: bool,
    state: Mutex<State>,
}

struct State {
    records: Records,
    /// ファイルに書いていない変更があるか。
    unsaved: bool,
}

impl Storage {
    /// `folder` にある記録を読む。壊れていれば控えに移し、初期値で始める。
    pub fn open(folder: &Path) -> Self {
        match fs::read(folder.join(FILE_NAME)) {
            Ok(content) => match parse(&content) {
                Some(records) => Self::new(Some(folder), records),
                None => Self::replacing_broken(folder),
            },
            Err(error) if is_missing(&error) => Self::new(Some(folder), Records::default()),
            // 開けないだけで、中身は無事かもしれない。動かさず、上書きもしない
            Err(_) => Self {
                unreadable: true,
                ..Self::new(None, Records::default())
            },
        }
    }

    fn new(folder: Option<&Path>, records: Records) -> Self {
        Self {
            folder: folder.map(Path::to_owned),
            unreadable: false,
            state: Mutex::new(State {
                records,
                unsaved: false,
            }),
        }
    }

    /// 壊れたファイルを控えに移して始める。移せなければ、上書きしないように保存をやめる。
    fn replacing_broken(folder: &Path) -> Self {
        let moved = fs::rename(folder.join(FILE_NAME), folder.join(BACKUP_NAME)).is_ok();
        let records = Records {
            // ファイルは案内を閉じたときに初めてできる。あった以上、案内はもう見ている
            tutorial_seen: true,
            ..Records::default()
        };
        let storage = Self::new(moved.then_some(folder), records);
        // 次に起動したときも案内を出さないように、最初に読むときに書いておく
        lock(&storage.state).unsaved = moved;
        storage
    }

    /// 保存してある記録。書けなかった変更が残っていれば、もう一度書いてみる。
    pub fn records(&self) -> Result<Records, StorageError> {
        if self.unreadable {
            return Err(StorageError::ReadFailed);
        }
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

/// ファイルがないための失敗か。保存先と同じ名前のファイルが、フォルダの代わりにあるときも含む。
fn is_missing(error: &io::Error) -> bool {
    matches!(error.kind(), ErrorKind::NotFound | ErrorKind::NotADirectory)
}

/// ファイルの中身を記録に直す。壊れている、版が違う、ありえない値があるときは `None`。
fn parse(content: &[u8]) -> Option<Records> {
    let file: RecordsFile = serde_json::from_slice(content).ok()?;
    (file.version == VERSION && file.records.is_valid()).then_some(file.records)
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
