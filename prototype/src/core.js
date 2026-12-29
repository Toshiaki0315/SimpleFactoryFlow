(function (root, factory) {
  if (typeof module !== "undefined" && module.exports) {
    module.exports = factory();
  } else {
    root.SimpleFactoryCore = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const NODE_TYPES = {
    SUPPLY: "SUPPLY",
    PROCESS: "PROCESS",
    PACKING: "PACKING",
    SHIPPING: "SHIPPING",
  };

  const STAGE_ORDER = [
    NODE_TYPES.SUPPLY,
    NODE_TYPES.PROCESS,
    NODE_TYPES.PACKING,
    NODE_TYPES.SHIPPING,
  ];

  const STAGE_LABELS = {
    SUPPLY: "仕入れ",
    PROCESS: "生産",
    PACKING: "梱包",
    SHIPPING: "出荷",
  };

  const ITEM_KINDS = {
    RAW: "raw",
    PROCESSED: "processed",
    PACKED: "packed",
  };

  const LINE_COLORS = [
    "#2f80ed",
    "#f2994a",
    "#27ae60",
    "#9b51e0",
    "#eb5757",
    "#16a085",
  ];

  // 数値の正は data/balance.json と data/stages.json。テストで一致を検証している。
  const CONFIG = {
    // 製品版の時計だけで使う。この版は、1倍なら実時間と同じ速さで進む
    NORMAL_SPEED: 1.5,
    WORLD_WIDTH: 1200,
    WORLD_HEIGHT: 680,
    DAY_SECONDS: 15,
    DAYS_PER_WEEK: 7,
    OVERFLOW_DURATION: 25,
    OVERFLOW_COOLDOWN_RATE: 0.35,
    // 製品版の表示だけで使う。この版の画面は、ゲージが出たらすぐ赤くする
    OVERFLOW_WARNING_RATIO: 0.1,
    // 製品版の「線の効果」の表示だけで使う
    RELIEF_MIN_STORED: 3,
    RELIEF_RATIO: 0.5,
    RELIEF_SECONDS: 10,
    DISPATCH_INTERVAL: 0.55,
    BASE_BELT_SPEED: 155,
    STOCK_UNIT_PIXELS: 35,
    INITIAL_CONVEYOR_STOCK: 90,
    INITIAL_MAX_CONNECTIONS: 12,
    WEEKLY_CONVEYOR_STOCK: 25,
    WEEKLY_MAX_CONNECTIONS: 4,
    UPGRADE_CONVEYOR_STOCK: 15,
    UPGRADE_BELT_SPEED_MULTIPLIER: 1.2,
    UPGRADE_LINE_COST_MULTIPLIER: 0.85, // 製品版だけで使う
    UPGRADE_PROCESS_SPEED_MULTIPLIER: 1.25,
    UPGRADE_TRUCKS: 1, // 製品版だけで使う
    UPGRADE_MAX_CAP: 4,
    DEFAULT_MAX_CAP: 6,
    SHIPPING_MAX_CAP: 10,
    NODE_SPAWN_INTERVAL_SECONDS: 24,
    NODE_SPAWN_INTERVAL_MIN: 14,
    NODE_SPAWN_WEEKLY_REDUCTION: 2,
    SPAWN_MIN_CAPACITY_RATIO: 1.1,
    SPAWN_WEIGHTS: { SUPPLY: 45, PROCESS: 25, PACKING: 20, SHIPPING: 10 },
    SPAWN_AREAS: {
      SUPPLY: { minX: 110, maxX: 250, minY: 120, maxY: 560 },
      PROCESS: { minX: 380, maxX: 560, minY: 120, maxY: 560 },
      PACKING: { minX: 670, maxX: 840, minY: 120, maxY: 560 },
      SHIPPING: { minX: 960, maxX: 1090, minY: 120, maxY: 560 },
    },
    SPAWN_MIN_DISTANCE: 90,
    // 製品版の予告だけで使う。この版は、出るときに種類と位置を決める
    SPAWN_PREVIEW_SECONDS: 8,
    // 製品版が出す場所を選ぶときだけ使う。この版は、ラインや名札との重なりを避けない
    SPAWN_LINE_CLEARANCE: 45,
    NODE_FOOTPRINT: [
      { minX: -31, maxX: 31, minY: -31, maxY: 31 },
      { minX: -90, maxX: 11, minY: -45, maxY: -23 },
      { minX: -30, maxX: 30, minY: 31, maxY: 41 },
    ],
    SPAWN_MAX_ATTEMPTS: 40,
    SPAWN_SUPPLY_INTERVAL: 3.4,
    SPAWN_PROCESS_INTERVAL: 2.6,
    SPAWN_PACKING_INTERVAL: 2.1,
    SUPPLY_TRUCK_LOAD: 3, // 製品版だけで使う
    TRUCK_CAPACITY: 6, // 製品版だけで使う
    TRUCK_LOAD_RATIO: 0.8, // 製品版だけで使う
    TRUCK_INTERVAL: 8, // 製品版だけで使う
    INITIAL_TRUCKS: 1, // 製品版だけで使う
    SUPPLY_INTERVAL_MIN: 1.4,
    CHALLENGE_SUPPLY_INTERVAL_MIN: 0.13, // 製品版だけで使う
  };

  // プロトタイプだけで使う。製品版の出荷は、トラックの定期便に変えた（仕様 5.5）
  const SHIPPING_INTERVAL = 1.6;
  const UPGRADE_SHIPPING_SPEED_MULTIPLIER = 1.5;

  const STAGES = [
    { id: "stage-1", name: "町工場", targetShipped: 100, maxNodes: 10, supplyWeeklyFactor: 0.95 },
    { id: "stage-2", name: "量産ライン", targetShipped: 250, maxNodes: 14, supplyWeeklyFactor: 0.93 },
    { id: "stage-3", name: "スマートファクトリー", targetShipped: 500, maxNodes: 18, supplyWeeklyFactor: 0.9 },
  ];

  const SPECIAL_UPGRADES = [
    {
      id: "express_belt",
      badge: "SPEED",
      title: "高速コンベア",
      detail: "すべての物資の移動速度が " + CONFIG.UPGRADE_BELT_SPEED_MULTIPLIER + " 倍になります。",
    },
    {
      id: "process_boost",
      badge: "THROUGHPUT",
      title: "工程スピードUP",
      detail: "生産・梱包ノードの処理速度が " + CONFIG.UPGRADE_PROCESS_SPEED_MULTIPLIER + " 倍になります。",
    },
    {
      id: "buffer_expand",
      badge: "BUFFER",
      title: "一時保管バッファ増設",
      detail: "全ノードの保管上限を +" + CONFIG.UPGRADE_MAX_CAP + " 増やします。",
    },
    {
      id: "extra_truck",
      badge: "SHIPPING",
      title: "追加出荷トラック",
      detail: "出荷ノードの処理速度が " + UPGRADE_SHIPPING_SPEED_MULTIPLIER + " 倍になります。",
    },
  ];

  function createRng(seed) {
    let s = (seed >>> 0) || 123456789;
    return function nextRandom() {
      s = (1664525 * s + 1013904223) >>> 0;
      return s / 0x100000000;
    };
  }

  function createNode(def) {
    const type = def.type;
    const defaultCap = type === NODE_TYPES.SHIPPING
      ? CONFIG.SHIPPING_MAX_CAP
      : CONFIG.DEFAULT_MAX_CAP;
    return {
      id: def.id,
      type: type,
      x: def.x,
      y: def.y,
      maxCap: def.maxCap !== undefined ? def.maxCap : defaultCap,
      spawnInterval: def.spawnInterval || 0,
      processInterval: def.processInterval || 0,
      spawnTimer: 0,
      processTimer: 0,
      dispatchTimer: 0,
      inputQueue: [],
      outputQueue: [],
      nextDispatchIndex: 0,
      overflowTimer: 0,
      pulseAge: 1,
    };
  }

  function createInitialState(options) {
    const opts = options || {};
    const stage = STAGES.find((st) => st.id === opts.stageId) || STAGES[0];
    const nodes = [
      createNode({ id: "n1", type: NODE_TYPES.SUPPLY, x: 170, y: 240, spawnInterval: 2.6 }),
      createNode({ id: "n3", type: NODE_TYPES.PROCESS, x: 460, y: 220, processInterval: 2.9 }),
      createNode({ id: "n4", type: NODE_TYPES.PROCESS, x: 460, y: 455, processInterval: 2.4 }),
      createNode({ id: "n5", type: NODE_TYPES.PACKING, x: 755, y: 335, processInterval: 1.9 }),
      createNode({ id: "n6", type: NODE_TYPES.SHIPPING, x: 1030, y: 335, processInterval: SHIPPING_INTERVAL }),
    ];

    const state = {
      phase: "PLAYING", // PLAYING | UPGRADE | CLEAR | GAMEOVER
      stage: stage,
      week: 1,
      day: 1,
      dayTimer: 0,
      elapsedSeconds: 0,
      nextNodeSpawnTimer: CONFIG.NODE_SPAWN_INTERVAL_SECONDS,
      shippedCount: 0,
      conveyorStock: CONFIG.INITIAL_CONVEYOR_STOCK,
      maxConnections: CONFIG.INITIAL_MAX_CONNECTIONS,
      beltSpeedMultiplier: 1.0,
      processSpeedMultiplier: 1.0,
      shippingSpeedMultiplier: 1.0,
      bonusBufferCap: 0,
      nextNodeSeq: 7,
      spawnAttempt: 7,
      hasSpawned: false,
      nextConnectionSeq: 1,
      nextItemSeq: 1,
      nextColorSeq: 0,
      nodes: nodes,
      connections: [],
      itemsInTransit: [],
      popups: [],
      pendingUpgrades: [],
      gameOverReason: null,
      disableAutoSpawn: Boolean(opts.disableAutoSpawn),
      rngSeed: opts.seed !== undefined ? opts.seed : 20261226,
    };

    if (opts.skipStarterLines !== true) {
      addConnection(state, "n1", "n3");
      addConnection(state, "n3", "n5");
      addConnection(state, "n5", "n6");
    }

    return state;
  }

  function getNodeById(state, nodeId) {
    return state.nodes.find((n) => n.id === nodeId) || null;
  }

  function getStageIndex(type) {
    return STAGE_ORDER.indexOf(type);
  }

  function getNodeInventoryCount(node) {
    return node.inputQueue.length + node.outputQueue.length;
  }

  function getOutgoingConnections(state, nodeId) {
    return state.connections.filter((c) => c.fromId === nodeId);
  }

  function countInTransitTo(state, nodeId) {
    let count = 0;
    for (let i = 0; i < state.itemsInTransit.length; i += 1) {
      const item = state.itemsInTransit[i];
      const conn = state.connections.find((c) => c.id === item.connectionId);
      if (conn && conn.toId === nodeId) {
        count += 1;
      }
    }
    return count;
  }

  function getConnectionDistance(fromNode, toNode) {
    return Math.hypot(toNode.x - fromNode.x, toNode.y - fromNode.y);
  }

  function calculateConnectionCost(fromNode, toNode) {
    return Math.max(1, Math.ceil(getConnectionDistance(fromNode, toNode) / CONFIG.STOCK_UNIT_PIXELS));
  }

  function validateConnection(state, fromId, toId) {
    if (state.phase !== "PLAYING") {
      return { ok: false, reason: "いまはラインを変更できません。" };
    }
    if (fromId === toId) {
      return { ok: false, reason: "同じノードには接続できません。" };
    }
    const fromNode = getNodeById(state, fromId);
    const toNode = getNodeById(state, toId);
    if (!fromNode || !toNode) {
      return { ok: false, reason: "ノードが見つかりません。" };
    }
    const fromStage = getStageIndex(fromNode.type);
    const toStage = getStageIndex(toNode.type);
    if (toStage !== fromStage + 1) {
      return {
        ok: false,
        reason: "工程の順番（仕入れ→生産→梱包→出荷）どおりに接続してください。",
      };
    }
    const existing = state.connections.find((c) => c.fromId === fromId && c.toId === toId);
    if (existing && existing.draining) {
      return { ok: true, fromNode: fromNode, toNode: toNode, cost: 0, resume: existing };
    }
    if (existing) {
      return { ok: false, reason: "すでに接続されています。" };
    }
    if (state.connections.length >= state.maxConnections) {
      return { ok: false, reason: "接続ライン数の上限に達しています。" };
    }
    const cost = calculateConnectionCost(fromNode, toNode);
    if (state.conveyorStock < cost) {
      return { ok: false, reason: "コンベア残量が足りません（必要: " + cost + "）。" };
    }
    return { ok: true, fromNode: fromNode, toNode: toNode, cost: cost };
  }

  function addConnection(state, fromId, toId) {
    const check = validateConnection(state, fromId, toId);
    if (!check.ok) {
      return check;
    }
    if (check.resume) {
      check.resume.draining = false;
      check.fromNode.nextDispatchIndex = 0;
      return { ok: true, connection: check.resume };
    }
    const conn = {
      id: "c" + state.nextConnectionSeq++,
      fromId: fromId,
      toId: toId,
      color: LINE_COLORS[state.nextColorSeq++ % LINE_COLORS.length],
      cost: check.cost,
      speedMultiplier: 1.0,
      draining: false,
    };
    state.connections.push(conn);
    state.conveyorStock -= check.cost;
    // パターンA ケース②：ライン変更時は分岐カウンターをリセット
    check.fromNode.nextDispatchIndex = 0;
    return { ok: true, connection: conn };
  }

  /**
   * ライン撤去。新規の送り出しを即座に止め、搬送中の物資が流れ切ってから
   * 撤去を完了してコンベア残量を返却する（物資は消えず、巻き戻りもしない）。
   */
  function removeConnection(state, connectionId) {
    if (state.phase !== "PLAYING") {
      return { ok: false, reason: "いまはラインを変更できません。" };
    }
    const conn = state.connections.find((c) => c.id === connectionId);
    if (!conn) {
      return { ok: false, reason: "ラインが見つかりません。" };
    }
    if (conn.draining) {
      return { ok: false, reason: "このラインは撤去中です。" };
    }
    conn.draining = true;
    const fromNode = getNodeById(state, conn.fromId);
    if (fromNode) {
      fromNode.nextDispatchIndex = 0;
    }
    finishDrainedConnections(state);
    return { ok: true, removed: conn, completed: !state.connections.includes(conn) };
  }

  function finishDrainedConnections(state) {
    state.connections = state.connections.filter((c) => {
      const busy = state.itemsInTransit.some((item) => item.connectionId === c.id);
      if (!c.draining || busy) return true;
      state.conveyorStock += c.cost;
      return false;
    });
  }

  function getActiveOutgoing(state, nodeId) {
    return getOutgoingConnections(state, nodeId).filter((c) => !c.draining);
  }

  /**
   * 次に流れるライン。満杯の送り先は、送り出しと同じように飛ばす。
   * すべて満杯なら、順番のラインを返す。
   */
  function getNextDispatchConnectionId(state, nodeId) {
    const node = getNodeById(state, nodeId);
    if (!node) return null;
    const outgoing = getActiveOutgoing(state, nodeId);
    if (outgoing.length === 0) return null;
    const first = node.nextDispatchIndex % outgoing.length;
    const inOrder = [...outgoing.slice(first), ...outgoing.slice(0, first)];
    const accepting = inOrder.find((line) => {
      const destNode = getNodeById(state, line.toId);
      return destNode && canDestinationAccept(state, destNode);
    });
    return (accepting || inOrder[0]).id;
  }

  function canDestinationAccept(state, destNode) {
    const occupied = getNodeInventoryCount(destNode) + countInTransitTo(state, destNode.id);
    return occupied < destNode.maxCap;
  }

  /**
   * パターンA：【自動・交互】ラウンドロビン方式で送り出す。
   * 対象先が満杯の場合はスキップして次の接続先へ送る。
   */
  function dispatchFromNode(state, node) {
    if (node.outputQueue.length === 0) {
      return null;
    }
    const outgoing = getActiveOutgoing(state, node.id);
    const lineCount = outgoing.length;
    if (lineCount === 0) {
      return null;
    }
    if (node.nextDispatchIndex >= lineCount) {
      node.nextDispatchIndex = 0;
    }

    for (let attempts = 0; attempts < lineCount; attempts += 1) {
      const candidateIdx = (node.nextDispatchIndex + attempts) % lineCount;
      const targetLine = outgoing[candidateIdx];
      const destNode = getNodeById(state, targetLine.toId);
      if (!destNode) continue;

      if (canDestinationAccept(state, destNode)) {
        const item = node.outputQueue.shift();
        state.itemsInTransit.push({
          id: item.id,
          kind: item.kind,
          connectionId: targetLine.id,
          progress: 0,
        });
        node.nextDispatchIndex = (candidateIdx + 1) % lineCount;
        node.pulseAge = 0;
        return targetLine.id;
      }
    }

    return null;
  }

  function updateSupplyNode(state, node, dt) {
    if (node.outputQueue.length < node.maxCap) {
      node.spawnTimer += dt;
      if (node.spawnTimer >= node.spawnInterval) {
        node.spawnTimer -= node.spawnInterval;
        node.outputQueue.push({
          id: "i" + state.nextItemSeq++,
          kind: ITEM_KINDS.RAW,
        });
        node.pulseAge = 0;
      }
    }
  }

  function updateTransformNode(state, node, dt, outKind) {
    if (node.inputQueue.length === 0) {
      node.processTimer = 0;
      return;
    }
    if (getNodeInventoryCount(node) > node.maxCap && node.outputQueue.length >= node.maxCap) {
      return;
    }
    const effectiveInterval = node.processInterval / state.processSpeedMultiplier;
    node.processTimer += dt;
    if (node.processTimer >= effectiveInterval) {
      node.processTimer -= effectiveInterval;
      node.inputQueue.shift();
      node.outputQueue.push({
        id: "i" + state.nextItemSeq++,
        kind: outKind,
      });
      node.pulseAge = 0;
    }
  }

  function updateShippingNode(state, node, dt) {
    if (node.inputQueue.length === 0) {
      node.processTimer = 0;
      return;
    }
    const effectiveInterval = node.processInterval / state.shippingSpeedMultiplier;
    node.processTimer += dt;
    if (node.processTimer >= effectiveInterval) {
      node.processTimer -= effectiveInterval;
      node.inputQueue.shift();
      state.shippedCount += 1;
      if (state.shippedCount >= state.stage.targetShipped) {
        state.phase = "CLEAR";
      }
      node.pulseAge = 0;
      state.popups.push({
        x: node.x,
        y: node.y - 34,
        text: "+1",
        age: 0,
        ttl: 1.0,
      });
    }
  }

  function updateOverflowState(state, node, dt) {
    const count = getNodeInventoryCount(node);
    if (count >= node.maxCap) {
      node.overflowTimer += dt / CONFIG.OVERFLOW_DURATION;
      if (node.overflowTimer >= 1) {
        node.overflowTimer = 1;
        state.phase = "GAMEOVER";
        state.gameOverReason = {
          nodeId: node.id,
          nodeType: node.type,
          stageLabel: STAGE_LABELS[node.type],
        };
      }
    } else if (node.overflowTimer > 0) {
      node.overflowTimer = Math.max(0, node.overflowTimer - (dt * CONFIG.OVERFLOW_COOLDOWN_RATE) / CONFIG.OVERFLOW_DURATION);
    }
  }

  function updateInTransitItems(state, dt) {
    const active = [];
    for (let i = 0; i < state.itemsInTransit.length; i += 1) {
      const item = state.itemsInTransit[i];
      const conn = state.connections.find((c) => c.id === item.connectionId);
      if (!conn) continue;
      const fromNode = getNodeById(state, conn.fromId);
      const toNode = getNodeById(state, conn.toId);
      if (!fromNode || !toNode) continue;

      const dist = Math.max(1, getConnectionDistance(fromNode, toNode));
      const speed = CONFIG.BASE_BELT_SPEED * state.beltSpeedMultiplier * conn.speedMultiplier;
      item.progress += (speed * dt) / dist;

      if (item.progress >= 1) {
        toNode.inputQueue.push({ id: item.id, kind: item.kind });
        toNode.pulseAge = 0;
      } else {
        active.push(item);
      }
    }
    state.itemsInTransit = active;
  }

  function buildWeekendUpgrades(state) {
    const rng = createRng(state.rngSeed + state.week * 997);
    const pool = SPECIAL_UPGRADES.slice();
    for (let i = pool.length - 1; i > 0; i -= 1) {
      const j = Math.floor(rng() * (i + 1));
      const tmp = pool[i];
      pool[i] = pool[j];
      pool[j] = tmp;
    }
    return [
      {
        id: "conveyor_stock",
        badge: "CONVEYOR",
        title: "コンベア増強",
        detail: "コンベア残量 +" + CONFIG.UPGRADE_CONVEYOR_STOCK + " を追加します。",
      },
      pool[0],
      pool[1],
    ];
  }

  function applyUpgrade(state, upgradeId) {
    if (state.phase !== "UPGRADE") {
      return { ok: false, reason: "アップグレード選択中ではありません。" };
    }
    if (upgradeId === "conveyor_stock") {
      state.conveyorStock += CONFIG.UPGRADE_CONVEYOR_STOCK;
    } else if (upgradeId === "express_belt") {
      state.beltSpeedMultiplier = Number((state.beltSpeedMultiplier * CONFIG.UPGRADE_BELT_SPEED_MULTIPLIER).toFixed(2));
    } else if (upgradeId === "process_boost") {
      state.processSpeedMultiplier = Number((state.processSpeedMultiplier * CONFIG.UPGRADE_PROCESS_SPEED_MULTIPLIER).toFixed(2));
    } else if (upgradeId === "buffer_expand") {
      state.bonusBufferCap += CONFIG.UPGRADE_MAX_CAP;
      for (let i = 0; i < state.nodes.length; i += 1) {
        state.nodes[i].maxCap += CONFIG.UPGRADE_MAX_CAP;
      }
    } else if (upgradeId === "extra_truck") {
      state.shippingSpeedMultiplier = Number((state.shippingSpeedMultiplier * UPGRADE_SHIPPING_SPEED_MULTIPLIER).toFixed(2));
    } else {
      return { ok: false, reason: "不明なアップグレードIDです。" };
    }

    state.pendingUpgrades = [];
    state.phase = "PLAYING";
    state.week += 1;
    state.day = 1;
    state.conveyorStock += CONFIG.WEEKLY_CONVEYOR_STOCK;
    state.maxConnections += CONFIG.WEEKLY_MAX_CONNECTIONS;
    accelerateSupply(state);
    return { ok: true };
  }

  /** 週が変わるたびに、既存の仕入れノードを含めて投入量を増やす。 */
  function accelerateSupply(state) {
    state.nodes.forEach((n) => {
      if (n.type !== NODE_TYPES.SUPPLY) return;
      n.spawnInterval = Math.max(
        CONFIG.SUPPLY_INTERVAL_MIN,
        Number((n.spawnInterval * state.stage.supplyWeeklyFactor).toFixed(3))
      );
    });
  }

  function getStageCapacity(state, type) {
    const boost = type === NODE_TYPES.SHIPPING
      ? state.shippingSpeedMultiplier
      : type === NODE_TYPES.SUPPLY ? 1 : state.processSpeedMultiplier;
    return state.nodes
      .filter((n) => n.type === type)
      .reduce((sum, n) => sum + boost / (n.spawnInterval || n.processInterval), 0);
  }

  /**
   * 後工程の能力が仕入れ量に対して不足していれば、最も不足した工程を出す。
   * 足りていれば重み付き抽選。直前が仕入れなら仕入れは候補から外す。
   */
  function pickSpawnType(state, rng) {
    const supply = getStageCapacity(state, NODE_TYPES.SUPPLY);
    const lacking = STAGE_ORDER.slice(1)
      .map((type) => ({ type: type, ratio: getStageCapacity(state, type) / supply }))
      .filter((x) => x.ratio < CONFIG.SPAWN_MIN_CAPACITY_RATIO)
      .sort((x, y) => x.ratio - y.ratio);
    if (lacking.length > 0) return lacking[0].type;

    const last = state.nodes[state.nodes.length - 1].type;
    const candidates = STAGE_ORDER.filter((t) => !(t === NODE_TYPES.SUPPLY && last === t));
    const total = candidates.reduce((sum, t) => sum + CONFIG.SPAWN_WEIGHTS[t], 0);
    let roll = rng() * total;
    for (const type of candidates) {
      roll -= CONFIG.SPAWN_WEIGHTS[type];
      if (roll < 0) return type;
    }
    return candidates[candidates.length - 1];
  }

  function spawnNewNode(state) {
    if (state.nodes.length >= state.stage.maxNodes) {
      return null;
    }
    const rng = createRng(state.rngSeed + state.spawnAttempt++ * 7919);
    rng(); // 近いシード同士で初回の値が似るため1回捨てる
    // 仕入れが一度も出ないと放置してもクリアできることがあるため、最初は必ず仕入れにする
    const type = state.hasSpawned ? pickSpawnType(state, rng) : NODE_TYPES.SUPPLY;
    const area = CONFIG.SPAWN_AREAS[type];

    let chosen = null;
    for (let attempt = 0; attempt < CONFIG.SPAWN_MAX_ATTEMPTS; attempt += 1) {
      const cx = area.minX + rng() * (area.maxX - area.minX);
      const cy = area.minY + rng() * (area.maxY - area.minY);
      const tooClose = state.nodes.some((n) => Math.hypot(n.x - cx, n.y - cy) < CONFIG.SPAWN_MIN_DISTANCE);
      if (!tooClose) {
        chosen = { x: Math.round(cx), y: Math.round(cy) };
        break;
      }
    }
    // 空き場所がなければ重ねて置かず、次の出現時刻に再抽選する
    if (!chosen) return null;

    const baseCap = type === NODE_TYPES.SHIPPING ? CONFIG.SHIPPING_MAX_CAP : CONFIG.DEFAULT_MAX_CAP;
    const node = createNode({
      id: "n" + state.nextNodeSeq++,
      type: type,
      x: chosen.x,
      y: chosen.y,
      maxCap: baseCap + state.bonusBufferCap,
      spawnInterval: type === NODE_TYPES.SUPPLY ? Math.max(
        CONFIG.SUPPLY_INTERVAL_MIN,
        Number((CONFIG.SPAWN_SUPPLY_INTERVAL * Math.pow(state.stage.supplyWeeklyFactor, state.week - 1)).toFixed(3))) : 0,
      processInterval:
        type === NODE_TYPES.PROCESS
          ? CONFIG.SPAWN_PROCESS_INTERVAL
          : type === NODE_TYPES.PACKING
          ? CONFIG.SPAWN_PACKING_INTERVAL
          : type === NODE_TYPES.SHIPPING
          ? SHIPPING_INTERVAL
          : 0,
    });
    node.pulseAge = 0;
    state.nodes.push(node);
    state.hasSpawned = true;
    return node;
  }

  function updatePopups(state, dt) {
    const alive = [];
    for (let i = 0; i < state.popups.length; i += 1) {
      const p = state.popups[i];
      p.age += dt;
      p.y -= 28 * dt;
      if (p.age < p.ttl) {
        alive.push(p);
      }
    }
    state.popups = alive;
  }

  function step(state, dt) {
    if (state.phase !== "PLAYING" || dt <= 0) {
      return state;
    }

    state.elapsedSeconds += dt;
    state.dayTimer += dt;
    if (state.dayTimer >= CONFIG.DAY_SECONDS) {
      state.dayTimer -= CONFIG.DAY_SECONDS;
      if (state.day >= CONFIG.DAYS_PER_WEEK) {
        state.phase = "UPGRADE";
        state.pendingUpgrades = buildWeekendUpgrades(state);
        return state;
      }
      state.day += 1;
    }

    if (!state.disableAutoSpawn) {
      state.nextNodeSpawnTimer -= dt;
      if (state.nextNodeSpawnTimer <= 0) {
        state.nextNodeSpawnTimer = Math.max(
          CONFIG.NODE_SPAWN_INTERVAL_MIN,
          CONFIG.NODE_SPAWN_INTERVAL_SECONDS - (state.week - 1) * CONFIG.NODE_SPAWN_WEEKLY_REDUCTION);
        spawnNewNode(state);
      }
    }

    updateInTransitItems(state, dt);
    finishDrainedConnections(state);

    for (let i = 0; i < state.nodes.length; i += 1) {
      const node = state.nodes[i];
      node.pulseAge = Math.min(1, node.pulseAge + dt * 2.5);

      if (node.type === NODE_TYPES.SUPPLY) {
        updateSupplyNode(state, node, dt);
      } else if (node.type === NODE_TYPES.PROCESS) {
        updateTransformNode(state, node, dt, ITEM_KINDS.PROCESSED);
      } else if (node.type === NODE_TYPES.PACKING) {
        updateTransformNode(state, node, dt, ITEM_KINDS.PACKED);
      } else if (node.type === NODE_TYPES.SHIPPING) {
        updateShippingNode(state, node, dt);
      }

      if (node.type !== NODE_TYPES.SHIPPING) {
        node.dispatchTimer += dt;
        if (node.dispatchTimer >= CONFIG.DISPATCH_INTERVAL) {
          node.dispatchTimer -= CONFIG.DISPATCH_INTERVAL;
          dispatchFromNode(state, node);
        }
      }

    }

    // 同じ時刻にクリアとパンクが重なった場合はクリアを優先する
    for (let i = 0; i < state.nodes.length && state.phase === "PLAYING"; i += 1) {
      updateOverflowState(state, state.nodes[i], dt);
    }

    updatePopups(state, dt);
    return state;
  }

  function segmentsIntersect(a, b, c, d) {
    function orient(p, q, r) {
      return (q.x - p.x) * (r.y - p.y) - (q.y - p.y) * (r.x - p.x);
    }
    const o1 = orient(a, b, c);
    const o2 = orient(a, b, d);
    const o3 = orient(c, d, a);
    const o4 = orient(c, d, b);
    if ((o1 > 0 && o2 < 0 || o1 < 0 && o2 > 0) && (o3 > 0 && o4 < 0 || o3 < 0 && o4 > 0)) {
      const denom = (a.x - b.x) * (c.y - d.y) - (a.y - b.y) * (c.x - d.x);
      if (Math.abs(denom) < 1e-6) return null;
      const t = ((a.x - c.x) * (c.y - d.y) - (a.y - c.y) * (c.x - d.x)) / denom;
      return { x: a.x + t * (b.x - a.x), y: a.y + t * (b.y - a.y) };
    }
    return null;
  }

  function findCrossings(state) {
    const crossings = [];
    for (let i = 0; i < state.connections.length; i += 1) {
      const c1 = state.connections[i];
      const a = getNodeById(state, c1.fromId);
      const b = getNodeById(state, c1.toId);
      if (!a || !b) continue;
      for (let j = i + 1; j < state.connections.length; j += 1) {
        const c2 = state.connections[j];
        if (
          c1.fromId === c2.fromId ||
          c1.fromId === c2.toId ||
          c1.toId === c2.fromId ||
          c1.toId === c2.toId
        ) {
          continue;
        }
        const c = getNodeById(state, c2.fromId);
        const d = getNodeById(state, c2.toId);
        if (!c || !d) continue;
        const pt = segmentsIntersect(a, b, c, d);
        if (pt) {
          crossings.push({ x: pt.x, y: pt.y, connA: c1.id, connB: c2.id });
        }
      }
    }
    return crossings;
  }

  return {
    WORLD_WIDTH: CONFIG.WORLD_WIDTH,
    WORLD_HEIGHT: CONFIG.WORLD_HEIGHT,
    NODE_TYPES: NODE_TYPES,
    STAGE_ORDER: STAGE_ORDER,
    STAGE_LABELS: STAGE_LABELS,
    ITEM_KINDS: ITEM_KINDS,
    CONFIG: CONFIG,
    STAGES: STAGES,
    getStageCapacity: getStageCapacity,
    createInitialState: createInitialState,
    createNode: createNode,
    getNodeById: getNodeById,
    getNodeInventoryCount: getNodeInventoryCount,
    getOutgoingConnections: getOutgoingConnections,
    getNextDispatchConnectionId: getNextDispatchConnectionId,
    calculateConnectionCost: calculateConnectionCost,
    validateConnection: validateConnection,
    addConnection: addConnection,
    removeConnection: removeConnection,
    dispatchFromNode: dispatchFromNode,
    applyUpgrade: applyUpgrade,
    spawnNewNode: spawnNewNode,
    findCrossings: findCrossings,
    step: step,
  };
});
