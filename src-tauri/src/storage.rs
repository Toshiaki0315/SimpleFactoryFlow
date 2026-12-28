//! 記録のファイルへの保存。

use std::fs::{self, File, TryLockError};
use std::io::{self, ErrorKind, Write};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::thread;
use std::time::{Duration, Instant};

use factory_core::records::Records;
use factory_play::ledger::{Change, Ledger, StorageError, parse, to_json};

use crate::lock::lock;

const FILE_NAME: &str = "records.json";
/// 壊れていたファイルの控え。
const BACKUP_NAME: &str = "records.json.bak";
/// 書きかけのファイル。書き終えてから置き換える。
const DRAFT_NAME: &str = "records.json.tmp";
/// ほかに起動しているアプリが書き終わるのを、待つ長さの上限。
const LOCK_WAIT: Duration = Duration::from_secs(1);
/// 書き終わったかを確かめる間隔。
const LOCK_RETRY: Duration = Duration::from_millis(5);

/// 記録と、その保存先。
///
/// 開発版と配布版のように、同じ保存先を使うアプリが同時に動くことがある。
/// 互いの記録を消さないように、書くたびにファイルを読み直し、自分の変更だけを足す。
pub struct Storage {
    folder: PathBuf,
    ledger: Mutex<Ledger>,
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

impl Storage {
    /// `folder` に記録を残す。ファイルは、記録を使うたびに読む。
    pub fn open(folder: &Path) -> Self {
        Self {
            folder: folder.to_owned(),
            ledger: Mutex::default(),
        }
    }

    /// 保存してある記録。書けなかった変更が残っていれば、もう一度書いてみる。
    pub fn records(&self) -> Result<Records, StorageError> {
        let mut ledger = lock(&self.ledger);
        self.sync(&mut ledger)?;
        Ok(ledger.records())
    }

    /// 記録に変更を加える。
    pub fn add(&self, change: Change) -> Result<(), StorageError> {
        let mut ledger = lock(&self.ledger);
        ledger.pending.push(change);
        self.save(&mut ledger)
    }

    /// 初回案内を見たことを残す。
    pub fn mark_tutorial_seen(&self) -> Result<(), StorageError> {
        let mut ledger = lock(&self.ledger);
        if !ledger.records().tutorial_seen {
            ledger.pending.push(Change::TutorialSeen);
        }
        self.save(&mut ledger)
    }

    /// 加えた変更を書く。書けなくても覚えておき、次の機会に書く。
    fn save(&self, ledger: &mut Ledger) -> Result<(), StorageError> {
        self.sync(ledger).map_err(|_| StorageError::SaveFailed)
    }

    /// ファイルを読み、書いていない変更があれば足して書く。壊れていれば、控えに移して書き直す。
    fn sync(&self, ledger: &mut Ledger) -> Result<(), StorageError> {
        if ledger.pending.is_empty() {
            match find(&self.folder) {
                Found::Records(records) => {
                    ledger.known = records;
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
            Found::Records(records) => ledger.known = records,
            Found::Missing => {}
            Found::Unreadable => return Err(StorageError::ReadFailed),
            Found::Broken => {
                // ファイルは案内を閉じたときに初めてできる。あった以上、案内はもう見ている
                ledger.known.tutorial_seen = true;
                let backup = self.folder.join(BACKUP_NAME);
                if fs::rename(self.folder.join(FILE_NAME), backup).is_ok() {
                    // 次に起動したときも案内を出さないように、書いておく
                    ledger.pending.push(Change::TutorialSeen);
                } else if !ledger.pending.is_empty() {
                    // 控えを残せないまま、上書きしない
                    return Err(StorageError::SaveFailed);
                }
            }
        }
        if !ledger.pending.is_empty() {
            write(&self.folder, &ledger.records()).map_err(|_| StorageError::SaveFailed)?;
            ledger.written();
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
