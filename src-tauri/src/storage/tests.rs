use std::fs::{self, File, Permissions};
use std::io;
use std::os::unix::fs::{PermissionsExt, symlink};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicU32, Ordering};
use std::thread;

use factory_core::config::StageId;
use factory_core::records::Records;
use factory_core::step::TICK_SECONDS;
use serde_json::{Value, json};

use super::{LOCK_WAIT, Storage, StorageError, parse, to_json};

/// テストごとの一時フォルダ。使い終わったら消える。
pub struct TempFolder(PathBuf);

impl TempFolder {
    pub fn new() -> Self {
        static COUNT: AtomicU32 = AtomicU32::new(0);
        let number = COUNT.fetch_add(1, Ordering::Relaxed);
        let name = format!("simple-factory-flow-test-{}-{number}", std::process::id());
        let path = std::env::temp_dir().join(name);
        fs::create_dir(&path).unwrap();
        Self(path)
    }

    pub fn path(&self) -> &Path {
        &self.0
    }

    fn file(&self) -> PathBuf {
        self.0.join("records.json")
    }

    fn backup(&self) -> PathBuf {
        self.0.join("records.json.bak")
    }

    fn draft(&self) -> PathBuf {
        self.0.join("records.json.tmp")
    }

    fn open(&self) -> Storage {
        Storage::open(&self.0)
    }

    fn names(&self) -> Vec<String> {
        let entries = fs::read_dir(&self.0).unwrap();
        let names = entries.map(|entry| entry.unwrap().file_name().into_string().unwrap());
        let mut names: Vec<_> = names.collect();
        names.sort();
        names
    }
}

impl Drop for TempFolder {
    fn drop(&mut self) {
        let _ = fs::remove_dir_all(&self.0);
    }
}

fn stage(number: u32) -> StageId {
    StageId(format!("stage-{number}"))
}

/// 記録のファイルが壊れていたときの始め方。案内は、ファイルがあった以上もう見たとみなす。
fn after_loss() -> Records {
    Records {
        tutorial_seen: true,
        ..Records::default()
    }
}

/// ステージ1のクリア回数と最短時間。
fn first_stage(records: &Records) -> Option<(u32, f64)> {
    let record = records.stages.get(&stage(1))?;
    Some((record.clear_count, record.best_time_seconds))
}

#[test]
fn ファイルがなければ_初期値で始め_何も作らない() {
    let folder = TempFolder::new();
    assert_eq!(folder.open().records(), Ok(Records::default()));
    assert_eq!(folder.names(), Vec::<String>::new());
}

#[test]
fn 残した記録は_開き直しても読める() {
    let folder = TempFolder::new();
    let storage = folder.open();
    storage.add_clear(&stage(1), 176.4).unwrap();
    storage.add_clear(&stage(1), 180.0).unwrap();
    storage.mark_tutorial_seen().unwrap();
    let saved = storage.records().unwrap();
    assert_eq!(first_stage(&saved), Some((2, 176.4)));
    assert!(saved.tutorial_seen);

    assert_eq!(folder.open().records(), Ok(saved));
}

#[test]
fn 版の番号を持つ_決めた形で書く() {
    let folder = TempFolder::new();
    folder.open().add_clear(&stage(1), 176.4).unwrap();
    let written: Value = serde_json::from_slice(&fs::read(folder.file()).unwrap()).unwrap();
    assert_eq!(
        written,
        json!({
            "version": 1,
            "tutorialSeen": false,
            "stages": { "stage-1": { "clearCount": 1, "bestTimeSeconds": 176.4 } },
            "challenges": {},
        })
    );
    assert_eq!(folder.names(), ["records.json"], "書きかけを残さない");
}

#[test]
fn 限界に挑戦の記録も_開き直して読める() {
    let folder = TempFolder::new();
    let storage = folder.open();
    storage.add_challenge(&stage(1), 450).unwrap();
    storage.add_challenge(&stage(1), 312).unwrap();
    let saved = folder.open().records().unwrap();
    assert_eq!(saved.challenges.get(&stage(1)), Some(&450));
}

#[test]
fn 限界に挑戦の記録がない_前の形のファイルに_足して書ける() {
    let folder = TempFolder::new();
    let old = json!({
        "version": 1,
        "tutorialSeen": true,
        "stages": { "stage-1": { "clearCount": 3, "bestTimeSeconds": 163.0 } },
    });
    fs::write(folder.file(), old.to_string()).unwrap();
    folder.open().add_challenge(&stage(1), 312).unwrap();
    let saved = folder.open().records().unwrap();
    assert_eq!(first_stage(&saved), Some((3, 163.0)));
    assert_eq!(saved.challenges.get(&stage(1)), Some(&312));
    assert_eq!(folder.names(), ["records.json"], "壊れたとはみなさない");
}

