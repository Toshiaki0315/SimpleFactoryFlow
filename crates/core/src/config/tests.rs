use serde_json::{Value, json};

use super::{
    BALANCE_JSON, ConfigError, GameConfig, HARD_BALANCE_JSON, HARD_STAGE_LAYOUTS_JSON,
    HARD_STAGES_JSON, STAGE_LAYOUTS_JSON, STAGES_JSON, overlay,
};
use crate::difficulty::Difficulty;
use crate::node::{NodeId, NodeKind};
use crate::state::Game;

fn parsed(text: &str) -> Value {
    serde_json::from_str(text).unwrap()
}

#[test]
fn 埋め込んだ数値を読み込める() {
    let balance = GameConfig::embedded(Difficulty::Easy).unwrap().balance;
    let expected = parsed(BALANCE_JSON);

    assert_eq!(balance.world_width, expected["worldWidth"]);
    assert_eq!(balance.days_per_week, expected["daysPerWeek"]);
    assert_eq!(
        balance.upgrade_belt_speed_multiplier,
        expected["upgradeBeltSpeedMultiplier"]
    );
    assert_eq!(
        balance.spawn_weights[&NodeKind::Packing],
        expected["spawnWeights"]["PACKING"]
    );
    assert_eq!(
        balance.spawn_areas[&NodeKind::Shipping].max_x,
        expected["spawnAreas"]["SHIPPING"]["maxX"]
    );
}

#[test]
fn 埋め込んだステージと初期配置を読み込める() {
    let config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let expected = parsed(STAGES_JSON);

    assert_eq!(
        config.stages.len(),
        expected["stages"].as_array().unwrap().len()
    );
    assert_eq!(config.stages[0].id.0, expected["stages"][0]["id"]);
    assert_eq!(
        config.stages[0].target_shipped,
        expected["stages"][0]["targetShipped"]
    );

    let supply = &config.initial_nodes[0];
    assert_eq!(supply.kind, NodeKind::Supply);
    assert_eq!(
        supply.interval,
        expected["initialNodes"][0]["spawnInterval"]
    );
    let process = &config.initial_nodes[1];
    assert_eq!(process.kind, NodeKind::Process);
    assert_eq!(
        process.interval,
        expected["initialNodes"][1]["processInterval"]
    );

    assert_eq!(config.initial_connections[0].from, supply.id);
    assert_eq!(config.initial_connections[0].to, process.id);
}

/// `pointer` の値だけを差し替えた `balance.json` を読み込む。
fn load_with_balance(pointer: &str, value: Value) -> Result<GameConfig, ConfigError> {
    GameConfig::from_json(
        Difficulty::Easy,
        &replaced(BALANCE_JSON, pointer, value),
        STAGES_JSON,
    )
}

/// `pointer` の値だけを差し替えた `stages.json` を読み込む。
fn load_with_stages(pointer: &str, value: Value) -> Result<GameConfig, ConfigError> {
    GameConfig::from_json(
        Difficulty::Easy,
        BALANCE_JSON,
        &replaced(STAGES_JSON, pointer, value),
    )
}

fn replaced(text: &str, pointer: &str, value: Value) -> String {
    let mut root = parsed(text);
    *root.pointer_mut(pointer).unwrap() = value;
    root.to_string()
}

/// 数値が入っている場所をすべて集める。項目が増えても自動で対象になる。
fn number_pointers(value: &Value, path: &str) -> Vec<String> {
    match value {
        Value::Number(_) => vec![path.to_owned()],
        Value::Array(items) => items
            .iter()
            .enumerate()
            .flat_map(|(i, item)| number_pointers(item, &format!("{path}/{i}")))
            .collect(),
        Value::Object(fields) => fields
            .iter()
            .flat_map(|(key, item)| number_pointers(item, &format!("{path}/{key}")))
            .collect(),
        _ => Vec::new(),
    }
}

