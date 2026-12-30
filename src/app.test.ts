import type { InvokeArgs } from "@tauri-apps/api/core";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { fakeCanvas } from "../tests/canvas";
import { FakeDocument, FakeElement } from "../tests/dom";
import { fire } from "../tests/events";
import { hardStageOf, itemOf, lineOf, nodeOf, snapshotOf, stageOf } from "../tests/snapshot";
import { App, type AppParts } from "./app";
import type { Records } from "./generated/Records";
import type { Snapshot } from "./generated/Snapshot";

interface Call {
  readonly command: string;
  readonly args: InvokeArgs | undefined;
}

let calls: Call[] = [];
let frames: ((now: number) => void)[] = [];
let failure: unknown;
/** `failure` で失敗させるコマンド。なければ、すべて失敗させる。 */
let failing: string | undefined;
/** `load_records` の答え。 */
let records: Records | Promise<Records> = { tutorialSeen: true, stages: {}, challenges: {} };
let keys = new EventTarget();
let page = new FakeDocument();
/** 受け口ごとの、送った数。 */
let sent = new Map<number, number>();

const supply = nodeOf({ id: "s1", x: 100, y: 100 });
const process = nodeOf({ id: "p1", kind: "PROCESS", x: 500, y: 100 });
const board = snapshotOf({
  nodes: [supply, process],
  lines: [lineOf({ id: 7, from: "s1", to: "p1" })],
});

const stages = [
  stageOf(),
  stageOf({ id: "stage-2", name: "量産ライン", targetShipped: 250 }),
  hardStageOf(),
  hardStageOf({ id: "stage-2-hard", name: "量産ライン", targetShipped: 250 }),
];

/** 最初のゲームを始めたあとに呼ばれたコマンド。やり直しは含まない。 */
function commands(): Call[] {
  const first = calls.findIndex((call) => call.command === "start_game");
  return calls.slice(first).filter((call) => call.command !== "start_game");
}

/** 始めたステージ。 */
function startedStages(): unknown[] {
  return calls
    .filter((call) => call.command === "start_game")
    .map((call) => (call.args as { stageId: string }).stageId);
}

/** 最後に始めたゲームの状態として、Rust 側から送ったことにする。`game` は、始めた順の番号。 */
function send(snapshot: Snapshot, game = -1): void {
  const started = calls.filter((call) => call.command === "start_game").at(game);
  const { onSnapshot } = started?.args as { onSnapshot: { id: number } };
  const internals = Reflect.get(window, "__TAURI_INTERNALS__") as {
    runCallback: (id: number, data: unknown) => void;
  };
  const index = sent.get(onSnapshot.id) ?? 0;
  sent.set(onSnapshot.id, index + 1);
  internals.runCallback(onSnapshot.id, { index, message: snapshot });
}

async function settled(): Promise<void> {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
}

/** 盤面を等倍で表示した、ステージを選ぶ前のアプリ。 */
async function opened() {
  const { canvas, element } = fakeCanvas(1200, 680);
  const texts = {
    stage: new FakeElement(),
    date: new FakeElement(),
    week: new FakeElement(),
    days: new FakeElement(),
    clock: new FakeElement(),
    goal: new FakeElement(),
    shipped: new FakeElement(),
    stock: new FakeElement(),
    belt: new FakeElement(),
    lines: new FakeElement(),
    paused: new FakeElement(),
  };
  const speeds = [0, 1, 2].map(() => new FakeElement("button"));
  const [notice, menu, dialog] = [new FakeElement(), new FakeElement(), new FakeElement("dialog")];
  const remove = new FakeElement("button");
  remove.hidden = true;
  const zoom = {
    out: new FakeElement("button"),
    whole: new FakeElement("button"),
    in: new FakeElement("button"),
  };
  const parts = { canvas: element, notice, menu, dialog, remove, hud: { ...texts, speeds }, zoom };
  const app = new App(parts as unknown as AppParts);
  await app.open();
  return { app, canvas, notice, menu, dialog, remove, hud: { ...texts, speeds }, zoom };
}

/** 始めた直後のアプリ。 */
async function started() {
  const { app, canvas, ...parts } = await opened();
  await app.start("stage-1", 42);
  send(board);
  const pointer = (type: string, x: number, y: number, more: object = {}) =>
    fire(canvas, type, { offsetX: x, offsetY: y, button: 0, pointerId: 1, ...more });
  return { app, canvas, ...parts, pointer };
}

/** 時刻 `now`（ミリ秒）の描画をして、描いた命令の名前を返す。 */
function drawn(canvas: { calls: { name: string }[] }, now = 0): string[] {
  canvas.calls.length = 0;
  for (const frame of frames.splice(0)) frame(now);
  return canvas.calls.map((call) => call.name);
}

