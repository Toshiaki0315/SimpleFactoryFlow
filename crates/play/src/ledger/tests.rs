use factory_core::config::StageId;
use factory_core::records::Records;
use factory_core::step::TICK_SECONDS;
use serde_json::{Value, json};

use super::{Change, Ledger, StorageError, parse, to_json};

fn stage() -> StageId {
    StageId("stage-1".to_owned())
}

fn clear(seconds: f64) -> Change {
    let stage = stage();
    Change::Clear { stage, seconds }
}

#[test]
fn 書いていない変更も_記録に含める() {
    let mut ledger = Ledger::default();
    assert_eq!(ledger.records(), Records::default());
    ledger.known.add_clear(&stage(), 200.0);
    let (stage, shipped) = (stage(), 312);
    ledger.pending = vec![
        clear(180.0),
        Change::Challenge { stage, shipped },
        Change::TutorialSeen,
    ];
    let records = ledger.records();
    let record = records.stages.values().next().unwrap();
    assert_eq!((record.clear_count, record.best_time_seconds), (2, 180.0));
    assert_eq!(records.challenges.values().collect::<Vec<_>>(), [&312]);
    assert!(records.tutorial_seen);
}

#[test]
fn 書き終えたら_変更を分かった記録に移す() {
    let mut ledger = Ledger {
        pending: vec![clear(180.0)],
        ..Ledger::default()
    };
    let records = ledger.records();
    ledger.written();
    assert!(ledger.pending.is_empty());
    assert_eq!(ledger.known, records);
    assert_eq!(ledger.records(), records);
}

#[test]
fn 版の番号を持つ_決めた形にする() {
    let mut records = Records::default();
    records.add_clear(&stage(), 176.4);
    let written: Value = serde_json::from_slice(&to_json(&records).unwrap()).unwrap();
    assert_eq!(
        written,
        json!({
            "version": 1,
            "tutorialSeen": false,
            "stages": { "stage-1": { "clearCount": 1, "bestTimeSeconds": 176.4 } },
            "challenges": {},
        })
    );
}

#[test]
fn 壊れている_版が違う_ありえない値がある記録は_読まない() {
    let with = |version: u32, seconds: f64| {
        json!({
            "version": version,
            "tutorialSeen": true,
            "stages": { "stage-1": { "clearCount": 1, "bestTimeSeconds": seconds } },
        })
        .to_string()
    };
    assert!(parse(with(1, 100.0).as_bytes()).is_some());
    for broken in [with(2, 100.0), with(1, -1.0), "{".to_owned(), String::new()] {
        assert_eq!(parse(broken.as_bytes()), None, "{broken}");
    }
}

#[test]
fn 書いたタイムは_読み直しても変わらない() {
    // 画面は、今回のタイムと読み直した最短が同じかを比べる
    let changed: Vec<_> = (1..=60_000)
        .map(|ticks| f64::from(ticks) * TICK_SECONDS)
        .filter(|&seconds| {
            let mut records = Records::default();
            records.add_clear(&stage(), seconds);
            parse(&to_json(&records).unwrap()) != Some(records)
        })
        .collect();
    assert_eq!(changed, Vec::<f64>::new());
}

#[test]
fn 失敗の種類を_決めた形で伝える() {
    for (error, kind) in [
        (StorageError::ReadFailed, "read_failed"),
        (StorageError::SaveFailed, "save_failed"),
    ] {
        let value = serde_json::to_value(error).unwrap();
        assert_eq!(value, json!({ "kind": kind }));
    }
}