/// 拒否されずに読み込めてしまった場所を返す。
fn accepted(
    pointers: impl IntoIterator<Item = String>,
    load: impl Fn(&str) -> Result<GameConfig, ConfigError>,
) -> Vec<String> {
    pointers.into_iter().filter(|p| load(p).is_ok()).collect()
}

const NONE: Vec<String> = Vec::new();

/// 値の検証で拒否された項目の名前を返す。
fn invalid_field(result: Result<GameConfig, ConfigError>) -> String {
    match result {
        Err(ConfigError::Invalid { field, .. }) => field,
        other => panic!("値の検証で拒否されるはず: {other:?}"),
    }
}

#[test]
fn balanceのどの数値も負なら拒否する() {
    // ノードの見た目の範囲は、中心から見た位置なので負にもなる
    let pointers: Vec<_> = number_pointers(&parsed(BALANCE_JSON), "")
        .into_iter()
        .filter(|pointer| !pointer.starts_with("/nodeFootprint/"))
        .collect();
    assert!(!pointers.is_empty());
    assert_eq!(
        accepted(pointers, |p| load_with_balance(p, json!(-1))),
        NONE
    );
}

#[test]
fn stagesのどの数値も負なら拒否する() {
    let pointers = number_pointers(&parsed(STAGES_JSON), "");
    assert!(!pointers.is_empty());
    assert_eq!(accepted(pointers, |p| load_with_stages(p, json!(-1))), NONE);
}

#[test]
fn balanceの0では困る値が0なら拒否する() {
    let pointers = [
        "worldWidth",
        "worldHeight",
        "daySeconds",
        "daysPerWeek",
        "overflowDuration",
        "dispatchInterval",
        "baseBeltSpeed",
        "stockUnitPixels",
        "upgradeBeltSpeedMultiplier",
        "upgradeLineCostMultiplier",
        "upgradeProcessSpeedMultiplier",
        "defaultMaxCap",
        "shippingMaxCap",
        "nodeSpawnIntervalSeconds",
        "nodeSpawnIntervalMin",
        "spawnMaxAttempts",
        "spawnSupplyInterval",
        "spawnProcessInterval",
        "spawnPackingInterval",
        "supplyTruckLoad",
        "truckCapacity",
        "truckLoadRatio",
        "truckInterval",
        "initialTrucks",
        "supplyIntervalMin",
        "challengeSupplyIntervalMin",
    ]
    .map(|key| format!("/{key}"));
    assert_eq!(accepted(pointers, |p| load_with_balance(p, json!(0))), NONE);
}

#[test]
fn stagesの0では困る値が0なら拒否する() {
    let pointers = [
        "/stages/0/targetShipped",
        "/stages/0/maxNodes",
        "/stages/0/supplyWeeklyFactor",
        "/initialNodes/0/maxCap",
        "/initialNodes/0/spawnInterval",
        "/initialNodes/1/processInterval",
    ]
    .map(str::to_owned);
    assert_eq!(accepted(pointers, |p| load_with_stages(p, json!(0))), NONE);
}

#[test]
fn 初期接続が存在しないノードを指していたら拒否する() {
    for end in ["from", "to"] {
        assert_eq!(
            load_with_stages(&format!("/initialConnections/0/{end}"), json!("n99")),
            Err(ConfigError::UnknownNode(NodeId("n99".to_owned())))
        );
    }
}

#[test]
fn ノードとステージのidの重複を拒否する() {
    assert_eq!(
        invalid_field(load_with_stages("/initialNodes/1/id", json!("n1"))),
        "initialNodes"
    );
    assert_eq!(
        invalid_field(load_with_stages("/stages/1/id", json!("stage-1"))),
        "stages[1].id"
    );
}

#[test]
fn 出荷のノードの間隔は_トラックの間隔にし_個別には決めさせない() {
    let config = GameConfig::embedded(Difficulty::Easy).unwrap();
    let shipping = config
        .initial_nodes
        .iter()
        .position(|n| n.kind == NodeKind::Shipping);
    let index = shipping.unwrap();
    assert_eq!(
        config.initial_nodes[index].interval,
        config.balance.truck_interval
    );

    let node = format!("/initialNodes/{index}");
    let mut timed = parsed(STAGES_JSON).pointer(&node).unwrap().clone();
    timed["processInterval"] = json!(1.0);
    assert_eq!(
        invalid_field(load_with_stages(&node, timed)),
        format!("initialNodes[{index}]")
    );
}

