import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { type Call, fakeCanvas } from "../../tests/canvas";
import { itemOf, lineOf, nodeOf, snapshotOf } from "../../tests/snapshot";
import type { Snapshot } from "../generated/Snapshot";
import { BoardScreen } from "./screen";

/** 「視差効果を減らす」の設定。 */
let motion = { matches: false };

/** 予約された描画。 */
let frames: ((now: number) => void)[] = [];

/** 次の描画の時刻（ミリ秒）になったことにする。 */
function nextFrame(now: number): void {
  for (const frame of frames.splice(0)) frame(now);
}

/** 搬送中の物資（最初に描く白い縁取り）を置いた x 座標。 */
function itemX(calls: Call[]): unknown {
  const beforeItem = calls.slice(
    0,
    calls.findIndex((call) => call.name === "stroke" && call.style.strokeStyle === "#ffffff"),
  );
  return beforeItem.filter((call) => call.name === "translate").at(-1)?.args[0];
}

const nodes = [nodeOf({ id: "n1", x: 0 }), nodeOf({ id: "n2", x: 1000 })];

function movingAt(elapsedSeconds: number, progress: number): Snapshot {
  return snapshotOf({ elapsedSeconds, nodes, lines: [lineOf({ items: [itemOf({ progress })] })] });
}

