(function () {
  "use strict";

  const Core = window.SimpleFactoryCore;
  const NODE_RADIUS = 28;
  const HIT_RADIUS = 38;
  const LINE_HIT_DISTANCE = 14;

  const canvas = document.getElementById("game-canvas");
  const ctx = canvas.getContext("2d");

  const ui = {
    clock: document.getElementById("clock-label"),
    shipped: document.getElementById("shipped-value"),
    stock: document.getElementById("stock-value"),
    lines: document.getElementById("lines-value"),
    toast: document.getElementById("toast"),
    btnPause: document.getElementById("btn-pause"),
    btnNormal: document.getElementById("btn-normal"),
    btnFast: document.getElementById("btn-fast"),
    btnReset: document.getElementById("btn-reset"),
    upgradeModal: document.getElementById("upgrade-modal"),
    upgradeKicker: document.getElementById("upgrade-kicker"),
    upgradeOptions: document.getElementById("upgrade-options"),
    gameOverModal: document.getElementById("gameover-modal"),
    gameOverReason: document.getElementById("gameover-reason"),
    goTime: document.getElementById("go-time"),
    goShipped: document.getElementById("go-shipped"),
    btnRetry: document.getElementById("btn-retry"),
    clearModal: document.getElementById("clear-modal"),
    clearTime: document.getElementById("clear-time"),
    clearShipped: document.getElementById("clear-shipped"),
    btnNext: document.getElementById("btn-next"),
    stageSelect: document.getElementById("stage-select"),
  };

  let stageId = Core.STAGES[0].id;
  let state = Core.createInitialState({ stageId: stageId, seed: newSeed() });
  let speed = 1;
  let lastTime = performance.now();
  let animTime = 0;
  let toastTimer = null;
  let lastRenderedPhase = null;

  let viewTransform = { scale: 1, offsetX: 0, offsetY: 0 };
  let drag = { active: false, fromId: null, pointerX: 0, pointerY: 0, hoverNodeId: null };
  let hoverLineId = null;

  function newSeed() {
    return Math.floor(Date.now() % 100000000);
  }

  function cancelDrag() {
    drag = { active: false, fromId: null, pointerX: 0, pointerY: 0, hoverNodeId: null };
  }

  function showToast(message) {
    ui.toast.textContent = message;
    ui.toast.classList.add("is-visible");
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      ui.toast.classList.remove("is-visible");
    }, 2200);
  }

  function resizeCanvas() {
    const rect = canvas.parentElement.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.max(1, Math.floor(rect.width * dpr));
    canvas.height = Math.max(1, Math.floor(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const scale = Math.min(rect.width / Core.WORLD_WIDTH, rect.height / Core.WORLD_HEIGHT);
    viewTransform = {
      scale: scale,
      offsetX: (rect.width - Core.WORLD_WIDTH * scale) / 2,
      offsetY: (rect.height - Core.WORLD_HEIGHT * scale) / 2,
    };
  }

  function screenToWorld(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    const sx = clientX - rect.left;
    const sy = clientY - rect.top;
    return {
      x: (sx - viewTransform.offsetX) / viewTransform.scale,
      y: (sy - viewTransform.offsetY) / viewTransform.scale,
    };
  }

  function findNodeAt(wx, wy) {
    for (let i = state.nodes.length - 1; i >= 0; i -= 1) {
      const n = state.nodes[i];
      if (Math.hypot(n.x - wx, n.y - wy) <= HIT_RADIUS) {
        return n;
      }
    }
    return null;
  }

  function pointToSegmentDist(px, py, ax, ay, bx, by) {
    const vx = bx - ax;
    const vy = by - ay;
    const wx = px - ax;
    const wy = py - ay;
    const lenSq = vx * vx + vy * vy;
    if (lenSq < 1e-6) return Math.hypot(px - ax, py - ay);
    const t = Math.max(0, Math.min(1, (wx * vx + wy * vy) / lenSq));
    return Math.hypot(px - (ax + t * vx), py - (ay + t * vy));
  }

  function findConnectionAt(wx, wy) {
    let bestId = null;
    let bestDist = LINE_HIT_DISTANCE;
    for (let i = 0; i < state.connections.length; i += 1) {
      const c = state.connections[i];
      const a = Core.getNodeById(state, c.fromId);
      const b = Core.getNodeById(state, c.toId);
      if (!a || !b) continue;
      const d = pointToSegmentDist(wx, wy, a.x, a.y, b.x, b.y);
      if (d <= bestDist) {
        bestDist = d;
        bestId = c.id;
      }
    }
    return bestId;
  }

  function setSpeed(nextSpeed) {
    speed = nextSpeed;
    const buttons = [ui.btnPause, ui.btnNormal, ui.btnFast];
    buttons.forEach((btn) => {
      btn.classList.toggle("is-active", Number(btn.dataset.speed) === speed);
    });
  }

  function resetGame() {
    state = Core.createInitialState({ stageId: stageId, seed: newSeed() });
    cancelDrag();
    hoverLineId = null;
    setSpeed(1);
    ui.upgradeModal.classList.add("hidden");
    ui.gameOverModal.classList.add("hidden");
    ui.clearModal.classList.add("hidden");
    ui.stageSelect.value = stageId;
    lastRenderedPhase = null;
    showToast("目標：" + state.stage.targetShipped + "個を出荷する");
  }

  function renderUpgradeModal() {
    ui.upgradeKicker.textContent = "WEEK " + state.week + " 完了";
    ui.upgradeOptions.innerHTML = "";
    state.pendingUpgrades.forEach((opt) => {
      const btn = document.createElement("button");
      btn.className = "upgrade-btn";
      btn.innerHTML =
        '<span class="upgrade-badge">' + opt.badge + "</span>" +
        '<span class="upgrade-title">' + opt.title + "</span>" +
        '<span class="upgrade-detail">' + opt.detail + "</span>";
      btn.addEventListener("click", () => {
        const res = Core.applyUpgrade(state, opt.id);
        if (res.ok) {
          ui.upgradeModal.classList.add("hidden");
          showToast(opt.title + " を適用しました！");
          lastRenderedPhase = null;
        }
      });
      ui.upgradeOptions.appendChild(btn);
    });
    ui.upgradeModal.classList.remove("hidden");
  }

  function renderGameOverModal() {
    const label = state.gameOverReason ? state.gameOverReason.stageLabel : "工程";
    ui.gameOverReason.textContent = label + "ノードで滞留が規定時間続きました。";
    ui.goTime.textContent = "WEEK " + state.week + " · DAY " + state.day;
    ui.goShipped.textContent = String(state.shippedCount);
    ui.gameOverModal.classList.remove("hidden");
  }

  function renderClearModal() {
    const sec = Math.round(state.elapsedSeconds);
    ui.clearTime.textContent = Math.floor(sec / 60) + "分" + String(sec % 60).padStart(2, "0") + "秒";
    ui.clearShipped.textContent = String(state.shippedCount);
    const idx = Core.STAGES.findIndex((s) => s.id === stageId);
    ui.btnNext.textContent = idx + 1 < Core.STAGES.length ? "次のステージへ" : "もう一度遊ぶ";
    ui.clearModal.classList.remove("hidden");
  }

  function goNextStage() {
    const idx = Core.STAGES.findIndex((s) => s.id === stageId);
    if (idx + 1 < Core.STAGES.length) stageId = Core.STAGES[idx + 1].id;
    resetGame();
  }

  function updateHud() {
    ui.clock.textContent = "WEEK " + state.week + " · DAY " + state.day;
    ui.shipped.textContent = state.shippedCount + " / " + state.stage.targetShipped;
    ui.stock.textContent = String(state.conveyorStock);
    ui.lines.textContent = state.connections.length + " / " + state.maxConnections;

    if (state.phase !== lastRenderedPhase) {
      lastRenderedPhase = state.phase;
      if (state.phase !== "PLAYING") cancelDrag();
      if (state.phase === "UPGRADE") {
        renderUpgradeModal();
      } else if (state.phase === "GAMEOVER") {
        renderGameOverModal();
      } else if (state.phase === "CLEAR") {
        renderClearModal();
      }
    }
  }

  function drawGridAndHeaders() {
    ctx.save();
    ctx.strokeStyle = "rgba(34, 38, 42, 0.05)";
    ctx.lineWidth = 1;
    for (let x = 0; x <= Core.WORLD_WIDTH; x += 60) {
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, Core.WORLD_HEIGHT);
      ctx.stroke();
    }
    for (let y = 0; y <= Core.WORLD_HEIGHT; y += 60) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(Core.WORLD_WIDTH, y);
      ctx.stroke();
    }

    const columns = [
      { x: 170, title: "仕入れ", sub: "SUPPLY" },
      { x: 460, title: "生産", sub: "PROCESS" },
      { x: 755, title: "梱包", sub: "PACKING" },
      { x: 1030, title: "出荷", sub: "SHIPPING" },
    ];
    ctx.textAlign = "center";
    columns.forEach((col) => {
      ctx.fillStyle = "rgba(34, 38, 42, 0.45)";
      ctx.font = "700 13px sans-serif";
      ctx.fillText(col.title, col.x, 42);
      ctx.fillStyle = "rgba(34, 38, 42, 0.25)";
      ctx.font = "600 10px sans-serif";
      ctx.fillText(col.sub, col.x, 58);
    });
    ctx.restore();
  }

  function drawArrow(x, y, angle, color, isNext, hasBranch) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    const pulse = isNext && hasBranch ? 1 + 0.25 * Math.sin(animTime * 8) : 1;
    ctx.scale(pulse, pulse);

    ctx.beginPath();
    ctx.moveTo(8, 0);
    ctx.lineTo(-6, -6);
    ctx.lineTo(-6, 6);
    ctx.closePath();

    if (isNext && hasBranch) {
      ctx.fillStyle = "#ffffff";
      ctx.fill();
      ctx.lineWidth = 2;
      ctx.strokeStyle = color;
      ctx.stroke();
    } else {
      ctx.fillStyle = color;
      ctx.fill();
    }
    ctx.restore();
  }

  function drawConnections() {
    state.connections.forEach((conn) => {
      const fromNode = Core.getNodeById(state, conn.fromId);
      const toNode = Core.getNodeById(state, conn.toId);
      if (!fromNode || !toNode) return;

      const isHovered = hoverLineId === conn.id && !drag.active;
      ctx.save();
      ctx.lineCap = "round";
      ctx.beginPath();
      ctx.moveTo(fromNode.x, fromNode.y);
      ctx.lineTo(toNode.x, toNode.y);
      ctx.strokeStyle = isHovered ? "#eb5757" : conn.color;
      ctx.lineWidth = isHovered ? 10 : 8;
      ctx.globalAlpha = conn.draining ? 0.3 : isHovered ? 0.95 : 0.85;
      if (conn.draining) ctx.setLineDash([4, 14]);
      ctx.stroke();
      ctx.restore();

      const angle = Math.atan2(toNode.y - fromNode.y, toNode.x - fromNode.x);
      const arrowDist = NODE_RADIUS + 20;
      const ax = fromNode.x + Math.cos(angle) * arrowDist;
      const ay = fromNode.y + Math.sin(angle) * arrowDist;
      const outgoing = Core.getOutgoingConnections(state, fromNode.id).filter((c) => !c.draining);
      if (conn.draining) return;
      const nextConnId = Core.getNextDispatchConnectionId(state, fromNode.id);
      drawArrow(ax, ay, angle, conn.color, conn.id === nextConnId, outgoing.length >= 2);
    });
  }

  function drawItemShape(x, y, kind, size) {
    ctx.save();
    ctx.translate(x, y);
    if (kind === Core.ITEM_KINDS.RAW) {
      ctx.beginPath();
      ctx.arc(0, 0, size, 0, Math.PI * 2);
      ctx.fillStyle = "#22262a";
      ctx.fill();
    } else if (kind === Core.ITEM_KINDS.PROCESSED) {
      ctx.rotate(Math.PI / 4);
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#22262a";
      ctx.lineWidth = 2;
      ctx.fillRect(-size, -size, size * 2, size * 2);
      ctx.strokeRect(-size, -size, size * 2, size * 2);
    } else {
      ctx.fillStyle = "#e5c89e";
      ctx.strokeStyle = "#22262a";
      ctx.lineWidth = 2;
      ctx.fillRect(-size, -size, size * 2, size * 2);
      ctx.strokeRect(-size, -size, size * 2, size * 2);
    }
    ctx.restore();
  }

  function drawInTransitItems() {
    state.itemsInTransit.forEach((item) => {
      const conn = state.connections.find((c) => c.id === item.connectionId);
      if (!conn) return;
      const fromNode = Core.getNodeById(state, conn.fromId);
      const toNode = Core.getNodeById(state, conn.toId);
      if (!fromNode || !toNode) return;
      const x = fromNode.x + (toNode.x - fromNode.x) * item.progress;
      const y = fromNode.y + (toNode.y - fromNode.y) * item.progress;
      drawItemShape(x, y, item.kind, 6.5);
    });
  }

  function drawNodeInventoryPips(node) {
    const items = node.inputQueue.concat(node.outputQueue);
    const maxDisplay = Math.min(items.length, 14);
    const cols = 4;
    for (let i = 0; i < maxDisplay; i += 1) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const px = node.x - 18 + col * 12;
      const py = node.y + NODE_RADIUS + 14 + row * 12;
      drawItemShape(px, py, items[i].kind, 3.8);
    }
    ctx.save();
    ctx.font = "700 10px sans-serif";
    ctx.textAlign = "center";
    const total = Core.getNodeInventoryCount(node);
    ctx.fillStyle = total >= node.maxCap ? "#d94343" : "#697077";
    ctx.fillText(total + "/" + node.maxCap, node.x, node.y - NODE_RADIUS - 10);
    ctx.restore();
  }

  function drawNode(node) {
    const isDragSource = drag.active && drag.fromId === node.id;
    let isValidTarget = false;
    if (drag.active && drag.fromId && drag.fromId !== node.id) {
      isValidTarget = Core.validateConnection(state, drag.fromId, node.id).ok;
    }

    // 過密警告の赤い円形タイマー
    if (node.overflowTimer > 0) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(node.x, node.y, NODE_RADIUS + 11, -Math.PI / 2, -Math.PI / 2 + Math.PI * 2 * node.overflowTimer);
      ctx.strokeStyle = "#d94343";
      ctx.lineWidth = 6;
      ctx.lineCap = "round";
      ctx.stroke();
      ctx.restore();
    }

    // ドラッグ先の候補ハイライト
    if (isValidTarget) {
      ctx.save();
      ctx.beginPath();
      ctx.arc(node.x, node.y, NODE_RADIUS + 9, 0, Math.PI * 2);
      ctx.strokeStyle = drag.hoverNodeId === node.id ? "#27ae60" : "rgba(39, 174, 96, 0.45)";
      ctx.lineWidth = drag.hoverNodeId === node.id ? 4 : 2.5;
      ctx.setLineDash([5, 4]);
      ctx.stroke();
      ctx.restore();
    }

    const pulseScale = 1 + Math.max(0, 1 - node.pulseAge) * 0.08;
    ctx.save();
    ctx.translate(node.x, node.y);
    ctx.scale(pulseScale, pulseScale);
    ctx.fillStyle = isDragSource ? "#e8f2ff" : "#ffffff";
    ctx.strokeStyle = node.overflowTimer > 0 ? "#d94343" : "#22262a";
    ctx.lineWidth = 4;

    if (node.type === Core.NODE_TYPES.SUPPLY) {
      ctx.beginPath();
      ctx.arc(0, 0, NODE_RADIUS, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, NODE_RADIUS * 0.42, 0, Math.PI * 2);
      ctx.lineWidth = 3;
      ctx.stroke();
    } else if (node.type === Core.NODE_TYPES.PROCESS) {
      ctx.beginPath();
      ctx.moveTo(0, -NODE_RADIUS - 3);
      ctx.lineTo(NODE_RADIUS + 3, 0);
      ctx.lineTo(0, NODE_RADIUS + 3);
      ctx.lineTo(-NODE_RADIUS - 3, 0);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.lineWidth = 2.5;
      ctx.stroke();
    } else if (node.type === Core.NODE_TYPES.PACKING) {
      ctx.beginPath();
      ctx.moveTo(0, -NODE_RADIUS - 4);
      ctx.lineTo(NODE_RADIUS + 4, NODE_RADIUS - 4);
      ctx.lineTo(-NODE_RADIUS - 4, NODE_RADIUS - 4);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.strokeRect(-7, -2, 14, 12);
    } else {
      ctx.fillRect(-NODE_RADIUS + 2, -NODE_RADIUS + 2, (NODE_RADIUS - 2) * 2, (NODE_RADIUS - 2) * 2);
      ctx.strokeRect(-NODE_RADIUS + 2, -NODE_RADIUS + 2, (NODE_RADIUS - 2) * 2, (NODE_RADIUS - 2) * 2);
      // 出荷トラック風のシンプルアイコン
      ctx.fillStyle = "#22262a";
      ctx.fillRect(-13, -7, 17, 13);
      ctx.fillRect(5, -3, 8, 9);
      ctx.beginPath();
      ctx.arc(-6, 8, 3, 0, Math.PI * 2);
      ctx.arc(8, 8, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();

    drawNodeInventoryPips(node);
  }

  function drawDragPreview() {
    if (!drag.active || !drag.fromId) return;
    const fromNode = Core.getNodeById(state, drag.fromId);
    if (!fromNode) return;

    let endX = drag.pointerX;
    let endY = drag.pointerY;
    let valid = true;
    let badgeText = "";

    if (drag.hoverNodeId && drag.hoverNodeId !== drag.fromId) {
      const target = Core.getNodeById(state, drag.hoverNodeId);
      if (target) {
        endX = target.x;
        endY = target.y;
        const check = Core.validateConnection(state, drag.fromId, target.id);
        valid = check.ok;
        badgeText = check.ok ? "必要長: " + check.cost : "接続不可";
      }
    }

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(fromNode.x, fromNode.y);
    ctx.lineTo(endX, endY);
    ctx.strokeStyle = valid ? "#2f80ed" : "#d94343";
    ctx.lineWidth = 6;
    ctx.setLineDash([10, 8]);
    ctx.stroke();
    ctx.restore();

    if (badgeText) {
      ctx.save();
      const midX = (fromNode.x + endX) / 2;
      const midY = (fromNode.y + endY) / 2 - 14;
      ctx.font = "700 12px sans-serif";
      const tw = ctx.measureText(badgeText).width + 14;
      ctx.fillStyle = valid ? "#22262a" : "#d94343";
      ctx.fillRect(midX - tw / 2, midY - 12, tw, 22);
      ctx.fillStyle = "#fff";
      ctx.textAlign = "center";
      ctx.fillText(badgeText, midX, midY + 3);
      ctx.restore();
    }
  }

  function drawPopups() {
    state.popups.forEach((p) => {
      const alpha = Math.max(0, 1 - p.age / p.ttl);
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.font = "800 15px sans-serif";
      ctx.textAlign = "center";
      ctx.fillStyle = "#27ae60";
      ctx.fillText(p.text, p.x, p.y);
      ctx.restore();
    });
  }

  function render() {
    const rect = canvas.getBoundingClientRect();
    ctx.clearRect(0, 0, rect.width, rect.height);
    ctx.fillStyle = "#f3f3ef";
    ctx.fillRect(0, 0, rect.width, rect.height);

    ctx.save();
    ctx.translate(viewTransform.offsetX, viewTransform.offsetY);
    ctx.scale(viewTransform.scale, viewTransform.scale);

    drawGridAndHeaders();
    drawConnections();
    drawDragPreview();
    drawInTransitItems();
    state.nodes.forEach(drawNode);
    drawPopups();

    ctx.restore();
  }

  function loop(now) {
    const rawDt = Math.min(0.05, Math.max(0, (now - lastTime) / 1000));
    lastTime = now;
    animTime += rawDt;

    if (state.phase === "PLAYING" && speed > 0) {
      Core.step(state, rawDt * speed);
    }
    updateHud();
    render();
    requestAnimationFrame(loop);
  }

  canvas.addEventListener("pointerdown", (e) => {
    if (state.phase !== "PLAYING") return;
    const pt = screenToWorld(e.clientX, e.clientY);

    // 右クリック or Shift+左クリックでライン撤去
    if (e.button === 2 || (e.button === 0 && e.shiftKey)) {
      const connId = findConnectionAt(pt.x, pt.y);
      if (connId) {
        const res = Core.removeConnection(state, connId);
        if (res.ok) {
          showToast(res.completed
            ? "ラインを撤去しました（残量 +" + res.removed.cost + "）"
            : "撤去中：流れ切ったら残量 +" + res.removed.cost);
        } else {
          showToast(res.reason);
        }
      }
      return;
    }

    if (e.button !== 0) return;
    const node = findNodeAt(pt.x, pt.y);
    if (!node) return;
    if (node.type === Core.NODE_TYPES.SHIPPING) {
      showToast("出荷ノードからはラインを引けません。");
      return;
    }
    drag = {
      active: true,
      fromId: node.id,
      pointerX: pt.x,
      pointerY: pt.y,
      hoverNodeId: null,
    };
    canvas.setPointerCapture(e.pointerId);
  });

  canvas.addEventListener("pointermove", (e) => {
    const pt = screenToWorld(e.clientX, e.clientY);
    if (drag.active) {
      drag.pointerX = pt.x;
      drag.pointerY = pt.y;
      const hover = findNodeAt(pt.x, pt.y);
      drag.hoverNodeId = hover ? hover.id : null;
      return;
    }
    hoverLineId = findConnectionAt(pt.x, pt.y);
  });

  canvas.addEventListener("pointerup", (e) => {
    if (!drag.active) return;
    const pt = screenToWorld(e.clientX, e.clientY);
    const target = findNodeAt(pt.x, pt.y);
    if (target && target.id !== drag.fromId) {
      const res = Core.addConnection(state, drag.fromId, target.id);
      if (!res.ok) {
        showToast(res.reason);
      } else {
        const outCount = Core.getOutgoingConnections(state, drag.fromId).length;
        if (outCount >= 2) {
          showToast("分岐しました（交互に自動分配）");
        }
      }
    }
    drag.active = false;
    drag.fromId = null;
    drag.hoverNodeId = null;
  });

  canvas.addEventListener("pointercancel", () => {
    drag.active = false;
    drag.fromId = null;
    drag.hoverNodeId = null;
  });

  canvas.addEventListener("contextmenu", (e) => {
    e.preventDefault();
  });

  window.addEventListener("keydown", (e) => {
    if (e.code === "Space" && state.phase === "PLAYING") {
      e.preventDefault();
      setSpeed(speed === 0 ? 1 : 0);
    }
  });

  window.addEventListener("resize", resizeCanvas);
  ui.btnPause.addEventListener("click", () => setSpeed(0));
  ui.btnNormal.addEventListener("click", () => setSpeed(1));
  ui.btnFast.addEventListener("click", () => setSpeed(2));
  ui.btnReset.addEventListener("click", resetGame);
  ui.btnRetry.addEventListener("click", resetGame);
  ui.btnNext.addEventListener("click", goNextStage);
  Core.STAGES.forEach((s, i) => {
    const opt = document.createElement("option");
    opt.value = s.id;
    opt.textContent = "STAGE " + (i + 1) + " " + s.name;
    ui.stageSelect.appendChild(opt);
  });
  ui.stageSelect.addEventListener("change", () => {
    stageId = ui.stageSelect.value;
    ui.stageSelect.blur();
    resetGame();
  });

  resizeCanvas();
  requestAnimationFrame(loop);
})();
