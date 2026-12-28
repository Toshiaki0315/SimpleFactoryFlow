use factory_core::config::GameConfig;
use factory_core::difficulty::Difficulty;
use factory_play::play::Catalog;
use serde_json::{Value, json};

use super::Host;

/// アプリの画面と同じ形でコマンドを呼ぶ。
fn call(host: &mut Host, command: &str, mut args: Value) -> Result<Value, Value> {
    args["command"] = json!(command);
    let parsed = |text: String| serde_json::from_str(&text).unwrap();
    host.call(&args.to_string()).map(parsed).map_err(parsed)
}

fn advance(host: &mut Host, milliseconds: f64) -> Value {
    serde_json::from_str(&host.advance(milliseconds).unwrap()).unwrap()
}

/// 保存先の中身が `stored` のときに、すること。
fn merge(host: &mut Host, stored: Option<&str>) -> Value {
    serde_json::from_str(&host.merge_records(stored.map(str::to_owned)).unwrap()).unwrap()
}

fn started(stage: &str) -> Host {
    let mut host = Host::new().unwrap();
    let args = json!({ "stageId": stage, "seed": 1 });
    assert_eq!(call(&mut host, "start_game", args), Ok(Value::Null));
    host
}

/// 1秒もかからずにクリアするゲームを、クリアまで進める。
fn cleared() -> Host {
    let mut config = GameConfig::embedded(Difficulty::Easy).unwrap();
    config.balance.base_belt_speed = 1e5;
    config.balance.dispatch_interval = 0.05;
    for node in &mut config.initial_nodes {
        node.interval = 0.05;
    }
    config.stages[0].target_shipped = 1;
    let mut host = Host::with(Catalog::new(vec![config]));
    let args = json!({ "stageId": "stage-1", "seed": 1 });
    call(&mut host, "start_game", args).unwrap();
    let recorded = (0..100)
        .filter(|_| advance(&mut host, 100.0)["recorded"] == true)
        .count();
    assert_eq!(recorded, 1, "記録に残す出来事は、1回だけ知らせる");
    host
}

#[test]
fn ステージの一覧を返す() {
    let stages = call(&mut Host::new().unwrap(), "list_stages", json!({})).unwrap();
    assert_eq!(stages.as_array().unwrap().len(), 6);
    assert_eq!(stages[0]["id"], "stage-1");
    assert_eq!(stages[3]["id"], "stage-1-hard");
}

#[test]
fn 始めたゲームを_過ぎた時間だけ進め_変わったときだけ状態を返す() {
    let mut host = started("stage-2-hard");
    let first = advance(&mut host, 0.0);
    assert_eq!(first["snapshot"]["stage"]["id"], "stage-2-hard");
    assert_eq!(first["snapshot"]["elapsedSeconds"], 0.0);
    assert_eq!(first["recorded"], false);
    let unchanged = json!({ "snapshot": null, "recorded": false });
    assert_eq!(advance(&mut host, 0.0), unchanged);
    let later = advance(&mut host, 100.0);
    assert!(later["snapshot"]["elapsedSeconds"].as_f64().unwrap() > 0.1);

    // 停止中は時間が進まず、配線の変更だけが届く
    call(&mut host, "set_speed", json!({ "speed": 0 })).unwrap();
    assert_eq!(advance(&mut host, 100.0), unchanged);
    let line = later["snapshot"]["lines"][0]["id"].clone();
    call(&mut host, "remove_line", json!({ "lineId": line })).unwrap();
    assert!(advance(&mut host, 100.0)["snapshot"].is_object());
}

#[test]
fn 同じシードなら同じ展開になり_やり直すと最初から始まる() {
    let play = |host: &mut Host| {
        (0..200)
            .map(|_| advance(host, 200.0))
            .collect::<Vec<Value>>()
    };
    let mut host = started("stage-1");
    let first = play(&mut host);
    let args = json!({ "stageId": "stage-1", "seed": 1 });
    call(&mut host, "start_game", args).unwrap();
    assert!(play(&mut host) == first);
    let args = json!({ "stageId": "stage-1", "seed": 2 });
    call(&mut host, "start_game", args).unwrap();
    assert!(play(&mut host) != first);
}

#[test]
fn 進む時間として_ありえない値を渡しても_止まらない() {
    let mut host = started("stage-1");
    advance(&mut host, 0.0);
    for strange in [-1.0, f64::NAN, f64::NEG_INFINITY] {
        assert_eq!(advance(&mut host, strange)["snapshot"], Value::Null);
    }
}

#[test]
fn 接続の候補を調べ_接続と撤去ができる() {
    let mut host = started("stage-1");
    let snapshot = advance(&mut host, 0.0)["snapshot"].clone();
    let line = &snapshot["lines"][0];
    let removed = call(&mut host, "remove_line", json!({ "lineId": line["id"] }));
    assert_eq!(removed, Ok(json!("completed")));
    let (from, to) = (&line["from"], &line["to"]);
    let candidates = call(
        &mut host,
        "connection_candidates",
        json!({ "fromId": from }),
    )
    .unwrap();
    let ids: Vec<_> = candidates.as_array().unwrap().iter().collect();
    assert!(
        ids.iter().any(|candidate| candidate["to"] == *to),
        "{ids:?}"
    );
    let args = json!({ "fromId": from, "toId": to });
    assert!(
        call(&mut host, "connect_nodes", args.clone())
            .unwrap()
            .is_number()
    );
    let refused = call(&mut host, "connect_nodes", args);
    assert_eq!(refused, Err(json!({ "kind": "already_connected" })));
}