#[test]
fn 存在しない種類を拒否する() {
    assert!(load_with_stages("/initialNodes/0/type", json!("SORTER")).is_err());
}

#[test]
fn 種類に合わない間隔の指定を拒否する() {
    // 仕入れに加工の間隔だけ、生産に作成の間隔だけがある状態
    assert_eq!(
        invalid_field(load_with_stages("/initialNodes/0/type", json!("PROCESS"))),
        "initialNodes[0]"
    );
    assert_eq!(
        invalid_field(load_with_stages("/initialNodes/1/type", json!("SUPPLY"))),
        "initialNodes[1]"
    );
    // 両方ある状態
    let mut both = parsed(STAGES_JSON)["initialNodes"][0].clone();
    both["processInterval"] = json!(1.0);
    assert_eq!(
        invalid_field(load_with_stages("/initialNodes/0", both)),
        "initialNodes[0]"
    );
}

#[test]
fn 壊れたjsonはファイル名を添えて拒否する() {
    let file = |result: Result<GameConfig, ConfigError>| match result {
        Err(ConfigError::Parse { file, .. }) => file,
        other => panic!("読み取りエラーになるはず: {other:?}"),
    };
    assert_eq!(
        file(GameConfig::from_json(Difficulty::Easy, "{", STAGES_JSON)),
        "balance.json"
    );
    assert_eq!(
        file(GameConfig::from_json(Difficulty::Easy, BALANCE_JSON, "{")),
        "stages.json"
    );
}

#[test]
fn 項目の不足を拒否する() {
    let mut balance = parsed(BALANCE_JSON);
    balance.as_object_mut().unwrap().remove("daySeconds");
    assert!(GameConfig::from_json(Difficulty::Easy, &balance.to_string(), STAGES_JSON).is_err());
}

#[test]
fn 知らない項目を拒否する() {
    for pointer in [
        "",
        "/spawnWeights",
        "/spawnAreas/SUPPLY",
        "/nodeFootprint/0",
    ] {
        let mut balance = parsed(BALANCE_JSON);
        balance.pointer_mut(pointer).unwrap()["typo"] = json!(1);
        assert!(
            GameConfig::from_json(Difficulty::Easy, &balance.to_string(), STAGES_JSON).is_err(),
            "balance.json の {pointer}"
        );
    }
    for pointer in ["", "/stages/0", "/initialNodes/0", "/initialConnections/0"] {
        let mut stages = parsed(STAGES_JSON);
        stages.pointer_mut(pointer).unwrap()["typo"] = json!(1);
        assert!(
            GameConfig::from_json(Difficulty::Easy, BALANCE_JSON, &stages.to_string()).is_err(),
            "stages.json の {pointer}"
        );
    }
}

#[test]
fn 出現範囲の逆転と盤面からのはみ出しを拒否する() {
    assert_eq!(
        invalid_field(load_with_balance("/spawnAreas/SUPPLY/minX", json!(251))),
        "spawnAreas.SUPPLY"
    );
    assert_eq!(
        invalid_field(load_with_balance("/spawnAreas/SUPPLY/minY", json!(561))),
        "spawnAreas.SUPPLY"
    );
    assert_eq!(
        invalid_field(load_with_balance("/spawnAreas/SHIPPING/maxX", json!(1201))),
        "spawnAreas.SHIPPING"
    );
    assert_eq!(
        invalid_field(load_with_balance("/spawnAreas/SHIPPING/maxY", json!(681))),
        "spawnAreas.SHIPPING"
    );
}

#[test]
fn ノードの見た目の範囲の逆転を拒否する() {
    for pointer in ["/nodeFootprint/0/minX", "/nodeFootprint/2/minY"] {
        assert_eq!(
            invalid_field(load_with_balance(pointer, json!(1000))),
            "nodeFootprint",
            "{pointer}"
        );
    }
}

