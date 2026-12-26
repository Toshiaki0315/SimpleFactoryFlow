"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const Core = require("../src/core.js");

test("工程の順番どおりの接続のみ許可し、スキップ・逆流・重複を拒否する", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  assert.equal(Core.addConnection(state, "n1", "n3").ok, true);
  assert.equal(Core.addConnection(state, "n1", "n3").ok, false);
  assert.equal(Core.addConnection(state, "n1", "n5").ok, false);
  assert.equal(Core.addConnection(state, "n3", "n1").ok, false);
  assert.equal(Core.addConnection(state, "n1", "n1").ok, false);
});

test("ライン撤去でコンベア残量が返却される", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  const initialStock = state.conveyorStock;
  const added = Core.addConnection(state, "n1", "n3");
  assert.equal(added.ok, true);
  assert.equal(state.conveyorStock, initialStock - added.connection.cost);

  const removed = Core.removeConnection(state, added.connection.id);
  assert.equal(removed.ok, true);
  assert.equal(state.conveyorStock, initialStock);
});

test("パターンA: 2本分岐で交互（ラウンドロビン）に振り分けられる", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  const c1 = Core.addConnection(state, "n1", "n3").connection;
  const c2 = Core.addConnection(state, "n1", "n4").connection;
  const supply = Core.getNodeById(state, "n1");
  supply.outputQueue.push(
    { id: "a", kind: "raw" },
    { id: "b", kind: "raw" },
    { id: "c", kind: "raw" },
    { id: "d", kind: "raw" }
  );

  assert.equal(Core.dispatchFromNode(state, supply), c1.id);
  assert.equal(Core.dispatchFromNode(state, supply), c2.id);
  assert.equal(Core.dispatchFromNode(state, supply), c1.id);
  assert.equal(Core.dispatchFromNode(state, supply), c2.id);
});

test("パターンA: 3本分岐でも接続順に均等ローテーションする", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  state.nodes.push(Core.createNode({ id: "nExtra", type: "PROCESS", x: 460, y: 340, processInterval: 2.5 }));
  const c1 = Core.addConnection(state, "n1", "n3").connection;
  const c2 = Core.addConnection(state, "n1", "n4").connection;
  const c3 = Core.addConnection(state, "n1", "nExtra").connection;
  const supply = Core.getNodeById(state, "n1");
  for (let i = 0; i < 4; i += 1) {
    supply.outputQueue.push({ id: "r" + i, kind: "raw" });
  }

  assert.equal(Core.dispatchFromNode(state, supply), c1.id);
  assert.equal(Core.dispatchFromNode(state, supply), c2.id);
  assert.equal(Core.dispatchFromNode(state, supply), c3.id);
  assert.equal(Core.dispatchFromNode(state, supply), c1.id);
});

test("パターンA ケース①: 片方が満杯の場合は詰まっていない側へスキップ送信する", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  const c1 = Core.addConnection(state, "n1", "n3").connection;
  const c2 = Core.addConnection(state, "n1", "n4").connection;
  const supply = Core.getNodeById(state, "n1");
  const p1 = Core.getNodeById(state, "n3");

  for (let i = 0; i < p1.maxCap; i += 1) {
    p1.inputQueue.push({ id: "fill" + i, kind: "raw" });
  }
  supply.outputQueue.push({ id: "x", kind: "raw" });

  assert.equal(Core.dispatchFromNode(state, supply), c2.id);
  assert.notEqual(c1.id, c2.id);
});

test("次に流れるラインの表示は、満杯の送り先を飛ばし、実際に送るラインと一致する", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  const c1 = Core.addConnection(state, "n1", "n3").connection;
  const c2 = Core.addConnection(state, "n1", "n4").connection;
  const supply = Core.getNodeById(state, "n1");
  const fill = (nodeId) => {
    const node = Core.getNodeById(state, nodeId);
    for (let i = 0; i < node.maxCap; i += 1) {
      node.inputQueue.push({ id: nodeId + "fill" + i, kind: "raw" });
    }
  };
  assert.equal(Core.getNextDispatchConnectionId(state, "n1"), c1.id);

  fill("n3");
  assert.equal(Core.getNextDispatchConnectionId(state, "n1"), c2.id);
  supply.outputQueue.push({ id: "x", kind: "raw" });
  assert.equal(Core.dispatchFromNode(state, supply), c2.id);

  // すべて満杯なら、順番のラインを示す
  fill("n4");
  assert.equal(Core.getNextDispatchConnectionId(state, "n1"), c1.id);
});

