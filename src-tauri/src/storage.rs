//! 記録のファイルへの保存。

use std::fs::{self, File, TryLockError};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use factory_core::config::StageId;
use factory_core::records::Records;
use serde::{Deserialize, Serialize};

use crate::lock::lock;

/// ファイルの形の版。前の版のアプリが読むと困る変え方をしたら増やす。
///
/// 増やすと、前の版のアプリには壊れて見え、控えに移される。項目を足すだけなら、増やさない。
const VERSION: u32 = 1;

const FILE_NAME: &str = "records.json";
/// 壊れていたファイルの控え。
const BACKUP_NAME: &str = "records.json.bak";
/// 書きかけのファイル。書き終えてから置き換える。
const DRAFT_NAME: &str = "records.json.tmp";
/// ほかに起動しているアプリが書き終わるのを、待つ長さの上限。
const LOCK_WAIT: Duration = Duration::from_secs(1);
/// 書き終わったかを確かめる間隔。
const LOCK_RETRY: Duration = Duration::from_millis(5);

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
///
/// 開発版と配布版のように、同じ保存先を使うアプリが同時に動くことがある。
/// 互いの記録を消さないように、書くたびにファイルを読み直し、自分の変更だけを足す。
pub struct Storage {
    folder: PathBuf,
    state: Mutex<State>,
}

#[derive(Default)]
struct State {
    /// 最後に分かった、ファイルの中の記録。
    known: Records,
    /// ファイルに書いていない変更。
    pending: Vec<Change>,
}

/// 記録に加える変更。
enum Change {
    Clear { stage: StageId, seconds: f64 },
    Challenge { stage: StageId, shipped: u32 },
    TutorialSeen,
}

/// 記録のファイルの様子。
enum Found {
    Records(Records),
    Missing,
    /// 壊れている、版が違う、ありえない値がある。
    Broken,
    /// 開けないだけで、中身は無事かもしれない。
    Unreadable,
}

impl State {
    /// 書いていない変更も含めた記録。
    fn records(&self) -> Records {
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
}

impl Storage {
    /// `folder` に記録を残す。ファイルは、記録を使うたびに読む。
    pub fn open(folder: &Path) -> Self {
        Self {
            folder: folder.to_owned(),
            state: Mutex::default(),
        }
    }

    /// 保存してある記録。書けなかった変更が残っていれば、もう一度書いてみる。
    pub fn records(&self) -> Result<Records, StorageError> {
        let mut state = lock(&self.state);
        self.sync(&mut state)?;
        Ok(state.records())
    }

    /// クリアしたことを残す。
    pub fn add_clear(&self, stage: &StageId, seconds: f64) -> Result<(), StorageError> {
        let mut state = lock(&self.state);
        let stage = stage.clone();
        state.pending.push(Change::Clear { stage, seconds });
        self.save(&mut state)
    }

    /// 限界に挑戦して、パンクするまでの出荷数を残す。
    pub fn add_challenge(&self, stage: &StageId, shipped: u32) -> Result<(), StorageError> {
        let mut state = lock(&self.state);
        let stage = stage.clone();
        state.pending.push(Change::Challenge { stage, shipped });
        self.save(&mut state)
    }

    /// 初回案内を見たことを残す。
    pub fn mark_tutorial_seen(&self) -> Result<(), StorageError> {
        let mut state = lock(&self.state);
        if !state.records().tutorial_seen {
            state.pending.push(Change::TutorialSeen);
        }
        self.save(&mut state)
    }

    /// 加えた変更を書く。書けなくても覚えておき、次の機会に書く。
    fn save(&self, state: &mut State) -> Result<(), StorageError> {
        self.sync(state).map_err(|_| StorageError::SaveFailed)
    }

    /// ファイルを読み、書いていない変更があれば足して書く。壊れていれば、控えに移して書き直す。
    fn sync(&self, state: &mut State) -> Result<(), StorageError> {
        if state.pending.is_empty() {
            match find(&self.folder) {
                Found::Records(records) => {
                    state.known = records;
                    return Ok(());
                }
                Found::Missing => return Ok(()),
                Found::Unreadable => return Err(StorageError::ReadFailed),
                Found::Broken => {}
            }
        }
        // 読んでから書き終えるまでの間に、ほかのアプリが書かないようにする
        let _guard = lock_folder(&self.folder).map_err(|_| StorageError::SaveFailed)?;
        match find(&self.folder) {
            Found::Records(records) => state.known = records,
            Found::Missing => {}
            Found::Unreadable => return Err(StorageError::ReadFailed),
            Found::Broken => {
                // ファイルは案内を閉じたときに初めてできる。あった以上、案内はもう見ている
                state.known.tutorial_seen = true;
                let backup = self.folder.join(BACKUP_NAME);
                if fs::rename(self.folder.join(FILE_NAME), backup).is_ok() {
                    // 次に起動したときも案内を出さないように、書いておく
                    state.pending.push(Change::TutorialSeen);
                } else if !state.pending.is_empty() {
                    // 控えを残せないまま、上書きしない
                    return Err(StorageError::SaveFailed);
                }
            }
        }
        if !state.pending.is_empty() {
            let records = state.records();
            write(&self.folder, &records).map_err(|_| StorageError::SaveFailed)?;
            state.known = records;
            state.pending.clear();
        }
        Ok(())
    }
}

/// 記録のファイルを読む。
fn find(folder: &Path) -> Found {
    match fs::read(folder.join(FILE_NAME)) {
        Ok(content) => parse(&content).map_or(Found::Broken, Found::Records),
        Err(error) if is_missing(&error) => Found::Missing,
        Err(_) => Found::Unreadable,
    }
}

/// 同じ保存先を使うアプリのうち、1つだけが書けるようにする。返した値を手放すと、ほかが書ける。
///
/// 余計なファイルを残さないように、フォルダそのものをロックする。
fn lock_folder(folder: &Path) -> io::Result<File> {
    fs::create_dir_all(folder)?;
    let handle = File::open(folder)?;
    let deadline = Instant::now() + LOCK_WAIT;
    loop {
        match handle.try_lock() {
            Ok(()) => return Ok(handle),
            Err(TryLockError::WouldBlock) if Instant::now() < deadline => {
                thread::sleep(LOCK_RETRY);
            }
            Err(error) => return Err(error.into()),
        }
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

fn to_json(records: &Records) -> serde_json::Result<Vec<u8>> {
    serde_json::to_vec_pretty(&RecordsFile {
        version: VERSION,
        records: records.clone(),
    })
}

/// 途中で終了しても前の記録が残るように、別のファイルに書き終えてから置き換える。
///
/// 書きかけのファイルの名前は1つなので、`lock_folder` でロックしてから呼ぶ。
fn write(folder: &Path, records: &Records) -> io::Result<()> {
    let content = to_json(records)?;
    let draft = folder.join(DRAFT_NAME);
    let mut file = create_draft(&draft)?;
    file.write_all(&content)?;
    file.sync_all()?;
    fs::rename(draft, folder.join(FILE_NAME))
}

/// 書きかけのファイルを、新しく作る。
///
/// 同じ名前のリンクがあると、開いて書いたときにリンク先を壊してしまう。前に終了したときの書きかけも含めて
/// 取り除き、そのあとに何かができていれば、開かずに失敗させる。
fn create_draft(path: &Path) -> io::Result<File> {
    match fs::remove_file(path) {
        Err(error) if error.kind() != ErrorKind::NotFound => Err(error),
        _ => File::create_new(path),
    }
}

#[cfg(test)]
pub mod tests;