#[test]
fn できない操作は_アプリと同じ理由で断る() {
    let mut host = Host::new().unwrap();
    let speed = json!({ "speed": 1 });
    let refused = call(&mut host, "set_speed", speed);
    assert_eq!(refused, Err(json!({ "kind": "not_playing" })));
    let unknown = json!({ "stageId": "stage-9", "seed": 1 });
    let refused = call(&mut host, "start_game", unknown.clone());
    assert_eq!(refused, Err(json!({ "kind": "unknown_stage" })));

    let mut host = started("stage-1");
    call(&mut host, "start_game", unknown).unwrap_err();
    assert!(
        advance(&mut host, 0.0)["snapshot"].is_object(),
        "前のゲームが続く"
    );
    let upgrade = json!({ "upgradeId": "express_belt" });
    let refused = call(&mut host, "choose_upgrade", upgrade);
    assert_eq!(refused, Err(json!({ "kind": "not_upgrading" })));
    let refused = call(&mut host, "start_challenge", json!({}));
    assert_eq!(refused, Err(json!({ "kind": "not_cleared" })));
    for (command, args) in [("set_speed", json!({ "speed": 3 })), ("erase", json!({}))] {
        assert!(call(&mut host, command, args).unwrap_err().is_string());
    }
}

#[test]
fn ゲームを始めるまでは_進めても何も起きない() {
    let mut host = Host::new().unwrap();
    let nothing = json!({ "snapshot": null, "recorded": false });
    assert_eq!(advance(&mut host, 100.0), nothing);
}

#[test]
fn クリアした記録を_保存先の記録に足して書く() {
    let mut host = cleared();
    let stored = json!({
        "version": 1,
        "tutorialSeen": true,
        "stages": { "stage-1": { "clearCount": 3, "bestTimeSeconds": 0.01 } },
        "challenges": { "stage-2": 312 },
    });
    let merged = merge(&mut host, Some(&stored.to_string()));
    assert_eq!(merged["backup"], false);
    let text = merged["write"].as_str().unwrap();
    let mut expected = stored;
    expected["stages"]["stage-1"]["clearCount"] = json!(4);
    assert_eq!(serde_json::from_str::<Value>(text).unwrap(), expected);

    // 書けるまでは、変更を覚えておく
    assert!(merge(&mut host, None)["write"].is_string());
    host.records_written();
    let done = json!({ "backup": false, "write": null });
    assert_eq!(merge(&mut host, Some(text)), done);
    let records = call(&mut host, "load_records", json!({})).unwrap();
    assert_eq!(records["stages"]["stage-1"]["clearCount"], 4);
    assert_eq!(records["challenges"]["stage-2"], 312);
}

#[test]
fn 記録がなければ_初期値で始め_何も書かない() {
    let mut host = Host::new().unwrap();
    let nothing = json!({ "backup": false, "write": null });
    assert_eq!(merge(&mut host, None), nothing);
    let records = call(&mut host, "load_records", json!({})).unwrap();
    let empty = json!({ "tutorialSeen": false, "stages": {}, "challenges": {} });
    assert_eq!(records, empty);
}

#[test]
fn 壊れた記録は控えに移し_案内は見たものとして_書き直す() {
    let mut host = Host::new().unwrap();
    for _ in 0..2 {
        // 書けなければ、次も同じことをする
        let merged = merge(&mut host, Some("{"));
        assert_eq!(merged["backup"], true);
        let text = merged["write"].as_str().unwrap();
        let expected =
            json!({ "version": 1, "tutorialSeen": true, "stages": {}, "challenges": {} });
        assert_eq!(serde_json::from_str::<Value>(text).unwrap(), expected);
    }
    host.records_written();
    let records = call(&mut host, "load_records", json!({})).unwrap();
    assert_eq!(records["tutorialSeen"], true);
}

#[test]
fn 遊んでいる間に記録が壊れたら_覚えている分から書き直す() {
    let mut host = cleared();
    call(&mut host, "mark_tutorial_seen", json!({})).unwrap();
    merge(&mut host, None);
    host.records_written();
    let merged = merge(&mut host, Some("{"));
    assert_eq!(merged["backup"], true);
    let text: Value = serde_json::from_str(merged["write"].as_str().unwrap()).unwrap();
    assert_eq!(text["stages"]["stage-1"]["clearCount"], 1);
    assert_eq!(text["tutorialSeen"], true);
}

#[test]
fn 案内を見たことは_一度だけ書く() {
    let mut host = Host::new().unwrap();
    call(&mut host, "mark_tutorial_seen", json!({})).unwrap();
    let merged = merge(&mut host, None);
    let text = merged["write"].as_str().unwrap();
    host.records_written();
    call(&mut host, "mark_tutorial_seen", json!({})).unwrap();
    assert_eq!(merge(&mut host, Some(text))["write"], Value::Null);
}