test("パターンA ケース②: ライン追加・撤去時に分岐カウンターが0へリセットされる", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  const c1 = Core.addConnection(state, "n1", "n3").connection;
  const c2 = Core.addConnection(state, "n1", "n4").connection;
  const supply = Core.getNodeById(state, "n1");
  supply.outputQueue.push({ id: "a", kind: "raw" });

  assert.equal(Core.dispatchFromNode(state, supply), c1.id);
  assert.equal(supply.nextDispatchIndex, 1);

  Core.removeConnection(state, c2.id);
  assert.equal(supply.nextDispatchIndex, 0);

  Core.addConnection(state, "n1", "n4");
  assert.equal(supply.nextDispatchIndex, 0);
});

test("仕入れ→生産→梱包→出荷の一連の流れで出荷数が増加する", () => {
  const state = Core.createInitialState({ disableAutoSpawn: true });
  for (let i = 0; i < 600; i += 1) {
    Core.step(state, 0.05);
  }
  assert.equal(state.phase, "PLAYING");
  assert.ok(state.shippedCount > 0, "30秒経過後に出荷数が増えていること");
});

test("滞留上限が続くと過密タイマーが満了しゲームオーバーになる", () => {
  const state = Core.createInitialState({ skipStarterLines: true, disableAutoSpawn: true });
  const supply = Core.getNodeById(state, "n1");
  for (let i = 0; i < supply.maxCap; i += 1) {
    supply.outputQueue.push({ id: "s" + i, kind: "raw" });
  }
  for (let i = 0; i < 600; i += 1) {
    Core.step(state, 0.05);
    if (state.phase === "GAMEOVER") break;
  }
  assert.equal(state.phase, "GAMEOVER");
  assert.equal(state.gameOverReason.nodeId, "n1");
});

test("7日経過すると週末アップグレード選択へ遷移し、適用後に次週へ進む", () => {
  const state = Core.createInitialState({ disableAutoSpawn: true });
  const prevStock = state.conveyorStock;
  for (let i = 0; i < 3000; i += 1) {
    Core.step(state, 0.05);
    if (state.phase === "UPGRADE") break;
  }
  assert.equal(state.phase, "UPGRADE");
  assert.equal(state.pendingUpgrades.length, 3);

  const res = Core.applyUpgrade(state, "conveyor_stock");
  assert.equal(res.ok, true);
  assert.equal(state.phase, "PLAYING");
  assert.equal(state.week, 2);
  assert.equal(state.day, 1);
  assert.ok(state.conveyorStock > prevStock);
});

test("交差する2本のコンベアラインを検出できる", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  state.nodes.push(Core.createNode({ id: "n2", type: "SUPPLY", x: 170, y: 455, spawnInterval: 3.0 }));
  Core.addConnection(state, "n1", "n4"); // 左上 -> 右下
  Core.addConnection(state, "n2", "n3"); // 左下 -> 右上
  const crossings = Core.findCrossings(state);
  assert.equal(crossings.length, 1);
});

// ---- Simple Factory Flow で追加した仕様 ----

function dispatchThree(state) {
  const conn = Core.addConnection(state, "n1", "n3").connection;
  const supply = Core.getNodeById(state, "n1");
  ["a", "b", "c"].forEach((id) => supply.outputQueue.push({ id: id, kind: "raw" }));
  for (let i = 0; i < 3; i += 1) Core.dispatchFromNode(state, supply);
  return { conn: conn, supply: supply };
}

test("撤去: 搬送中の物資が流れ切ってから撤去が完了し、残量が返る", () => {
  const state = Core.createInitialState({ skipStarterLines: true, disableAutoSpawn: true });
  const before = state.conveyorStock;
  const { conn, supply } = dispatchThree(state);

  assert.equal(Core.removeConnection(state, conn.id).completed, false);
  assert.equal(supply.outputQueue.length, 0, "物資は送り元へ巻き戻らない");
  assert.equal(state.conveyorStock, before - conn.cost, "完了までは返却しない");

  for (let i = 0; i < 70; i += 1) Core.step(state, 0.05);
  assert.equal(state.connections.length, 0);
  assert.equal(state.conveyorStock, before);
  const arrived = Core.getNodeById(state, "n3");
  assert.ok(Core.getNodeInventoryCount(arrived) > 0, "物資は届け先へ到着する");
});

test("撤去: 撤去中のラインには新しい物資を送らない", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  const { conn, supply } = dispatchThree(state);
  Core.removeConnection(state, conn.id);
  supply.outputQueue.push({ id: "d", kind: "raw" });
  assert.equal(Core.dispatchFromNode(state, supply), null);
});