beforeEach(() => {
  frames = [];
  motion = { matches: false };
  vi.stubGlobal("devicePixelRatio", 2);
  vi.stubGlobal("matchMedia", (query: string) =>
    query === "(prefers-reduced-motion: reduce)" ? motion : { matches: false },
  );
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

describe("操作との橋渡し", () => {
  test("Canvas の左上からの位置を、盤面の座標に直す", () => {
    const { element } = fakeCanvas(600, 386);
    const screen = new BoardScreen(element);
    expect(screen.locate({ x: 100, y: 50 })).toBeUndefined();
    screen.show(snapshotOf());
    expect(screen.locate({ x: 100, y: 73 })).toEqual({ x: 200, y: 100 });
  });

  test("拡大したら、描く位置と、指した位置の計算を、一緒に変える", () => {
    const { element, calls } = fakeCanvas(1200, 680);
    const screen = new BoardScreen(element);
    screen.show(snapshotOf());
    screen.zoomBy(2, { x: 300, y: 170 });
    expect(screen.locate({ x: 300, y: 170 })).toEqual({ x: 300, y: 170 });
    expect(screen.locate({ x: 500, y: 170 })).toEqual({ x: 400, y: 170 });
    screen.pan({ x: -100, y: 0 });
    expect(screen.locate({ x: 200, y: 170 })).toEqual({ x: 300, y: 170 });
    nextFrame(0);
    // 画素の密度は 2
    expect(calls.filter((call) => call.name === "setTransform").at(-1)?.args).toEqual([
      4, 0, 0, 4, -800, -340,
    ]);
  });

  test("1段ずつの拡大は、画面の中央を動かさない", () => {
    const { element } = fakeCanvas(1200, 680);
    const screen = new BoardScreen(element);
    screen.show(snapshotOf());
    screen.step(1);
    screen.step(1);
    expect(screen.locate({ x: 600, y: 340 })).toEqual({ x: 600, y: 340 });
    expect(screen.locate({ x: 0, y: 0 })).toEqual({ x: 300, y: 170 });
    screen.step(-1);
    expect(screen.locate({ x: 600, y: 340 })).toEqual({ x: 600, y: 340 });
  });

  test("倍率や位置が変わるたびに伝え、やり直すと全体の表示に戻す", () => {
    const { element } = fakeCanvas(1200, 680);
    const screen = new BoardScreen(element);
    const zooms: number[] = [];
    screen.moved = (zoom) => zooms.push(zoom);
    screen.zoomBy(2, { x: 0, y: 0 });
    expect(zooms, "まだ盤面がない").toEqual([]);
    screen.show(snapshotOf());
    screen.zoomBy(2, { x: 0, y: 0 });
    screen.pan({ x: -10, y: 0 });
    screen.step(-1);
    screen.showAll();
    screen.zoomBy(0.5, { x: 0, y: 0 });
    screen.reset();
    expect(zooms).toEqual([2, 2, 1.5, 1, 0.5, 1]);
    screen.show(snapshotOf());
    expect(screen.locate({ x: 1200, y: 680 })).toEqual({ x: 1200, y: 680 });
  });

  test("操作の途中の様子を、描画のたびに読んで反映する", () => {
    const { element, calls } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.show(snapshotOf({ nodes }));
    nextFrame(0);
    const idle = calls.splice(0).length;
    screen.overlay = () => ({ pointer: { x: 9, y: 9 }, drag: { from: "n1", candidates: [] } });
    nextFrame(16);
    expect(calls.length).toBeGreaterThan(idle);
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

describe("手応え", () => {
  const shipped = (count: number) =>
    snapshotOf({ nodes: [nodeOf({ kind: "SHIPPING", shipped: count })] });

  /** 次に描いたときに、「+1」があるか。 */
  function floating(calls: Call[], now: number): boolean {
    calls.length = 0;
    nextFrame(now);
    return calls.some((call) => call.name === "fillText" && call.args[0] === "+1");
  }

  test("届いた状態が変わると出し、停止中でも実時間で消す", () => {
    const { element, calls } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.speed = 0;
    screen.show(shipped(0));
    expect(floating(calls, 1000)).toBe(false);
    screen.show(shipped(1));
    expect(floating(calls, 1016)).toBe(true);
    expect(floating(calls, 1900)).toBe(true);
    expect(floating(calls, 2100)).toBe(false);
  });

  test("集荷のトラックは、再生速度に合わせて速く去る", () => {
    const visited = (visits: number) => {
      const truck = { wait: 8, visits, brought: 0, moved: 0 };
      return snapshotOf({ nodes: [nodeOf({ kind: "SHIPPING", truck })] });
    };
    const [slow, fast] = ([1, 2] as const).map((speed) => {
      const { element, calls } = fakeCanvas(1200, 772);
      const screen = new BoardScreen(element);
      screen.speed = speed;
      screen.show(visited(0));
      nextFrame(1000);
      screen.show(visited(1));
      nextFrame(1016);
      calls.length = 0;
      nextFrame(1200);
      const moved = calls.filter(({ name }) => name === "translate");
      return Math.max(...moved.map(({ args }) => args[0] as number));
    });
    expect(fast).toBeGreaterThan(slow ?? NaN);
  });

  test("しばらく描いていなくても、見せ始めから見せる", () => {
    const { element, calls } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.show(shipped(0));
    nextFrame(1000);
    screen.show(shipped(1));
    expect(floating(calls, 9000)).toBe(true);
  });

  test("やり直したら、前のゲームの表示も比較も引き継がない", () => {
    const { element, calls } = fakeCanvas(1200, 772);
    const screen = new BoardScreen(element);
    screen.show(shipped(0));
    nextFrame(1000);
    screen.show(shipped(1));
    expect(floating(calls, 1008)).toBe(true);
    screen.reset();
    screen.show(shipped(2));
    expect(floating(calls, 1016)).toBe(false);
  });
});

test("ベルトの桟を物資に合わせて流し、「視差効果を減らす」の間は止める", () => {
  const { element, calls } = fakeCanvas(1200, 772);
  const screen = new BoardScreen(element);
  for (const seconds of [0, 0.1]) screen.show(movingAt(seconds, seconds / 10));
  /** 次に描いたときの、桟のずれ。 */
  const offset = (now: number) => {
    calls.length = 0;
    nextFrame(now);
    const strokes = calls.filter((call) => call.name === "stroke");
    return strokes.find((call) => call.style.lineDash.length > 0)?.style.lineDashOffset;
  };
  const start = offset(0) ?? NaN;
  // 毎秒 100px のベルトが、0.05 秒ぶん進む
  expect(offset(50)).toBeCloseTo(start - 5);
  motion.matches = true;
  expect(offset(60)).toBeCloseTo(start);
  expect(offset(70)).toBeCloseTo(start);
});

test("「視差効果を減らす」の間は点滅を止め、設定を戻すとまた点滅する", () => {
  const { element, calls } = fakeCanvas(1200, 772);
  const screen = new BoardScreen(element);
  const branches = [
    lineOf({ id: 1, to: "n2", next: true }),
    lineOf({ id: 2, to: "n3", next: false }),
  ];
  screen.show(
    snapshotOf({ nodes: [...nodes, nodeOf({ id: "n3", x: 1000, y: 500 })], lines: branches }),
  );
  /** 続けて描いたときの、強調した矢印の大きさ。 */
  const sizes = (start: number) => {
    calls.length = 0;
    for (const now of [0, 100, 200]) nextFrame(start + now);
    const scales = calls.filter((call) => call.name === "scale").map((call) => call.args[0]);
    // 工程の絵は、いつも縮めて描く
    return (scales as number[]).filter((scale) => scale > 1);
  };
  expect(new Set(sizes(0)).size).toBe(3);
  motion.matches = true;
  expect(sizes(300)).toHaveLength(3);
  expect(new Set(sizes(600)).size).toBe(1);
  motion.matches = false;
  expect(new Set(sizes(900)).size).toBe(3);
});

describe("盤面に重ねる部品", () => {
  test("盤面の位置が、今どこに写っているかを返す。盤面がなければ返さない", () => {
    const { element } = fakeCanvas(600, 340);
    const screen = new BoardScreen(element);
    expect(screen.place({ x: 300, y: 340 })).toBeUndefined();
    screen.show(snapshotOf());
    expect(screen.place({ x: 300, y: 340 })).toEqual({ x: 150, y: 170 });
    screen.zoomBy(2, { x: 150, y: 170 });
    screen.pan({ x: -20, y: 0 });
    expect(screen.place({ x: 300, y: 340 })).toEqual({ x: 130, y: 170 });
  });

  test("描くたびに知らせる", () => {
    const { element } = fakeCanvas(600, 340);
    const screen = new BoardScreen(element);
    const drawn = vi.fn();
    screen.drawn = drawn;
    nextFrame(0);
    expect(drawn).not.toHaveBeenCalled();
    screen.show(snapshotOf());
    nextFrame(16);
    nextFrame(32);
    expect(drawn).toHaveBeenCalledTimes(2);
  });
});