#[test]
fn 強化のはずが遅くなる倍率を拒否する() {
    for field in [
        "upgradeBeltSpeedMultiplier",
        "upgradeProcessSpeedMultiplier",
    ] {
        let load = |value| load_with_balance(&format!("/{field}"), json!(value));
        assert_eq!(invalid_field(load(0.99)), field);
        assert!(load(1.0).is_ok());
    }
}

#[test]
fn 割引のはずが高くなる倍率を拒否する() {
    let field = "upgradeLineCostMultiplier";
    let load = |value| load_with_balance(&format!("/{field}"), json!(value));
    assert_eq!(invalid_field(load(1.01)), field);
    assert!(load(1.0).is_ok());
}

#[test]
fn 積める数より多く積む見積もりを拒否する() {
    let load = |value| load_with_balance("/truckLoadRatio", json!(value));
    assert_eq!(invalid_field(load(1.01)), "truckLoadRatio");
    assert!(load(1.0).is_ok());
}

#[test]
fn 通常より長い_間隔の下限を拒否する() {
    for (min, normal) in [
        ("nodeSpawnIntervalMin", "nodeSpawnIntervalSeconds"),
        ("supplyIntervalMin", "spawnSupplyInterval"),
    ] {
        let normal = parsed(BALANCE_JSON)[normal].as_f64().unwrap();
        let load = |value| load_with_balance(&format!("/{min}"), json!(value));
        assert_eq!(invalid_field(load(normal + 0.1)), min);
        assert!(load(normal).is_ok());
    }
}

#[test]
fn 前のノードが出る前に始まる予告を拒否する() {
    let field = "spawnPreviewSeconds";
    let shortest = parsed(BALANCE_JSON)["nodeSpawnIntervalMin"]
        .as_f64()
        .unwrap();
    let load = |value| load_with_balance(&format!("/{field}"), json!(value));
    assert_eq!(invalid_field(load(shortest + 0.1)), field);
    assert!(load(shortest).is_ok());
    assert!(load(0.0).is_ok(), "予告しない");
}

#[test]
fn 時間が進まない1倍速を拒否する() {
    let load = |value| load_with_balance("/normalSpeed", json!(value));
    assert_eq!(invalid_field(load(0.0)), "normalSpeed");
    assert!(load(0.5).is_ok());
}

#[test]
fn 警告を出す割合が1以上なら拒否する() {
    let load = |value| load_with_balance("/overflowWarningRatio", json!(value));
    assert_eq!(invalid_field(load(1.0)), "overflowWarningRatio");
    assert!(load(0.99).is_ok());
    assert!(load(0.0).is_ok(), "0 なら、すぐに警告する");
}

#[test]
fn ラインの効果を見分けられない数値を拒否する() {
    for (field, bad, good) in [
        ("reliefMinStored", json!(0), json!(1)),
        ("reliefRatio", json!(1.0), json!(0.99)),
        ("reliefRatio", json!(-0.1), json!(0.0)),
        ("reliefSeconds", json!(0), json!(0.1)),
    ] {
        let load = |value| load_with_balance(&format!("/{field}"), value);
        assert_eq!(invalid_field(load(bad)), field);
        assert!(load(good).is_ok(), "{field}");
    }
}

#[test]
fn 後工程の重みがすべて0なら拒否する() {
    let weights = json!({ "SUPPLY": 45, "PROCESS": 0, "PACKING": 0, "SHIPPING": 0 });
    assert_eq!(
        invalid_field(load_with_balance("/spawnWeights", weights)),
        "spawnWeights"
    );
}

#[test]
fn 盤面の外にある初期ノードを拒否する() {
    assert_eq!(
        invalid_field(load_with_stages("/initialNodes/0/x", json!(1201))),
        "initialNodes[0]"
    );
    assert_eq!(
        invalid_field(load_with_stages("/initialNodes/0/y", json!(681))),
        "initialNodes[0]"
    );
}

