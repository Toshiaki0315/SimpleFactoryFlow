import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { type Call, fakeContext } from "../../tests/canvas";
import { itemOf, lineOf, nodeOf, snapshotOf } from "../../tests/snapshot";
import type { Snapshot } from "../generated/Snapshot";
import { BoardScreen } from "./screen";

/** 予約された描画。 */
let frames: ((now: number) => void)[] = [];

/** 次の描画の時刻（ミリ秒）になったことにする。 */
function nextFrame(now: number): void {
  for (const frame of frames.splice(0)) frame(now);
}

/** 画素数を変えた回数を数える、表示の大きさが決まった Canvas。 */
function fakeCanvas(clientWidth: number, clientHeight: number) {
  const { context, calls } = fakeContext();
  const canvas = {
    clientWidth,
    clientHeight,
    resized: 0,
    pixels: { width: 300, height: 150 },
    get width() {
      return this.pixels.width;
    },
    set width(width: number) {
      this.resized += 1;
      this.pixels.width = width;
    },
    get height() {
      return this.pixels.height;
    },
    set height(height: number) {
      this.pixels.height = height;
    },
    getContext: () => context,
  };
  return { canvas, element: canvas as unknown as HTMLCanvasElement, calls };
}

/** 搬送中の物資（最初に描く円）を置いた x 座標。 */
function itemX(calls: Call[]): unknown {
  const beforeItem = calls.slice(
    0,
    calls.findIndex((call) => call.name === "arc"),
  );
  return beforeItem.filter((call) => call.name === "translate").at(-1)?.args[0];
}

const nodes = [nodeOf({ id: "n1", x: 0 }), nodeOf({ id: "n2", x: 1000 })];

function movingAt(elapsedSeconds: number, progress: number): Snapshot {
  return snapshotOf({ elapsedSeconds, nodes, lines: [lineOf({ items: [itemOf({ progress })] })] });
}

beforeEach(() => {
  frames = [];
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("requestAnimationFrame", (frame: (now: number) => void) => frames.push(frame));
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("Canvas の画素数", () => {
  test("画素の密度に合わせ、盤面を中央に収める", () => {
    const { canvas, element, calls } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.show(snapshotOf());
    nextFrame(0);
    expect(canvas.pixels).toEqual({ width: 2400, height: 1544 });
    expect(calls.filter((call) => call.name === "setTransform").at(-1)?.args).toEqual([
      2, 0, 0, 2, 0, 92,
    ]);
  });

  test("大きさや密度が変わったら合わせ、変わらなければ触らない", () => {
    const { canvas, element } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.show(snapshotOf());
    nextFrame(0);
    nextFrame(16);
    expect(canvas.resized).toBe(1);

    canvas.clientWidth = 960;
    nextFrame(32);
    expect(canvas.pixels).toEqual({ width: 1920, height: 1544 });

    // 画素の密度が違う画面へ移した
    vi.stubGlobal("devicePixelRatio", 1);
    nextFrame(48);
    expect(canvas.pixels).toEqual({ width: 960, height: 772 });
  });

  test("高さだけが変わっても合わせる", () => {
    const { canvas, element } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.show(snapshotOf());
    nextFrame(0);
    canvas.clientHeight = 640;
    nextFrame(16);
    expect(canvas.pixels).toEqual({ width: 2400, height: 1280 });
  });

  test("Canvas を使えなければ、理由を示して失敗する", () => {
    const element = { getContext: () => null } as unknown as HTMLCanvasElement;
    expect(() => new BoardScreen(element)).toThrow("Canvas");
  });
});

describe("描画の繰り返し", () => {
  test("スナップショットが届くまでは描かず、次の描画を予約し続ける", () => {
    const { element, calls } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    nextFrame(0);
    nextFrame(16);
    expect(calls).toEqual([]);
    screen.show(snapshotOf());
    nextFrame(32);
    expect(calls).not.toEqual([]);
    expect(frames).toHaveLength(1);
  });

  test("描画の間に過ぎた時間だけ、物資を進める", () => {
    const { element, calls } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.show(movingAt(0, 0));
    nextFrame(1000);
    screen.show(movingAt(0.1, 0.4));
    calls.length = 0;
    nextFrame(1050);
    expect(itemX(calls)).toBeCloseTo(200);
  });

  test("2倍速なら、同じ時間で2倍進める", () => {
    const { element, calls } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.speed = 2;
    screen.show(movingAt(0, 0));
    nextFrame(1000);
    screen.show(movingAt(0.1, 0.4));
    calls.length = 0;
    nextFrame(1025);
    expect(itemX(calls)).toBeCloseTo(200);
  });

  test("やり直したら、前のゲームの表示を引き継がず、1倍速に戻す", () => {
    const { element, calls } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.speed = 2;
    screen.show(movingAt(60, 0.9));
    nextFrame(1000);

    screen.reset();
    calls.length = 0;
    nextFrame(1008);
    expect(calls).toEqual([]);

    screen.show(movingAt(0, 0.1));
    nextFrame(1016);
    expect(itemX(calls)).toBeCloseTo(100);
    expect(screen.speed).toBe(1);
  });
});