beforeEach(() => {
  calls = [];
  frames = [];
  failure = undefined;
  failing = undefined;
  records = { tutorialSeen: true, stages: {}, challenges: {} };
  sent = new Map();
  keys = new EventTarget();
  page = new FakeDocument();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("document", page);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("matchMedia", () => ({ matches: false }));
  vi.stubGlobal("requestAnimationFrame", (frame: (now: number) => void) => frames.push(frame));
  vi.stubGlobal("addEventListener", keys.addEventListener.bind(keys));
  mockIPC((command, args) => {
    calls.push({ command, args });
    if (failure !== undefined && (failing ?? command) === command) {
      return Promise.reject(failure as Error);
    }
    if (command === "list_stages") return stages;
    if (command === "load_records") return records;
    return command === "connection_candidates" ? [] : null;
  });
});

afterEach(() => {
  clearMocks();
  vi.unstubAllGlobals();
});

describe("ゲームの操作", () => {
  test("始めると、ステージとシードを伝え、届いた盤面を描く", async () => {
    const { canvas } = await started();
    expect(calls.at(-1)).toMatchObject({
      command: "start_game",
      args: { stageId: "stage-1", seed: 42 },
    });
    expect(drawn(canvas)).toContain("fillText");
  });

  test("ラインをタップするとボタンが出て、押すと撤去を指示して隠れる", async () => {
    const { canvas, pointer, remove } = await started();
    const touch = { pointerType: "touch" };
    drawn(canvas);
    expect(remove.hidden).toBe(true);
    pointer("pointerdown", 300, 110, touch);
    pointer("pointerup", 300, 110, touch);
    drawn(canvas, 16);
    expect(remove.hidden).toBe(false);
    expect(commands()).toEqual([]);
    remove.click();
    drawn(canvas, 32);
    expect(remove.hidden).toBe(true);
    expect(commands()).toEqual([{ command: "remove_line", args: { lineId: 7 } }]);
  });

  test("ステージの選択を開くと、撤去のボタンを隠す", async () => {
    const { canvas, pointer, remove, menu } = await started();
    const touch = { pointerType: "touch" };
    pointer("pointerdown", 300, 110, touch);
    pointer("pointerup", 300, 110, touch);
    menu.click();
    drawn(canvas);
    expect(remove.hidden).toBe(true);
  });

  test("初回の案内を、指で操作する端末に合わせる", async () => {
    records = { tutorialSeen: false, stages: {}, challenges: {} };
    vi.stubGlobal("matchMedia", (query: string) => ({ matches: query === "(pointer: coarse)" }));
    const { dialog } = await started();
    expect(dialog.textContent).toContain("線をタップ");
  });

  test("ノードからノードへドラッグすると、接続を指示する", async () => {
    const { pointer } = await started();
    pointer("pointerdown", 100, 100);
    pointer("pointermove", 300, 100);
    pointer("pointerup", 500, 100);
    expect(commands()).toEqual([
      { command: "connection_candidates", args: { fromId: "s1" } },
      { command: "connect_nodes", args: { fromId: "s1", toId: "p1" } },
    ]);
  });

  test("ドラッグ中は、仮の線を描く", async () => {
    const { canvas, pointer } = await started();
    const idle = drawn(canvas).filter((name) => name === "stroke").length;
    pointer("pointerdown", 100, 100);
    pointer("pointermove", 300, 300);
    expect(drawn(canvas).filter((name) => name === "stroke")).toHaveLength(idle + 1);
  });

  test("ラインの上で右クリックすると、撤去を指示する", async () => {
    const { pointer } = await started();
    pointer("contextmenu", 300, 100, { button: 2 });
    expect(commands()).toEqual([{ command: "remove_line", args: { lineId: 7 } }]);
  });

  test("Space と数字のキーで、速度を伝える", async () => {
    await started();
    for (const code of ["Digit2", "Space", "Space"]) fire(keys, "keydown", { code });
    expect(commands().map((call) => call.args)).toEqual([{ speed: 2 }, { speed: 0 }, { speed: 2 }]);
  });

  test("2倍速にすると、物資の表示も2倍の速さで進める", async () => {
    const { canvas } = await started();
    const moving = (elapsedSeconds: number, progress: number) => ({
      ...board,
      elapsedSeconds,
      lines: [lineOf({ from: "s1", to: "p1", items: [itemOf({ progress })] })],
    });
    fire(keys, "keydown", { code: "Digit2" });
    send(moving(0, 0));
    drawn(canvas);
    send(moving(0.1, 0.5));
    drawn(canvas, 25);
    // ノードの間は 400px。実時間の 0.025 秒で、0.05 秒ぶん（4分の1）進む
    const places = canvas.calls.filter((call) => call.name === "translate");
    expect(places.map((call) => call.args[0])).toContain(200);
  });

  test("断られたら、理由を画面に出す", async () => {
    const { notice, pointer } = await started();
    failure = { kind: "too_many_lines" };
    pointer("contextmenu", 300, 100, { button: 2 });
    await settled();
    expect(notice.textContent).toBe("接続数が上限に達しています");
    failure = { kind: "not_playing" };
    fire(keys, "keydown", { code: "Space" });
    await settled();
    expect(notice.textContent).toBe("今は操作できません");
  });
});