#[test]
fn 初期配置より小さいノード上限を拒否する() {
    let count = parsed(STAGES_JSON)["initialNodes"]
        .as_array()
        .unwrap()
        .len();
    assert!(load_with_stages("/stages/0/maxNodes", json!(count)).is_ok());
    assert_eq!(
        invalid_field(load_with_stages("/stages/0/maxNodes", json!(count - 1))),
        "stages[0].maxNodes"
    );
}

#[test]
fn ステージが1つもなければ拒否する() {
    assert_eq!(
        invalid_field(load_with_stages("/stages", json!([]))),
        "stages"
    );
}

#[test]
fn エラーの文から直す場所が分かる() {
    let message = |result: Result<GameConfig, ConfigError>| result.unwrap_err().to_string();
    assert_eq!(
        message(load_with_balance("/daySeconds", json!(0))),
        "daySeconds が不正です: 0 より大きい値が必要です"
    );
    assert_eq!(
        message(load_with_stages("/initialConnections/0/to", json!("n99"))),
        "初期接続が、存在しないノード n99 を指しています"
    );
    assert!(
        message(GameConfig::from_json(Difficulty::Easy, "{", STAGES_JSON))
            .starts_with("balance.json を")
    );
}

/// `pointer` の値だけを差し替えた、難の数値を読み込む。
fn load_hard(pointer: &str, value: Value) -> Result<GameConfig, ConfigError> {
    let balance = overlay(BALANCE_JSON, HARD_BALANCE_JSON).unwrap();
    GameConfig::from_json(
        Difficulty::Hard,
        &replaced(&balance, pointer, value),
        HARD_STAGES_JSON,
    )
}

#[test]
fn 難は_違うところだけを_易の数値に重ねる() {
    let easy = GameConfig::embedded(Difficulty::Easy).unwrap().balance;
    let hard = GameConfig::embedded(Difficulty::Hard).unwrap().balance;
    let changes = parsed(HARD_BALANCE_JSON);
    assert_eq!(hard.day_seconds, easy.day_seconds);
    assert_eq!(
        hard.initial_max_connections,
        changes["initialMaxConnections"]
    );
    assert_eq!(
        hard.spawn_weights[&NodeKind::Assembly],
        changes["spawnWeights"]["ASSEMBLY"]
    );
    assert_eq!(
        hard.spawn_assembly_interval,
        changes["spawnAssemblyInterval"].as_f64()
    );
    assert_eq!(easy.spawn_assembly_interval, None);
}

#[test]
fn 難のどの数値も負なら拒否する() {
    let pointers = number_pointers(&parsed(HARD_BALANCE_JSON), "");
    assert!(!pointers.is_empty());
    assert_eq!(accepted(pointers, |p| load_hard(p, json!(-1))), NONE);
    assert_eq!(
        invalid_field(load_hard("/spawnAssemblyInterval", json!(0))),
        "spawnAssemblyInterval"
    );
}

#[test]
fn 通る工程と_数値のある工程が食い違えば拒否する() {
    let area = json!({ "minX": 1, "maxX": 2, "minY": 1, "maxY": 2 });
    for (field, value) in [("spawnWeights", json!(1)), ("spawnAreas", area)] {
        // 易に、通らない組立がある
        let mut table = parsed(BALANCE_JSON)[field].clone();
        table["ASSEMBLY"] = value;
        let result = load_with_balance(&format!("/{field}"), table);
        assert_eq!(invalid_field(result), field);
        // 難に、通る組立がない
        let table = parsed(BALANCE_JSON)[field].clone();
        assert_eq!(invalid_field(load_hard(&format!("/{field}"), table)), field);
    }
    let mut balance = parsed(BALANCE_JSON);
    balance["spawnAssemblyInterval"] = json!(1.0);
    let result = GameConfig::from_json(Difficulty::Easy, &balance.to_string(), STAGES_JSON);
    assert_eq!(invalid_field(result), "spawnAssemblyInterval");
    assert_eq!(
        invalid_field(load_hard("/spawnAssemblyInterval", Value::Null)),
        "spawnAssemblyInterval"
    );
}