#[test]
fn 保存先のフォルダがなければ_作って書く() {
    let folder = TempFolder::new();
    let missing = folder.path().join("a").join("b");
    Storage::open(&missing).add_clear(&stage(1), 100.0).unwrap();
    let records = Storage::open(&missing).records().unwrap();
    assert_eq!(first_stage(&records), Some((1, 100.0)));
}

#[test]
fn 壊れたファイルは控えに移し_案内は見たものとして_初期値で始める() {
    let entry = |count: Value, time: Value| {
        json!({
            "version": 1,
            "tutorialSeen": true,
            "stages": { "stage-1": { "clearCount": count, "bestTimeSeconds": time } },
        })
        .to_string()
        .into_bytes()
    };
    let broken: [(&str, Vec<u8>); 8] = [
        ("空", vec![]),
        ("途中まで", br#"{ "version": 1, "tutorial"#.to_vec()),
        ("JSON でない", vec![0xff, 0x00, 0xfe]),
        ("形が違う", b"[1, 2, 3]".to_vec()),
        (
            "版がない",
            br#"{ "tutorialSeen": true, "stages": {} }"#.to_vec(),
        ),
        (
            "新しい版",
            br#"{ "version": 2, "tutorialSeen": true, "stages": {} }"#.to_vec(),
        ),
        ("負の時間", entry(json!(1), json!(-3.0))),
        ("文字の回数", entry(json!("1"), json!(100.0))),
    ];
    for (name, content) in broken {
        let folder = TempFolder::new();
        fs::write(folder.file(), &content).unwrap();
        let storage = folder.open();
        assert_eq!(storage.records(), Ok(after_loss()), "{name}");
        assert_eq!(fs::read(folder.backup()).unwrap(), content, "{name}");
        // 次に起動したときも、案内を出さない
        assert_eq!(folder.open().records(), Ok(after_loss()), "{name}");

        // そのあとの記録は、また残せる
        storage.add_clear(&stage(1), 100.0).unwrap();
        let records = folder.open().records().unwrap();
        assert_eq!(first_stage(&records), Some((1, 100.0)), "{name}");
        assert_eq!(fs::read(folder.backup()).unwrap(), content, "{name}");
    }
}

#[test]
fn 控えを残せなければ_元のファイルを上書きしない() {
    let folder = TempFolder::new();
    fs::write(folder.file(), "壊れた記録").unwrap();
    // 控えと同じ名前のフォルダがあると、移せない
    fs::create_dir(folder.backup()).unwrap();
    let storage = folder.open();
    assert_eq!(storage.records(), Ok(after_loss()));
    assert_eq!(
        storage.add_clear(&stage(1), 100.0),
        Err(StorageError::SaveFailed)
    );
    assert_eq!(fs::read_to_string(folder.file()).unwrap(), "壊れた記録");
}

#[test]
fn 開けないファイルは_動かさず_上書きもせず_読めなかったと知らせる() {
    let folder = TempFolder::new();
    folder.open().add_clear(&stage(1), 176.4).unwrap();
    let content = fs::read(folder.file()).unwrap();
    fs::set_permissions(folder.file(), Permissions::from_mode(0o000)).unwrap();

    let storage = folder.open();
    assert_eq!(storage.records(), Err(StorageError::ReadFailed));
    assert_eq!(
        storage.add_clear(&stage(1), 100.0),
        Err(StorageError::SaveFailed)
    );
    assert_eq!(storage.mark_tutorial_seen(), Err(StorageError::SaveFailed));
    assert_eq!(storage.records(), Err(StorageError::ReadFailed));
    assert_eq!(folder.names(), ["records.json"], "控えに移さない");

    // 開けるようになれば、前の記録がそのまま残っている
    fs::set_permissions(folder.file(), Permissions::from_mode(0o600)).unwrap();
    assert_eq!(fs::read(folder.file()).unwrap(), content);
    let records = folder.open().records().unwrap();
    assert_eq!(first_stage(&records), Some((1, 176.4)));
}

#[test]
fn 書けなければ知らせ_前の記録を残し_書けるようになったらまとめて残す() {
    let folder = TempFolder::new();
    let storage = folder.open();
    storage.add_clear(&stage(1), 200.0).unwrap();
    // 書きかけと同じ名前のフォルダがあると、書けない
    let blocker = folder.draft();
    fs::create_dir(&blocker).unwrap();

    assert_eq!(
        storage.add_clear(&stage(1), 150.0),
        Err(StorageError::SaveFailed)
    );
    for _ in 0..2 {
        assert_eq!(storage.mark_tutorial_seen(), Err(StorageError::SaveFailed));
    }
    assert_eq!(storage.records(), Err(StorageError::SaveFailed));
    let before = folder.open().records().unwrap();
    assert_eq!(first_stage(&before), Some((1, 200.0)));

    fs::remove_dir(&blocker).unwrap();
    let after = storage.records().unwrap();
    assert_eq!(first_stage(&after), Some((2, 150.0)));
    assert!(after.tutorial_seen);
    assert_eq!(folder.open().records(), Ok(after));
}

#[test]
fn 書きかけの名前にリンクがあっても_リンク先を書き換えずに残す() {
    let links: [fn(&Path, &Path) -> io::Result<()>; 2] = [
        |target, link| symlink(target, link),
        |target, link| fs::hard_link(target, link),
    ];
    for link in links {
        let (folder, outside) = (TempFolder::new(), TempFolder::new());
        let target = outside.path().join("大事なファイル");
        fs::write(&target, "大事な中身").unwrap();
        link(&target, &folder.draft()).unwrap();

        folder.open().add_clear(&stage(1), 176.4).unwrap();
        assert_eq!(fs::read_to_string(&target).unwrap(), "大事な中身");
        assert_eq!(folder.names(), ["records.json"]);
        assert!(fs::symlink_metadata(folder.file()).unwrap().is_file());
        let records = folder.open().records().unwrap();
        assert_eq!(first_stage(&records), Some((1, 176.4)));
    }
}

#[test]
fn 書きかけの名前に_行き先のないリンクがあっても_行き先を作らない() {
    let (folder, outside) = (TempFolder::new(), TempFolder::new());
    symlink(outside.path().join("新しいファイル"), folder.draft()).unwrap();
    folder.open().add_clear(&stage(1), 176.4).unwrap();
    assert_eq!(outside.names(), Vec::<String>::new());
    assert_eq!(folder.names(), ["records.json"]);
}

#[test]
fn 記録と控えの名前にリンクがあっても_リンク先を書き換えない() {
    let (folder, outside) = (TempFolder::new(), TempFolder::new());
    let targets = ["a", "b"].map(|name| outside.path().join(name));
    for (target, link) in targets.iter().zip([folder.file(), folder.backup()]) {
        fs::write(target, "大事な中身").unwrap();
        symlink(target, link).unwrap();
    }
    folder.open().add_clear(&stage(1), 176.4).unwrap();
    for target in &targets {
        assert_eq!(fs::read_to_string(target).unwrap(), "大事な中身");
    }
    let records = folder.open().records().unwrap();
    assert_eq!(first_stage(&records), Some((1, 176.4)));
}

#[test]
fn 途中で終了したときの書きかけが残っていても_書ける() {
    let folder = TempFolder::new();
    fs::write(folder.draft(), r#"{ "version": 1, "tutorial"#).unwrap();
    folder.open().add_clear(&stage(1), 176.4).unwrap();
    assert_eq!(folder.names(), ["records.json"]);
    let records = folder.open().records().unwrap();
    assert_eq!(first_stage(&records), Some((1, 176.4)));
}

#[test]
fn 同時に開いたもう一つのアプリの記録を_消さない() {
    let folder = TempFolder::new();
    let (first, second) = (folder.open(), folder.open());
    for storage in [&first, &second] {
        assert_eq!(storage.records(), Ok(Records::default()));
    }
    first.add_clear(&stage(1), 200.0).unwrap();
    second.add_clear(&stage(2), 300.0).unwrap();
    second.mark_tutorial_seen().unwrap();
    first.add_clear(&stage(1), 150.0).unwrap();

    let records = folder.open().records().unwrap();
    assert_eq!(first_stage(&records), Some((2, 150.0)));
    assert_eq!(records.stages[&stage(2)].clear_count, 1);
    assert!(records.tutorial_seen);
    // 開いたままのアプリからも、相手の分が見える
    assert_eq!(second.records(), Ok(records));
}

#[test]
fn 同時に書いても_どの記録も失わない() {
    const APPS: u32 = 4;
    const CLEARS: u32 = 10;
    let folder = TempFolder::new();
    let storages: Vec<_> = (0..APPS).map(|_| folder.open()).collect();
    thread::scope(|scope| {
        for storage in &storages {
            scope.spawn(|| {
                for _ in 0..CLEARS {
                    // 混み合って書けなかった分は、あとで残せる
                    let _ = storage.add_clear(&stage(1), 100.0);
                }
            });
        }
    });
    for storage in &storages {
        storage.records().unwrap();
    }
    let records = folder.open().records().unwrap();
    assert_eq!(first_stage(&records), Some((APPS * CLEARS, 100.0)));
    assert_eq!(folder.names(), ["records.json"]);
}

#[test]
fn ほかのアプリが書き終わるのを待ち_終わらなければ知らせて_あとで残す() {
    let folder = TempFolder::new();
    let storage = folder.open();
    let writing = File::open(folder.path()).unwrap();

    writing.lock().unwrap();
    assert_eq!(
        storage.add_clear(&stage(1), 100.0),
        Err(StorageError::SaveFailed)
    );
    assert_eq!(folder.names(), Vec::<String>::new());

    thread::scope(|scope| {
        let waiting = scope.spawn(|| storage.add_clear(&stage(1), 90.0));
        thread::sleep(LOCK_WAIT / 5);
        writing.unlock().unwrap();
        assert_eq!(waiting.join().unwrap(), Ok(()));
    });
    let records = folder.open().records().unwrap();
    assert_eq!(first_stage(&records), Some((2, 90.0)));
}

#[test]
fn 壊れたファイルを同時に直しても_控えと記録を失わない() {
    for _ in 0..20 {
        let folder = TempFolder::new();
        fs::write(folder.file(), "壊れた記録").unwrap();
        thread::scope(|scope| {
            for _ in 0..4 {
                scope.spawn(|| folder.open().add_clear(&stage(1), 100.0).unwrap());
            }
        });
        assert_eq!(fs::read_to_string(folder.backup()).unwrap(), "壊れた記録");
        let records = folder.open().records().unwrap();
        assert_eq!(first_stage(&records), Some((4, 100.0)));
        assert!(records.tutorial_seen);
    }
}

#[test]
fn 開けるようになったら_書けなかった分も残す() {
    let folder = TempFolder::new();
    folder.open().add_clear(&stage(1), 176.4).unwrap();
    fs::set_permissions(folder.file(), Permissions::from_mode(0o000)).unwrap();
    let storage = folder.open();
    assert_eq!(
        storage.add_clear(&stage(1), 100.0),
        Err(StorageError::SaveFailed)
    );

    fs::set_permissions(folder.file(), Permissions::from_mode(0o600)).unwrap();
    let records = storage.records().unwrap();
    assert_eq!(first_stage(&records), Some((2, 100.0)));
    assert_eq!(folder.open().records(), Ok(records));
}

#[test]
fn 遊んでいる間に記録のファイルがなくなったら_覚えている分から書き直す() {
    let folder = TempFolder::new();
    let storage = folder.open();
    storage.add_clear(&stage(1), 200.0).unwrap();
    fs::remove_file(folder.file()).unwrap();
    storage.add_clear(&stage(1), 150.0).unwrap();
    let records = folder.open().records().unwrap();
    assert_eq!(first_stage(&records), Some((2, 150.0)));
}

#[test]
fn 書いたタイムは_読み直しても変わらない() {
    // 画面は、今回のタイムと読み直した最短が同じかを比べる
    let changed: Vec<_> = (1..=60_000)
        .map(|ticks| f64::from(ticks) * TICK_SECONDS)
        .filter(|&seconds| {
            let mut records = Records::default();
            records.add_clear(&stage(1), seconds);
            parse(&to_json(&records).unwrap()) != Some(records)
        })
        .collect();
    assert_eq!(changed, Vec::<f64>::new());
}

#[test]
fn 案内を見たことは_一度だけ書く() {
    let folder = TempFolder::new();
    let storage = folder.open();
    storage.mark_tutorial_seen().unwrap();
    assert!(folder.open().records().unwrap().tutorial_seen);
    fs::remove_file(folder.file()).unwrap();
    storage.mark_tutorial_seen().unwrap();
    assert_eq!(folder.names(), Vec::<String>::new());
}

#[test]
fn 失敗の種類を_決めた形で伝える() {
    for (error, kind) in [
        (StorageError::ReadFailed, "read_failed"),
        (StorageError::SaveFailed, "save_failed"),
    ] {
        assert_eq!(
            serde_json::to_value(error).unwrap(),
            json!({ "kind": kind })
        );
    }
}
