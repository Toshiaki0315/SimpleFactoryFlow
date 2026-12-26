import type { InvokeArgs } from "@tauri-apps/api/core";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { fakeCanvas } from "../tests/canvas";
import { fire } from "../tests/events";
import { itemOf, lineOf, nodeOf, snapshotOf } from "../tests/snapshot";
import { App } from "./app";
import type { Snapshot } from "./generated/Snapshot";

interface Call {
  readonly command: string;
  readonly args: InvokeArgs | undefined;
}

let calls: Call[] = [];
let frames: ((now: number) => void)[] = [];
let failure: unknown;
let keys = new EventTarget();
/** 受け口ごとの、送った数。 */
let sent = new Map<number, number>();

const supply = nodeOf({ id: "s1", x: 100, y: 100 });
const process = nodeOf({ id: "p1", kind: "PROCESS", x: 500, y: 100 });
const board = snapshotOf({
  nodes: [supply, process],
  lines: [lineOf({ id: 7, from: "s1", to: "p1" })],
});

/** `start_game` 以外に呼ばれたコマンド。 */
function commands(): Call[] {
  return calls.filter((call) => call.command !== "start_game");
}

/** 最後に始めたゲームの状態として、Rust 側から送ったことにする。 */
function send(snapshot: Snapshot): void {
  const started = calls.filter((call) => call.command === "start_game").at(-1);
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

/** 盤面を等倍で表示した、始めた直後のアプリ。 */
async function started() {
  const { canvas, element } = fakeCanvas(1200, 680);
  const notice = { textContent: "" };
  const app = new App(element, notice as HTMLElement);
  await app.start("stage-1", 42);
  send(board);
  const pointer = (type: string, x: number, y: number, more: object = {}) =>
    fire(canvas, type, { offsetX: x, offsetY: y, button: 0, pointerId: 1, ...more });
  return { app, canvas, notice, pointer };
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
  sent = new Map();
  keys = new EventTarget();
  vi.stubGlobal("window", globalThis);
  vi.stubGlobal("devicePixelRatio", 1);
  vi.stubGlobal("requestAnimationFrame", (frame: (now: number) => void) => frames.push(frame));
  vi.stubGlobal("addEventListener", keys.addEventListener.bind(keys));
  mockIPC((command, args) => {
    calls.push({ command, args });
    if (failure !== undefined && command !== "start_game") return Promise.reject(failure as Error);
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
    expect(calls[0]).toMatchObject({
      command: "start_game",
      args: { stageId: "stage-1", seed: 42 },
    });
    expect(drawn(canvas)).toContain("fillText");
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