#[test]
fn 通らない工程の初期ノードを拒否する() {
    assert_eq!(
        invalid_field(load_with_stages("/initialNodes/1/type", json!("ASSEMBLY"))),
        "initialNodes[1]"
    );
}

#[test]
fn 重ねる数値が壊れていたら_ファイル名を添えて拒否する() {
    for broken in ["{", "[]"] {
        let error = overlay(BALANCE_JSON, broken).unwrap_err();
        assert!(
            error.to_string().starts_with("hard-balance.json を"),
            "{error}"
        );
    }
    let balance = overlay(BALANCE_JSON, HARD_BALANCE_JSON).unwrap();
    let error = GameConfig::from_json(Difficulty::Hard, &balance, "{").unwrap_err();
    assert!(
        error.to_string().starts_with("hard-stages.json を"),
        "{error}"
    );
}

/// 易のステージに、`layouts` の個性を加える。
fn with_layouts(layouts: &Value) -> Result<GameConfig, ConfigError> {
    GameConfig::from_json(Difficulty::Easy, BALANCE_JSON, STAGES_JSON)
        .unwrap()
        .with_layouts("stage-layouts.json", &layouts.to_string())
}

/// `pointer` の値だけを差し替えた、易のステージの個性を読み込む。
fn load_layouts(pointer: &str, value: Value) -> Result<GameConfig, ConfigError> {
    with_layouts(&parsed(&replaced(STAGE_LAYOUTS_JSON, pointer, value)))
}

#[test]
fn どのステージにも_ほかと違う個性がある() {
    for difficulty in Difficulty::ALL {
        let config = GameConfig::embedded(difficulty).unwrap();
        let mut features = Vec::new();
        let mut places = Vec::new();
        for stage in &config.stages {
            features.push(stage.feature().unwrap().to_owned());
            let game = Game::new(&config, &stage.id, 1).unwrap();
            let nodes = game.nodes().iter().map(|node| (node.x, node.y));
            places.push(nodes.collect::<Vec<_>>());
        }
        for i in 0..config.stages.len() {
            assert!(!features[..i].contains(&features[i]), "{features:?}");
            assert!(!places[..i].contains(&places[i]), "{places:?}");
        }
    }
}

#[test]
fn 最初のノードは_そのステージの出る範囲の中に_離れて並ぶ() {
    for difficulty in Difficulty::ALL {
        let config = GameConfig::embedded(difficulty).unwrap();
        for stage in &config.stages {
            let game = Game::new(&config, &stage.id, 1).unwrap();
            for (i, node) in game.nodes().iter().enumerate() {
                let area = game.balance.spawn_areas[&node.kind];
                assert!(
                    (area.min_x..=area.max_x).contains(&node.x)
                        && (area.min_y..=area.max_y).contains(&node.y),
                    "{:?} {:?}",
                    stage.id,
                    node.id
                );
                for other in &game.nodes()[..i] {
                    let distance = node.distance_from(other.x, other.y);
                    assert!(
                        distance >= game.balance.spawn_min_distance,
                        "{:?}",
                        stage.id
                    );
                }
            }
        }
    }
}

#[test]
fn 個性のないステージは_共通の値のままにする() {
    let config = with_layouts(&json!({})).unwrap();
    assert_eq!(config.stages[0].feature(), None);
    let game = Game::new(&config, &config.stages[0].id, 1).unwrap();
    assert_eq!(game.balance, config.balance);
    assert_eq!(game.nodes()[0].x, config.initial_nodes[0].x);
}

#[test]
fn 個性のどの数値も負なら拒否する() {
    let pointers = number_pointers(&parsed(STAGE_LAYOUTS_JSON), "");
    assert!(!pointers.is_empty());
    assert_eq!(accepted(pointers, |p| load_layouts(p, json!(-1))), NONE);
}