describe("盤面の拡大縮小", () => {
  const wheel = { offsetX: 100, offsetY: 100, deltaX: 0, ctrlKey: true };

  test("拡大した盤面でも、見えているノードどうしをつなげる", async () => {
    const { pointer, zoom } = await started();
    zoom.in.click();
    zoom.in.click();
    expect(zoom.whole.textContent).toBe("200%");
    // 画面の中央（600, 340）を動かさずに2倍にしたあと、左上の端まで動かす
    pointer("pointerdown", 600, 600);
    pointer("pointermove", 1300, 1000);
    pointer("pointerup", 1300, 1000);
    pointer("pointerdown", 200, 200);
    pointer("pointerup", 1000, 200);
    expect(commands().at(-1)).toEqual({
      command: "connect_nodes",
      args: { fromId: "s1", toId: "p1" },
    });
  });

  test("ドラッグの途中で拡大しても、仮の線の先は、ポインタの位置のままにする", async () => {
    const { canvas, pointer } = await started();
    pointer("pointerdown", 100, 100);
    pointer("pointermove", 300, 300);
    const tip = () => {
      drawn(canvas);
      const lines = canvas.calls.filter((call) => call.name === "lineTo");
      return lines.map((call) => call.args);
    };
    expect(tip()).toContainEqual([300, 300]);
    fire(canvas, "wheel", { ...wheel, deltaY: -10 });
    // (100, 100) を動かさずに拡大したので、ポインタの指す盤面の位置は近づく
    const near = 100 + 200 / Math.exp(0.1);
    expect(tip()).toContainEqual([expect.closeTo(near), expect.closeTo(near)]);
  });

  test("キーで拡大縮小し、全体の表示に戻す", async () => {
    const { zoom } = await started();
    const shown = ["Equal", "Equal", "Digit0", "Minus", "Minus", "Digit0"].map((code) => {
      fire(keys, "keydown", { code });
      return zoom.whole.textContent;
    });
    expect(shown).toEqual(["150%", "200%", "100%", "75%", "50%", "100%"]);
  });

  test("ゲームオーバーになったら、原因のノードが見えるように、全体の表示に戻す", async () => {
    const { zoom } = await started();
    zoom.in.click();
    send({ ...board, phase: "UPGRADE", offers: [] });
    expect(zoom.whole.textContent, "週末は、そのまま").toBe("150%");
    send({ ...board, phase: "GAMEOVER", overflowedNode: "s1" });
    expect(zoom.whole.textContent).toBe("100%");
  });

  test("縮小した盤面でも、見えている位置でつなげる", async () => {
    const { pointer, zoom } = await started();
    zoom.out.click();
    zoom.out.click();
    // 半分の大きさにして、中央に置いている
    pointer("pointerdown", 350, 220);
    pointer("pointerup", 550, 220);
    expect(commands().at(-1)?.args).toEqual({ fromId: "s1", toId: "p1" });
  });

  test("別のステージを始めたら、全体の表示に戻す", async () => {
    const { app, zoom } = await started();
    zoom.in.click();
    await app.start("stage-2", 1);
    expect(zoom.whole.textContent).toBe("100%");
  });
});

describe("操作の打ち切り", () => {
  test("週末に入った瞬間に、ドラッグを取り消し、キー操作も受け付けない", async () => {
    const { pointer } = await started();
    pointer("pointerdown", 100, 100);
    send({ ...board, phase: "UPGRADE" });
    pointer("pointerup", 500, 100);
    fire(keys, "keydown", { code: "Space" });
    expect(commands().map((call) => call.command)).toEqual(["connection_candidates"]);
  });

  test("Esc で取り消したら、離しても接続しない", async () => {
    const { pointer } = await started();
    pointer("pointerdown", 100, 100);
    fire(keys, "keydown", { code: "Escape" });
    pointer("pointerup", 500, 100);
    expect(commands().map((call) => call.command)).toEqual(["connection_candidates"]);
  });

  test("やり直すと、ドラッグを打ち切り、速度を1倍速に戻す", async () => {
    const { app, pointer } = await started();
    fire(keys, "keydown", { code: "Digit2" });
    pointer("pointerdown", 100, 100);
    await app.start("stage-2");
    // 新しい盤面が届くまでは、前の盤面を操作できない
    fire(keys, "keydown", { code: "Space" });
    pointer("pointerup", 500, 100);
    pointer("pointerdown", 100, 100);
    send(board);
    pointer("pointerup", 500, 100);
    expect(commands().map((call) => call.command)).toEqual(["set_speed", "connection_candidates"]);

    fire(keys, "keydown", { code: "Space" });
    fire(keys, "keydown", { code: "Space" });
    expect(
      commands()
        .slice(2)
        .map((call) => call.args),
    ).toEqual([{ speed: 0 }, { speed: 1 }]);
  });
});

