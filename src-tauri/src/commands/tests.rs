use std::sync::Arc;
use std::sync::mpsc::{self, Receiver};
use std::time::Duration;

use factory_core::config::GameConfig;
use factory_core::difficulty::Difficulty;
use serde_json::{Value, json};
use tauri::ipc::{CallbackFn, InvokeBody, InvokeResponseBody};
use tauri::test::{
    INVOKE_KEY, MockRuntime, get_ipc_response, mock_builder, mock_context, noop_assets,
};
use tauri::webview::InvokeRequest;
use tauri::{App, WebviewWindow, WebviewWindowBuilder};

use super::{handler, seed_from_time};
use crate::session::Session;
use crate::storage::Storage;
use crate::storage::tests::TempFolder;

const PATIENCE: Duration = Duration::from_secs(10);

/// 模擬の画面と、画面に届いたスナップショット。
struct Screen {
    window: WebviewWindow<MockRuntime>,
    snapshots: Receiver<Value>,
    folder: TempFolder,
    _app: App<MockRuntime>,
}

impl Screen {
    fn open() -> Self {
        let (sender, snapshots) = mpsc::channel();
        let folder = TempFolder::new();
        let storage = Arc::new(Storage::open(folder.path()));
        let configs = Difficulty::ALL.map(|level| GameConfig::embedded(level).unwrap());
        let app = mock_builder()
            .manage(Arc::clone(&storage))
            .manage(Session::new(configs.into(), storage))
            .channel_interceptor(move |_, _, _, body| {
                if let InvokeResponseBody::Json(text) = body {
                    let _ = sender.send(serde_json::from_str(text).unwrap());
                }
                true
            })
            .invoke_handler(handler())
            .build(mock_context(noop_assets()))
            .unwrap();
        let window = WebviewWindowBuilder::new(&app, "main", Default::default())
            .build()
            .unwrap();
        Self {
            window,
            snapshots,
            folder,
            _app: app,
        }
    }

    /// コマンドを呼び、戻り値かエラーを返す。
    fn call(&self, command: &str, arguments: Value) -> Result<Value, Value> {
        let request = InvokeRequest {
            cmd: command.to_owned(),
            callback: CallbackFn(0),
            error: CallbackFn(1),
            url: "tauri://localhost".parse().unwrap(),
            body: InvokeBody::Json(arguments),
            headers: Default::default(),
            invoke_key: INVOKE_KEY.to_owned(),
        };
        get_ipc_response(&self.window, request).map(|body| body.deserialize().unwrap())
    }

    fn start(&self) {
        let arguments = json!({ "stageId": "stage-1", "seed": 1, "onSnapshot": "__CHANNEL__:7" });
        assert_eq!(self.call("start_game", arguments), Ok(Value::Null));
    }

    fn wait_for(&self, condition: impl Fn(&Value) -> bool) -> Value {
        loop {
            let snapshot = self.snapshots.recv_timeout(PATIENCE).unwrap();
            if condition(&snapshot) {
                return snapshot;
            }
        }
    }
}

#[test]
fn ステージの一覧を返す() {
    let stages = Screen::open().call("list_stages", json!({})).unwrap();
    assert_eq!(stages.as_array().map(Vec::len), Some(6));
    let keys: Vec<_> = stages[0].as_object().unwrap().keys().collect();
    assert_eq!(
        keys,
        [
            "difficulty",
            "feature",
            "flow",
            "id",
            "name",
            "targetShipped"
        ]
    );
}

#[test]
fn ゲームを始めると_スナップショットが届く() {
    let screen = Screen::open();
    screen.start();
    let snapshot = screen.wait_for(|s| s["elapsedSeconds"].as_f64() > Some(0.0));
    assert_eq!(snapshot["phase"], "PLAYING");

    // シードを省いても始められる
    let arguments = json!({ "stageId": "stage-2", "onSnapshot": "__CHANNEL__:8" });
    assert_eq!(screen.call("start_game", arguments), Ok(Value::Null));
    screen.wait_for(|s| s["stage"]["id"] == "stage-2");
}

#[test]
fn 時刻から作るシードは_毎回変わる() {
    let first = seed_from_time();
    std::thread::sleep(Duration::from_millis(1));
    assert_ne!(first, seed_from_time());
}

#[test]
fn 接続の候補を調べ_接続と撤去ができる() {
    let screen = Screen::open();
    screen.start();
    let candidates = screen.call("connection_candidates", json!({ "fromId": "n1" }));
    assert_eq!(candidates, Ok(json!([{ "to": "n4", "cost": 9 }])));

    let arguments = json!({ "fromId": "n1", "toId": "n4" });
    let line = screen.call("connect_nodes", arguments.clone()).unwrap();
    assert_eq!(line, 4);
    assert_eq!(
        screen.call("connect_nodes", arguments),
        Err(json!({ "kind": "already_connected" }))
    );
    screen.wait_for(|s| s["lines"].as_array().map(Vec::len) == Some(4));

    let arguments = json!({ "lineId": line });
    assert_eq!(
        screen.call("remove_line", arguments.clone()),
        Ok(json!("completed"))
    );
    assert_eq!(
        screen.call("remove_line", arguments),
        Err(json!({ "kind": "unknown_line" }))
    );
}

#[test]
fn 速度を変えられ_0と1と2以外は断る() {
    let screen = Screen::open();
    assert_eq!(
        screen.call("set_speed", json!({ "speed": 1 })),
        Err(json!({ "kind": "not_playing" }))
    );
    screen.start();
    for speed in [0, 1, 2] {
        assert_eq!(
            screen.call("set_speed", json!({ "speed": speed })),
            Ok(Value::Null)
        );
    }
    assert!(screen.call("set_speed", json!({ "speed": 3 })).is_err());
}

#[test]
fn 週末でなければ_カイゼンの選択を断る() {
    let screen = Screen::open();
    screen.start();
    assert_eq!(
        screen.call("choose_upgrade", json!({ "upgradeId": "express_belt" })),
        Err(json!({ "kind": "not_upgrading" }))
    );
    let unknown = screen.call("choose_upgrade", json!({ "upgradeId": "unknown" }));
    assert!(unknown.unwrap_err().is_string(), "種類の名前を確かめる");
}

#[test]
fn クリアしていなければ_限界に挑戦を断る() {
    let screen = Screen::open();
    assert_eq!(
        screen.call("start_challenge", json!({})),
        Err(json!({ "kind": "not_playing" }))
    );
    screen.start();
    assert_eq!(
        screen.call("start_challenge", json!({})),
        Err(json!({ "kind": "not_cleared" }))
    );
}

#[test]
fn 記録を読み_案内を見たことを残せる() {
    let screen = Screen::open();
    assert_eq!(
        screen.call("load_records", json!({})),
        Ok(json!({ "tutorialSeen": false, "stages": {}, "challenges": {} }))
    );
    assert_eq!(
        screen.call("mark_tutorial_seen", json!({})),
        Ok(Value::Null)
    );
    assert_eq!(
        screen.call("load_records", json!({})),
        Ok(json!({ "tutorialSeen": true, "stages": {}, "challenges": {} }))
    );
}

#[test]
fn 記録を残せなければ_理由を返す() {
    let screen = Screen::open();
    std::fs::create_dir(screen.folder.path().join("records.json.tmp")).unwrap();
    assert_eq!(
        screen.call("mark_tutorial_seen", json!({})),
        Err(json!({ "kind": "save_failed" }))
    );
}