test("撤去: 撤去中に同じ区間を引き直すと、追加消費なしで取り消せる", () => {
  const state = Core.createInitialState({ skipStarterLines: true });
  const { conn } = dispatchThree(state);
  Core.removeConnection(state, conn.id);
  const stock = state.conveyorStock;
  assert.equal(Core.addConnection(state, "n1", "n3").connection.id, conn.id);
  assert.equal(conn.draining, false);
  assert.equal(state.conveyorStock, stock);
});

test("プレイ中以外は接続も撤去も受け付けない", () => {
  ["UPGRADE", "CLEAR", "GAMEOVER"].forEach((phase) => {
    const state = Core.createInitialState();
    state.phase = phase;
    assert.equal(Core.addConnection(state, "n1", "n4").ok, false);
    assert.equal(Core.removeConnection(state, state.connections[0].id).ok, false);
  });
});

function readyToShipLast(state) {
  state.shippedCount = state.stage.targetShipped - 1;
  const ship = Core.getNodeById(state, "n6");
  ship.inputQueue.push({ id: "last", kind: "packed" });
  ship.processTimer = ship.processInterval;
}

test("目標出荷数に達するとクリアになり、時間が止まる", () => {
  const state = Core.createInitialState({ disableAutoSpawn: true });
  readyToShipLast(state);
  Core.step(state, 0.05);
  assert.equal(state.phase, "CLEAR");
  const t = state.elapsedSeconds;
  Core.step(state, 0.05);
  assert.equal(state.elapsedSeconds, t);
});

test("クリアとパンクが同じ時刻に重なったらクリアを優先する", () => {
  const state = Core.createInitialState({ skipStarterLines: true, disableAutoSpawn: true });
  readyToShipLast(state);
  const supply = Core.getNodeById(state, "n1");
  for (let i = 0; i < supply.maxCap; i += 1) supply.outputQueue.push({ id: "s" + i, kind: "raw" });
  supply.overflowTimer = 0.9999;
  Core.step(state, 0.05);
  assert.equal(state.phase, "CLEAR");
});

test("週が進むと仕入れが加速し、下限より速くはならない", () => {
  const state = Core.createInitialState({ stageId: "stage-3" });
  const supply = Core.getNodeById(state, "n1");
  const first = supply.spawnInterval;
  for (let w = 0; w < 20; w += 1) {
    state.phase = "UPGRADE";
    Core.applyUpgrade(state, "conveyor_stock");
    if (w === 0) assert.ok(supply.spawnInterval < first);
  }
  assert.equal(supply.spawnInterval, Core.CONFIG.SUPPLY_INTERVAL_MIN);
});

test("出現: 最初は必ず仕入れ、以後は不足工程を最優先で補い、上限数を守り、シードで順番が変わる", () => {
  const orders = new Set();
  for (let seed = 1; seed <= 30; seed += 1) {
    const state = Core.createInitialState({ stageId: "stage-3", seed: seed * 101 });
    const supply = Core.getNodeById(state, "n1");
    const original = supply.spawnInterval;
    assert.equal(Core.spawnNewNode(state).type, "SUPPLY");
    supply.spawnInterval = 1.8; // 梱包が最も不足する投入量にする
    assert.equal(Core.spawnNewNode(state).type, "PACKING");
    supply.spawnInterval = original;
    for (let i = 0; i < 40; i += 1) Core.spawnNewNode(state);
    assert.equal(state.nodes.length, state.stage.maxNodes, "置き場所の抽選に失敗しても次回で出現できる");
    orders.add(state.nodes.map((n) => n.type).join());
  }
  assert.ok(orders.size > 5);
});

test("data/*.json とプロトタイプの数値が一致する", () => {
  const balance = require("../../data/balance.json");
  const stages = require("../../data/stages.json");
  const camel = (k) => k.toLowerCase().replace(/_(\w)/g, (_, x) => x.toUpperCase());
  const actual = {};
  Object.keys(Core.CONFIG).forEach((k) => { actual[camel(k)] = Core.CONFIG[k]; });
  assert.deepEqual(actual, balance);
  assert.deepEqual(Core.STAGES, stages.stages);
  const state = Core.createInitialState();
  stages.initialNodes.forEach((n) => {
    const node = Core.getNodeById(state, n.id);
    Object.keys(n).forEach((k) => assert.equal(node[k], n[k]));
  });
  assert.deepEqual(state.connections.map((c) => ({ from: c.fromId, to: c.toId })), stages.initialConnections);
});