describe("ステージの選択", () => {
  test("起動するとステージを選べ、選ぶと始まって閉じる", async () => {
    const { dialog } = await opened();
    expect(dialog.open).toBe(true);
    expect(startedStages()).toEqual([]);
    dialog.press("2 量産ライン");
    expect(startedStages()).toEqual(["stage-2"]);
    await settled();
    send(board);
    expect(dialog.open).toBe(false);
  });

  test("起動すると易を示し、難に切り替えて始められる", async () => {
    const { dialog } = await opened();
    expect(dialog.textContent).not.toContain("組立");
    dialog.press("難");
    expect(dialog.textContent).toContain("組立");
    dialog.press("2 量産ライン");
    expect(startedStages()).toEqual(["stage-2-hard"]);
  });

  test("遊んでいる難易度で開き、切り替えても、ゲームに戻れる", async () => {
    const { menu, dialog } = await started();
    send({ ...board, stage: hardStageOf() });
    menu.click();
    expect(dialog.textContent).toContain("組立");
    expect(dialog.textContent).toContain("やり直す");
    dialog.press("易");
    expect(dialog.textContent).not.toContain("組立");
    expect(dialog.textContent).not.toContain("やり直す");
    dialog.press("難");
    expect(dialog.textContent).toContain("やり直す");
    dialog.press("ゲームに戻る");
    expect(dialog.open).toBe(false);
    expect(startedStages()).toHaveLength(1);
  });

  test("プレイ中に開くと止まり、戻ると元の速度に戻る", async () => {
    const { menu, dialog, hud } = await started();
    fire(keys, "keydown", { code: "Digit2" });
    menu.click();
    expect(dialog.open).toBe(true);
    expect(hud.paused.hidden).toBe(false);
    dialog.press("ゲームに戻る");
    expect(dialog.open).toBe(false);
    expect(commands().map((call) => call.args)).toEqual([{ speed: 2 }, { speed: 0 }, { speed: 2 }]);
    expect(startedStages()).toHaveLength(1);
  });

  test("プレイ中に開いて別のステージを選ぶと、1倍速で始まる", async () => {
    const { menu, dialog, hud } = await started();
    fire(keys, "keydown", { code: "Digit2" });
    menu.click();
    dialog.press("2 量産ライン");
    await settled();
    send(board);
    expect(startedStages()).toEqual(["stage-1", "stage-2"]);
    expect(dialog.open).toBe(false);
    expect(hud.speeds.map((button) => button.attributes.get("aria-pressed"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    // 始めた直後の速度は、Rust 側が1倍速にしている
    expect(commands().map((call) => call.args)).toEqual([{ speed: 2 }, { speed: 0 }]);
  });

  test("開くと、ドラッグを取り消す", async () => {
    const { menu, pointer } = await started();
    pointer("pointerdown", 100, 100);
    menu.click();
    pointer("pointerup", 500, 100);
    expect(commands().map((call) => call.command)).not.toContain("connect_nodes");
  });

  test("プレイ中でなければ、開かない", async () => {
    const { app, menu, dialog } = await started();
    await app.start("stage-1");
    menu.click();
    expect(dialog.open).toBe(false);
    expect(commands()).toEqual([]);
  });

  test("カイゼンの答えを待つ間は、開かない", async () => {
    const { menu, dialog } = await started();
    send(weekend);
    dialog.press("高速コンベア");
    menu.click();
    expect(dialog.open).toBe(false);
    expect(commands().map((call) => call.command)).toEqual(["choose_upgrade"]);
  });

  test("プレイ中に選んだステージを始められなくても、選び直せる", async () => {
    const { menu, dialog } = await started();
    menu.click();
    failure = { kind: "unknown_stage" };
    dialog.press("2 量産ライン");
    await settled();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("町工場");
  });

  test("別のステージを始められなければ、止めていた前のゲームに戻り、続けられる", async () => {
    const { menu, dialog, hud, notice, canvas, pointer } = await started();
    fire(keys, "keydown", { code: "Digit2" });
    menu.click();
    failure = { kind: "unknown_stage" };
    failing = "start_game";
    dialog.press("2 量産ライン");
    await settled();
    expect(notice.textContent).toBe("ステージが見つかりません");
    const pressed = () => hud.speeds.map((button) => button.attributes.get("aria-pressed"));
    expect(pressed()).toEqual(["true", "false", "false"]);
    expect(drawn(canvas)).toContain("fillText");

    dialog.press("ゲームに戻る");
    expect(dialog.open).toBe(false);
    expect(pressed()).toEqual(["false", "false", "true"]);
    expect(commands().map((call) => call.args)).toEqual([{ speed: 2 }, { speed: 0 }, { speed: 2 }]);
    // 止まっていたゲームからは、続けるまで何も届かない。届く前から操作できる
    pointer("contextmenu", 300, 100, { button: 2 });
    expect(commands().at(-1)?.command).toBe("remove_line");
    menu.click();
    expect(dialog.open).toBe(true);
    dialog.press("ゲームに戻る");

    send({ ...board, shippedCount: 9 }, 0);
    expect(hud.shipped.textContent).toBe("9 / 100");
    expect(dialog.open).toBe(false);
  });

  test("始めるのを待つ間に前のゲームが終わっていたら、始められなくても、その結果を示す", async () => {
    const { menu, dialog, notice } = await started();
    menu.click();
    failure = { kind: "unknown_stage" };
    failing = "start_game";
    dialog.press("2 量産ライン");
    send({ ...board, phase: "GAMEOVER", overflowedNode: "p1" }, 0);
    expect(dialog.open).toBe(false);
    await settled();
    expect(notice.textContent).toBe("ステージが見つかりません");
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("工程がパンクしました");
    expect(dialog.textContent).not.toContain("ゲームに戻る");
  });

  test("止める直前に週末に入っていたら、カイゼンの選択に替え、速度を戻す", async () => {
    const { menu, dialog } = await started();
    menu.click();
    send(weekend);
    expect(dialog.textContent).toContain("週末カイゼン");
    expect(commands().map((call) => call.args)).toEqual([{ speed: 0 }, { speed: 1 }]);
  });

  test("起動時にステージを読めなければ、理由を出し、もう一度読める", async () => {
    failure = new Error("つながらない");
    failing = "list_stages";
    const { dialog } = await opened();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("ステージを読み込めません");

    // まだ読めなければ、開き直す
    dialog.press("もう一度");
    expect(dialog.open).toBe(false);
    await settled();
    expect(dialog.open).toBe(true);

    failure = undefined;
    dialog.press("もう一度");
    await settled();
    dialog.press("1 町工場");
    await settled();
    expect(startedStages()).toEqual(["stage-1"]);
  });

  test("起動時に記録を読めなくても、理由を出し、ステージは選べる", async () => {
    failure = { kind: "save_failed" };
    failing = "load_records";
    const { dialog, notice } = await opened();
    await settled();
    expect(notice.textContent).toBe("記録を保存できませんでした");
    expect(dialog.textContent).toContain("1 町工場");
  });

  test("始められなければ、理由を出し、もう一度選べる", async () => {
    const { dialog, notice } = await opened();
    failure = { kind: "unknown_stage" };
    dialog.press("1 町工場");
    await settled();
    expect(notice.textContent).toBe("ステージが見つかりません");
    expect(dialog.open).toBe(true);
  });
});

const weekend: Snapshot = {
  ...board,
  phase: "UPGRADE",
  offers: [
    { id: "conveyor_stock", stock: 15 },
    { id: "express_belt", factor: 1.2, cost: 0.85 },
  ],
};

describe("週末カイゼン", () => {
  test("週末に入ると開き、選ぶと次の週へ進む", async () => {
    const { dialog } = await started();
    send(weekend);
    expect(dialog.open).toBe(true);
    dialog.press("高速コンベア");
    expect(commands()).toEqual([
      { command: "choose_upgrade", args: { upgradeId: "express_belt" } },
    ]);
    send({ ...board, week: 2 });
    await settled();
    expect(dialog.open).toBe(false);
  });

  test("続けて押しても、1回だけ選ぶ", async () => {
    const { dialog } = await started();
    send(weekend);
    expect(dialog.open).toBe(true);
    // 答えが届く前に閉じて、2回目を押せないようにする
    dialog.press("高速コンベア");
    expect(dialog.open).toBe(false);
  });

  test("断られたら、理由を出し、選び直せる", async () => {
    const { dialog, notice } = await started();
    send(weekend);
    failure = { kind: "not_offered" };
    dialog.press("高速コンベア");
    await settled();
    expect(notice.textContent).toBe("そのカイゼンは選べません");
    expect(dialog.open).toBe(true);
  });

  test("開いている間に届いた盤面で、内容を組み直さない", async () => {
    const { dialog } = await started();
    send(weekend);
    const [before] = dialog.all("button");
    expect(before).toBeDefined();
    send({ ...weekend, conveyorStock: 1 });
    expect(dialog.all("button")[0]).toBe(before);
  });
});

describe("クリアとゲームオーバー", () => {
  test("クリアすると開き、次のステージへ進める", async () => {
    const { dialog } = await started();
    send({ ...board, phase: "CLEAR", shippedCount: 100, elapsedSeconds: 176 });
    await settled();
    expect(dialog.textContent).toContain("2分56秒");
    dialog.press("次のステージへ");
    expect(startedStages()).toEqual(["stage-1", "stage-2"]);
  });

  /** 2つのステージの、最短のクリアタイム。 */
  const recordsOf = (first: number, second: number): Records => ({
    tutorialSeen: true,
    stages: {
      "stage-1": { clearCount: 4, bestTimeSeconds: first },
      "stage-2": { clearCount: 1, bestTimeSeconds: second },
    },
    challenges: {},
  });

  test("続けて更新しても、直前の記録と比べる", async () => {
    records = recordsOf(200, 90);
    const { app, dialog } = await started();
    for (const [best, label] of [
      [180, "自己ベスト更新3分00秒"],
      [180, "自己ベスト3分00秒"],
      [150, "自己ベスト更新2分30秒"],
    ] as const) {
      records = recordsOf(best, 90);
      send({ ...board, phase: "CLEAR", elapsedSeconds: best });
      await settled();
      expect(dialog.textContent).toContain(label);
      await app.start("stage-1");
      send(board);
    }
  });

  test("クリアしたら記録を読み、今のステージの自己ベストを示す", async () => {
    records = recordsOf(150, 90);
    const { dialog } = await started();
    send({ ...board, phase: "CLEAR", elapsedSeconds: 176 });
    await settled();
    expect(commands()).toEqual([{ command: "load_records", args: {} }]);
    expect(dialog.textContent).toContain("自己ベスト2分30秒");
  });

  test("クリアの画面から始められなければ、同じ内容で開き直す", async () => {
    records = recordsOf(150, 90);
    const { dialog } = await started();
    send({ ...board, phase: "CLEAR", elapsedSeconds: 176 });
    await settled();
    failure = { kind: "unknown_stage" };
    failing = "start_game";
    dialog.press("次のステージへ");
    expect(dialog.open).toBe(false);
    await settled();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("自己ベスト2分30秒");
  });

  test("記録を残せなくても、理由をクリアの画面の中で知らせる", async () => {
    const { dialog, notice } = await started();
    failure = { kind: "save_failed" };
    send({ ...board, phase: "CLEAR", elapsedSeconds: 176 });
    await settled();
    expect(notice.textContent).toBe("記録を保存できませんでした");
    expect(notice.parent).toBe(dialog);
    expect(dialog.textContent).toContain("2分56秒");
    expect(dialog.textContent).not.toContain("自己ベスト");
  });

  test("記録を待つ間に別のゲームが始まったら、クリアの画面は出さない", async () => {
    const { app, dialog } = await started();
    let answer: (loaded: Records) => void = () => undefined;
    records = new Promise((resolve) => (answer = resolve));
    send({ ...board, phase: "CLEAR" });
    await app.start("stage-2");
    send(board);
    answer({ tutorialSeen: true, stages: {}, challenges: {} });
    await settled();
    expect(dialog.open).toBe(false);
  });

  test("ゲームオーバーになると開き、同じステージをもう一度遊べる", async () => {
    const { dialog } = await started();
    send({ ...board, phase: "GAMEOVER", overflowedNode: "p1" });
    expect(dialog.textContent).toContain("生産");
    dialog.press("もう一度");
    expect(startedStages()).toEqual(["stage-1", "stage-1"]);
  });

  test("続けて同じ結果になっても、また開く", async () => {
    const { dialog } = await started();
    for (let i = 0; i < 2; i += 1) {
      send({ ...board, phase: "GAMEOVER", overflowedNode: "p1" });
      expect(dialog.open).toBe(true);
      dialog.press("もう一度");
      await settled();
      send(board);
      expect(dialog.open).toBe(false);
    }
  });

  test("結果からステージを選べる。終わったゲームには戻れない", async () => {
    const { dialog } = await started();
    send({ ...board, phase: "CLEAR" });
    await settled();
    dialog.press("ステージを選ぶ");
    expect(dialog.textContent).toContain("2 量産ライン");
    expect(dialog.textContent).not.toContain("ゲームに戻る");
    dialog.press("難");
    expect(dialog.textContent).not.toContain("ゲームに戻る");
  });

  test("難の結果からは、難のステージを選ぶ画面に進む", async () => {
    const { dialog } = await started();
    send({ ...board, stage: hardStageOf(), phase: "GAMEOVER", overflowedNode: "p1" });
    expect(dialog.textContent).toContain("町工場（難）");
    dialog.press("ステージを選ぶ");
    dialog.press("1 町工場");
    expect(startedStages()).toEqual(["stage-1", "stage-1-hard"]);
  });
});

describe("限界に挑戦", () => {
  const cleared = { ...board, phase: "CLEAR", shippedCount: 100, elapsedSeconds: 176 } as const;
  const playing = { ...board, challenging: true, shippedCount: 101 };
  const burst = { ...playing, phase: "GAMEOVER", overflowedNode: "p1", shippedCount: 312 } as const;
  const recordsOf = (shipped: number): Records => ({
    tutorialSeen: true,
    stages: { "stage-1": { clearCount: 1, bestTimeSeconds: 176 } },
    challenges: { "stage-1": shipped, "stage-2": 999 },
  });

  /** クリアの画面を開いたアプリ。 */
  async function finished() {
    const parts = await started();
    send(cleared);
    await settled();
    calls = calls.filter((call) => call.command === "start_game");
    return parts;
  }

  test("クリアの画面から、同じゲームのまま始められる", async () => {
    const { dialog, hud } = await finished();
    dialog.press("このまま限界に挑戦");
    expect(dialog.open).toBe(false);
    expect(commands()).toEqual([{ command: "start_challenge", args: {} }]);
    send(playing);
    expect(dialog.open).toBe(false);
    expect(hud.shipped.textContent).toBe("101個");
    expect(startedStages()).toEqual(["stage-1"]);
  });

  test("始められなければ、理由を知らせ、クリアの画面を開き直す", async () => {
    const { dialog, notice } = await finished();
    failure = { kind: "not_cleared" };
    failing = "start_challenge";
    dialog.press("このまま限界に挑戦");
    await settled();
    expect(dialog.open).toBe(true);
    expect(dialog.textContent).toContain("このまま限界に挑戦");
    expect(notice.textContent).toBe("クリアしたあとにだけ挑戦できます");
  });

  test("パンクしたら記録を読み、今のステージの最多出荷数を示す", async () => {
    records = recordsOf(250);
    const { dialog } = await finished();
    dialog.press("このまま限界に挑戦");
    send(playing);
    records = recordsOf(312);
    send(burst);
    await settled();
    expect(commands().at(-1)).toEqual({ command: "load_records", args: {} });
    expect(dialog.textContent).toContain("最多出荷数更新312個");
  });

  test("記録を読めなくても、結果を示す", async () => {
    const { dialog, notice } = await finished();
    dialog.press("このまま限界に挑戦");
    send(playing);
    failure = { kind: "save_failed" };
    send(burst);
    await settled();
    expect(notice.textContent).toBe("記録を保存できませんでした");
    expect(dialog.textContent).toContain("出荷数312個");
    expect(dialog.textContent).not.toContain("最多出荷数");
  });

  test("記録を待つ間に別のゲームが始まったら、結果の画面は出さない", async () => {
    const { app, dialog } = await finished();
    dialog.press("このまま限界に挑戦");
    send(playing);
    let answer: (loaded: Records) => void = () => undefined;
    records = new Promise((resolve) => (answer = resolve));
    send(burst);
    await app.start("stage-2");
    send(board);
    answer(recordsOf(312));
    await settled();
    expect(dialog.open).toBe(false);
  });
});

describe("HUD", () => {
  test("届いた盤面の値を示す", async () => {
    const { hud } = await started();
    send({ ...board, shippedCount: 3 });
    expect(hud.stage.textContent).toBe("町工場（易）");
    expect(hud.shipped.textContent).toBe("3 / 100");
  });

  test("ボタンでも速度を変えられ、キーで変えた速度も示す", async () => {
    const { hud } = await started();
    const pressed = () => hud.speeds.map((button) => button.attributes.get("aria-pressed"));
    hud.speeds[2]?.click();
    expect(commands()).toEqual([{ command: "set_speed", args: { speed: 2 } }]);
    expect(pressed()).toEqual(["false", "false", "true"]);
    fire(keys, "keydown", { code: "Space" });
    expect(pressed()).toEqual(["true", "false", "false"]);
  });

  test("一時停止を断られたら、実際の速度の表示に戻す", async () => {
    const { hud, notice } = await started();
    failure = { kind: "not_playing" };
    failing = "set_speed";
    fire(keys, "keydown", { code: "Space" });
    expect(hud.paused.hidden).toBe(false);
    await settled();
    expect(hud.paused.hidden).toBe(true);
    expect(hud.speeds.map((button) => button.attributes.get("aria-pressed"))).toEqual([
      "false",
      "true",
      "false",
    ]);
    expect(notice.textContent).toBe("今は操作できません");
  });

  test("メニューを開くときに止められなければ、進むゲームを隠さないように閉じ、理由を出す", async () => {
    const { menu, dialog, notice } = await started();
    failure = { kind: "not_playing" };
    failing = "set_speed";
    menu.click();
    expect(dialog.open).toBe(true);
    await settled();
    expect(dialog.open).toBe(false);
    expect(notice.textContent).toBe("今は操作できません");
    // 止められるようになれば、また開ける
    failure = undefined;
    menu.click();
    await settled();
    expect(dialog.open).toBe(true);
  });

  test("止まったまま再開できなければ、開いた画面は閉じず、止まっていると示す", async () => {
    const { menu, dialog, hud } = await started();
    menu.click();
    await settled();
    failure = { kind: "not_playing" };
    failing = "set_speed";
    dialog.press("ゲームに戻る");
    menu.click();
    await settled();
    expect(dialog.open).toBe(true);
    expect(hud.paused.hidden).toBe(false);
  });

  test("画面が出ている間は、キーで速度を変えない", async () => {
    const { menu } = await started();
    menu.click();
    const event = fire(keys, "keydown", { code: "Space" });
    // ボタンを Space で押せるように、横取りもしない
    expect(event.defaultPrevented).toBe(false);
    expect(commands().map((call) => call.args)).toEqual([{ speed: 0 }]);
  });
});

describe("初回の案内", () => {
  const speeds = () =>
    commands()
      .filter((call) => call.command === "set_speed")
      .map((call) => call.args);
  const marks = () => commands().filter((call) => call.command === "mark_tutorial_seen");

  beforeEach(() => {
    records = { tutorialSeen: false, stages: {}, challenges: {} };
  });

  test("初めて始めると、止めて案内を出し、閉じると始まって、見たことを残す", async () => {
    const { dialog } = await started();
    expect(dialog.textContent).toContain("遊び方");
    expect(dialog.textContent).toContain("仕入れ → 生産 → 梱包 → 出荷");
    expect(speeds()).toEqual([{ speed: 0 }]);
    expect(marks()).toEqual([]);
    dialog.press("はじめる");
    expect(dialog.open).toBe(false);
    expect(speeds()).toEqual([{ speed: 0 }, { speed: 1 }]);
    expect(marks()).toHaveLength(1);
  });

  test("見たことがあれば、出さない", async () => {
    records = { tutorialSeen: true, stages: {}, challenges: {} };
    const { dialog } = await started();
    expect(dialog.open).toBe(false);
    expect(commands()).toEqual([]);
  });

  test("見たあとは、やり直しても、メニューから戻っても、出さず、残し直さない", async () => {
    const { app, menu, dialog } = await started();
    dialog.press("はじめる");
    await app.start("stage-2");
    send(board);
    expect(dialog.open).toBe(false);
    menu.click();
    dialog.press("ゲームに戻る");
    expect(marks()).toHaveLength(1);
  });

  test("見たことを残せなくても、理由を出して始め、また出したりしない", async () => {
    const { app, dialog, notice } = await started();
    failure = { kind: "save_failed" };
    failing = "mark_tutorial_seen";
    dialog.press("はじめる");
    await settled();
    expect(notice.textContent).toBe("記録を保存できませんでした");
    expect(dialog.open).toBe(false);
    failure = undefined;
    await app.start("stage-1");
    send(board);
    expect(dialog.open).toBe(false);
  });

  test("止める直前に週末に入っていたら、カイゼンの選択に替える", async () => {
    const { dialog } = await started();
    send(weekend);
    expect(dialog.textContent).toContain("週末カイゼン");
    expect(dialog.textContent).not.toContain("遊び方");
  });

  test("止められなければ、案内を閉じ、次に始めたときに出し直す", async () => {
    failure = { kind: "not_playing" };
    failing = "set_speed";
    const { app, dialog } = await started();
    expect(dialog.textContent).toContain("遊び方");
    await settled();
    expect(dialog.open).toBe(false);
    expect(marks()).toEqual([]);
    failure = undefined;
    await app.start("stage-1");
    send(board);
    await settled();
    expect(dialog.open).toBe(true);
  });

  test("記録を読めず、見たか分からなければ、出さない", async () => {
    failure = { kind: "read_failed" };
    failing = "load_records";
    const { app, dialog, notice } = await opened();
    expect(notice.textContent).toContain("記録を読めませんでした");
    failure = undefined;
    await app.start("stage-1");
    send(board);
    expect(dialog.open).toBe(false);
  });
});

describe("画面が見えないとき", () => {
  const speeds = () => commands().map((call) => call.args);

  test("見えなくなったら止め、見えるようになっても、再開するまで止めておく", async () => {
    const { hud } = await started();
    fire(keys, "keydown", { code: "Digit2" });
    page.turn(true);
    expect(speeds()).toEqual([{ speed: 2 }, { speed: 0 }]);
    page.turn(false);
    expect(speeds()).toHaveLength(2);
    expect(hud.paused.hidden).toBe(false);
    fire(keys, "keydown", { code: "Space" });
    expect(speeds().at(-1)).toEqual({ speed: 2 });
  });

  test("見えるようになっただけでは、止めない", async () => {
    await started();
    page.turn(false);
    expect(speeds()).toEqual([]);
  });

  test("一時停止中なら、何もしない", async () => {
    await started();
    fire(keys, "keydown", { code: "Space" });
    page.turn(true);
    expect(speeds()).toEqual([{ speed: 0 }]);
  });

  test("メニューを開いている間に見えなくなっても、戻ると元の速度で続ける", async () => {
    const { menu, dialog } = await started();
    fire(keys, "keydown", { code: "Digit2" });
    menu.click();
    page.turn(true);
    page.turn(false);
    dialog.press("ゲームに戻る");
    expect(speeds()).toEqual([{ speed: 2 }, { speed: 0 }, { speed: 2 }]);
  });

  test("始める前と、結果が出たあとは、何もしない", async () => {
    await opened();
    page.turn(true);
    expect(calls.map((call) => call.command)).not.toContain("set_speed");
    page.turn(false);
    await started();
    send({ ...board, phase: "GAMEOVER", overflowedNode: "p1" });
    page.turn(true);
    expect(speeds()).toEqual([]);
  });

  test("見えない間に次の週が始まったら、止めておく", async () => {
    const { dialog } = await started();
    send(weekend);
    dialog.press("高速コンベア");
    page.turn(true);
    expect(commands()).toHaveLength(1);
    send({ ...board, week: 2 });
    expect(commands().at(-1)).toEqual({ command: "set_speed", args: { speed: 0 } });
  });
});
