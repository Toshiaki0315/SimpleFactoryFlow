use serde_json::json;

use super::{Records, StageRecord};
use crate::config::StageId;

fn stage(number: u32) -> StageId {
    StageId(format!("stage-{number}"))
}

fn record(clear_count: u32, best_time_seconds: f64) -> StageRecord {
    StageRecord {
        clear_count,
        best_time_seconds,
    }
}

#[test]
fn 初めてのクリアで_回数と時間を残す() {
    let mut records = Records::default();
    assert_eq!(records.stages.get(&stage(1)), None);
    records.add_clear(&stage(1), 176.4);
    assert_eq!(records.stages.get(&stage(1)), Some(&record(1, 176.4)));
}

#[test]
fn 速ければ最短を更新し_遅ければ回数だけ増やす() {
    let mut records = Records::default();
    for seconds in [200.0, 180.5, 190.0] {
        records.add_clear(&stage(1), seconds);
    }
    assert_eq!(records.stages.get(&stage(1)), Some(&record(3, 180.5)));
}

#[test]
fn ステージごとに分けて残す() {
    let mut records = Records::default();
    records.add_clear(&stage(2), 300.0);
    records.add_clear(&stage(1), 170.0);
    records.add_clear(&stage(2), 290.0);
    assert_eq!(
        serde_json::to_value(records).unwrap(),
        json!({
            "tutorialSeen": false,
            "stages": {
                "stage-1": { "clearCount": 1, "bestTimeSeconds": 170.0 },
                "stage-2": { "clearCount": 2, "bestTimeSeconds": 290.0 },
            },
            "challenges": {},
        })
    );
}

#[test]
fn 回数が上限に達しても_止まらない() {
    let mut records = Records::default();
    records.stages.insert(stage(1), record(u32::MAX, 100.0));
    records.add_clear(&stage(1), 90.0);
    assert_eq!(records.stages.get(&stage(1)), Some(&record(u32::MAX, 90.0)));
}

#[test]
fn ありえない回数や時間を見分ける() {
    let valid = |entry| {
        let mut records = Records::default();
        records.stages.insert(stage(1), entry);
        records.is_valid()
    };
    assert!(Records::default().is_valid());
    assert!(valid(record(1, 0.1)));
    assert!(!valid(record(0, 100.0)));
    assert!(!valid(record(1, 0.0)));
    assert!(!valid(record(1, -5.0)));
    assert!(!valid(record(1, f64::INFINITY)));
}

#[test]
fn 限界に挑戦の最多出荷数を_ステージごとに残す() {
    let mut records = Records::default();
    for shipped in [312, 450, 401] {
        records.add_challenge(&stage(1), shipped);
    }
    records.add_challenge(&stage(2), 600);
    assert_eq!(
        serde_json::to_value(&records).unwrap()["challenges"],
        json!({ "stage-1": 450, "stage-2": 600 })
    );
    assert!(records.stages.is_empty(), "クリアの記録は変えない");
}

#[test]
fn 限界に挑戦の記録がない_前の形も読める() {
    let old = json!({
        "tutorialSeen": true,
        "stages": { "stage-1": { "clearCount": 1, "bestTimeSeconds": 170.0 } },
    });
    let records: Records = serde_json::from_value(old).unwrap();
    assert_eq!(records.stages.get(&stage(1)), Some(&record(1, 170.0)));
    assert!(records.challenges.is_empty());
}

#[test]
fn 出荷数が0の挑戦は_ありえない() {
    let valid = |shipped| {
        let mut records = Records::default();
        records.challenges.insert(stage(1), shipped);
        records.is_valid()
    };
    assert!(valid(1));
    assert!(!valid(0));
}