#[test]
fn 存在しないステージとノードの個性を拒否する() {
    let feature = json!({ "feature": "名前の打ち間違い" });
    assert_eq!(
        invalid_field(with_layouts(&json!({ "stage-9": feature }))),
        "stage-9"
    );
    let place = json!({ "x": 1, "y": 1 });
    let layout = json!({ "feature": "広い", "initialPositions": { "n99": place } });
    assert_eq!(
        invalid_field(with_layouts(&json!({ "stage-1": layout }))),
        "stage-1.initialPositions.n99"
    );
}

#[test]
fn 盤面の外に置く個性を拒否する() {
    for (pointer, field) in [
        (
            "/stage-1/initialPositions/n1/x",
            "stage-1.initialPositions.n1",
        ),
        (
            "/stage-3/spawnAreas/SHIPPING/maxX",
            "stage-3.spawnAreas.SHIPPING",
        ),
    ] {
        assert_eq!(invalid_field(load_layouts(pointer, json!(1201))), field);
    }
}

#[test]
fn 出るノードを決められない個性を拒否する() {
    let weights = json!({ "PROCESS": 0, "PACKING": 0, "SHIPPING": 0 });
    assert_eq!(
        invalid_field(load_layouts("/stage-3/spawnWeights", weights)),
        "stage-3.spawnWeights"
    );
    // 易では通らない工程
    assert_eq!(
        invalid_field(load_layouts(
            "/stage-3/spawnWeights",
            json!({ "ASSEMBLY": 1 })
        )),
        "stage-3.spawnWeights"
    );
}

#[test]
fn 特徴の書かれていない個性を拒否する() {
    assert_eq!(
        invalid_field(load_layouts("/stage-1/feature", json!(""))),
        "stage-1.feature"
    );
    assert!(with_layouts(&json!({ "stage-1": {} })).is_err());
}

#[test]
fn 個性の知らない項目を拒否する() {
    for pointer in [
        "/stage-1",
        "/stage-1/initialPositions/n1",
        "/stage-1/spawnAreas/SUPPLY",
        "/stage-3/spawnWeights",
    ] {
        let mut layouts = parsed(STAGE_LAYOUTS_JSON);
        layouts.pointer_mut(pointer).unwrap()["typo"] = json!(1);
        assert!(with_layouts(&layouts).is_err(), "{pointer}");
    }
}

#[test]
fn 個性のファイルが壊れていたら_ファイル名を添えて拒否する() {
    let config = GameConfig::from_json(Difficulty::Easy, BALANCE_JSON, STAGES_JSON).unwrap();
    let error = config.with_layouts("stage-layouts.json", "{").unwrap_err();
    assert!(
        error.to_string().starts_with("stage-layouts.json を"),
        "{error}"
    );
}

#[test]
fn 難の個性は_難のステージにだけ重なる() {
    let config = GameConfig::from_json(Difficulty::Easy, BALANCE_JSON, STAGES_JSON).unwrap();
    assert!(
        config
            .with_layouts("hard-stage-layouts.json", HARD_STAGE_LAYOUTS_JSON)
            .is_err()
    );
}

#[test]
fn 限界に挑戦が終わらない下限を拒否する() {
    let field = "challengeSupplyIntervalMin";
    let balance = parsed(BALANCE_JSON);
    let number = |key: &str| balance[key].as_f64().unwrap();
    // これ以上長いと、送り出しが追いついて、過密ゲージが増えていかないことがある
    let load_time = number("supplyTruckLoad") * (1.0 + number("overflowCooldownRate"));
    let limit = number("dispatchInterval") / load_time;
    let load = |value| load_with_balance(&format!("/{field}"), json!(value));
    assert_eq!(invalid_field(load(limit)), field);
    assert!(load(limit - 0.01).is_ok());

    // ふだんの下限より長いと、挑戦を始めてから遅くなる
    let mut slower = balance.clone();
    slower["supplyIntervalMin"] = json!(0.1);
    slower[field] = json!(0.11);
    let result = GameConfig::from_json(Difficulty::Easy, &slower.to_string(), STAGES_JSON);
    assert_eq!(invalid_field(result), field);
}
