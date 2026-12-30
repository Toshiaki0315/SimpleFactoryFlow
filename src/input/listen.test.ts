import { beforeEach, describe, expect, test, vi } from "vitest";

import { FakeCanvas } from "../../tests/canvas";
import { fire } from "../../tests/events";
import type { Point } from "../view/board";
import type { BoardScreen } from "../view/screen";
import { listenKeys, listenPointer } from "./listen";
import type { SpeedControl } from "./speed";
import type { Wiring } from "./wiring";

const wiring = {
  dragging: false,
  press: vi.fn<Wiring["press"]>(),
  move: vi.fn<Wiring["move"]>(),
  leave: vi.fn<Wiring["leave"]>(),
  release: vi.fn<Wiring["release"]>(),
  cancel: vi.fn<Wiring["cancel"]>(),
  remove: vi.fn<Wiring["remove"]>(),
  select: vi.fn<Wiring["select"]>(),
  deselect: vi.fn<Wiring["deselect"]>(),
};
const asWiring = wiring as unknown as Wiring;

/** 盤面の表示。盤面の座標は、画面の位置の2倍とする。 */
const view = {
  locate: vi.fn<(offset: Point) => Point | undefined>(),
  zoomBy: vi.fn<BoardScreen["zoomBy"]>(),
  pan: vi.fn<BoardScreen["pan"]>(),
  step: vi.fn<BoardScreen["step"]>(),
  showAll: vi.fn<BoardScreen["showAll"]>(),
};

const at = { offsetX: 10, offsetY: 20, button: 0, pointerId: 5 };
const point = { x: 20, y: 40 };

beforeEach(() => {
  vi.resetAllMocks();
  view.locate.mockImplementation(({ x, y }) => ({ x: x * 2, y: y * 2 }));
  wiring.dragging = false;
  wiring.press.mockImplementation(() => {
    wiring.dragging = true;
    return true;
  });
});

describe("指とペンの操作", () => {
  const touch = { ...at, pointerType: "touch" };
  let canvas = new FakeCanvas(600, 340);

  beforeEach(() => {
    canvas = new FakeCanvas(600, 340);
    listenPointer(canvas as unknown as HTMLCanvasElement, view, asWiring);
    wiring.press.mockReturnValue(false);
  });

  test.each(["touch", "pen"])("ノードのない所を軽く触れると、ラインを選ぶ（%s）", (pointerType) => {
    fire(canvas, "pointerdown", { ...at, pointerType });
    fire(canvas, "pointermove", { ...at, pointerType, offsetX: 16 });
    expect(wiring.select).not.toHaveBeenCalled();
    fire(canvas, "pointerup", { ...at, pointerType });
    // 画面の上で 22px まで届く。盤面の座標は、画面の2倍
    expect(wiring.select.mock.calls).toEqual([[point, 44]]);
  });

  test("拡大しているときも、マウスより狭くはしない", () => {
    view.locate.mockImplementation(({ x, y }) => ({ x: x / 2, y: y / 2 }));
    fire(canvas, "pointerdown", touch);
    fire(canvas, "pointerup", touch);
    expect(wiring.select.mock.calls).toEqual([[{ x: 5, y: 10 }, 14]]);
  });

  test("指をすべらせたら、盤面を動かすだけで選ばない", () => {
    fire(canvas, "pointerdown", touch);
    fire(canvas, "pointermove", { ...touch, offsetX: 40 });
    fire(canvas, "pointermove", touch);
    fire(canvas, "pointerup", touch);
    expect(view.pan).toHaveBeenCalledTimes(2);
    expect(wiring.select).not.toHaveBeenCalled();
  });

  test("2本の指で触れたら選ばない", () => {
    const second = { ...touch, pointerId: 6 };
    fire(canvas, "pointerdown", touch);
    fire(canvas, "pointerdown", second);
    fire(canvas, "pointerup", touch);
    fire(canvas, "pointerup", second);
    expect(wiring.select).not.toHaveBeenCalled();
  });

  test("途中で取り上げられたら選ばない", () => {
    fire(canvas, "pointerdown", touch);
    fire(canvas, "pointercancel", touch);
    fire(canvas, "pointerup", touch);
    expect(wiring.select).not.toHaveBeenCalled();
  });

  test("ノードの上からは、マウスと同じようにつなぐ", () => {
    wiring.press.mockReturnValue(true);
    fire(canvas, "pointerdown", touch);
    fire(canvas, "pointerup", touch);
    expect(wiring.release).toHaveBeenCalledOnce();
    expect(wiring.select).not.toHaveBeenCalled();
  });

  test("長押しのメニューは出さず、撤去もしない。そのあとの右クリックは受け取る", () => {
    fire(canvas, "pointerdown", touch);
    expect(fire(canvas, "contextmenu", at).defaultPrevented).toBe(true);
    expect(wiring.remove).not.toHaveBeenCalled();
    fire(canvas, "pointerdown", { ...at, pointerType: "mouse", button: 2 });
    fire(canvas, "contextmenu", at);
    expect(wiring.remove).toHaveBeenCalledOnce();
  });

  test("マウスのクリックでは選ばず、選択を外す", () => {
    const mouse = { ...at, pointerType: "mouse" };
    fire(canvas, "pointerdown", mouse);
    fire(canvas, "pointerup", mouse);
    expect(wiring.select).not.toHaveBeenCalled();
    expect(wiring.deselect).toHaveBeenCalledOnce();
  });
});

describe("ポインタの操作", () => {
  let canvas = new FakeCanvas(600, 340);
  let refresh: () => void;

  beforeEach(() => {
    canvas = new FakeCanvas(600, 340);
    refresh = listenPointer(canvas as unknown as HTMLCanvasElement, view, asWiring);
  });

  test("左ボタンで押し、動かし、離すと、盤面の座標で伝える", () => {
    fire(canvas, "pointerdown", at);
    fire(canvas, "pointermove", { ...at, offsetX: 30 });
    fire(canvas, "pointerup", { ...at, offsetX: 50 });
    expect(wiring.press.mock.calls).toEqual([[point]]);
    expect(wiring.move.mock.calls).toEqual([[{ x: 60, y: 40 }]]);
    expect(wiring.release.mock.calls).toEqual([[{ x: 100, y: 40 }]]);
  });

  test("ドラッグが始まったら、画面の外で離しても受け取れるように捕捉する", () => {
    fire(canvas, "pointerdown", at);
    expect(canvas.captured).toEqual([5]);
    // 撤去はクリックだけで終わる
    wiring.dragging = false;
    fire(canvas, "pointerdown", { ...at, pointerId: 6, shiftKey: true });
    expect(canvas.captured).toEqual([5]);
  });

  test("ドラッグ中は、ほかのポインタの操作を受け取らない", () => {
    fire(canvas, "pointerdown", at);
    const other = { ...at, pointerId: 6 };
    for (const type of [
      "pointerdown",
      "pointermove",
      "pointerup",
      "pointercancel",
      "pointerleave",
    ]) {
      fire(canvas, type, other);
    }
    fire(canvas, "pointerdown", { ...other, shiftKey: true });
    expect(wiring.press).toHaveBeenCalledTimes(1);
    for (const call of [wiring.move, wiring.release, wiring.cancel, wiring.leave, wiring.remove]) {
      expect(call).not.toHaveBeenCalled();
    }
    // 始めたポインタは、そのまま続けられる
    fire(canvas, "pointermove", at);
    fire(canvas, "pointerup", at);
    expect(wiring.move).toHaveBeenCalledTimes(1);
    expect(wiring.release).toHaveBeenCalledTimes(1);

    // Esc などでドラッグが終わっていれば、離すのを待たずに受け取る
    wiring.dragging = false;
    fire(canvas, "pointerdown", other);
    expect(wiring.press).toHaveBeenCalledTimes(2);
  });

  test("ドラッグ中に別のボタンも押し、そのボタンを最後に離したら、取り消す", () => {
    fire(canvas, "pointerdown", at);
    // 途中で押したボタンや先に離したボタンは、pointermove としてだけ届く
    fire(canvas, "pointerup", { ...at, button: 2 });
    expect(wiring.release).not.toHaveBeenCalled();
    expect(wiring.cancel).toHaveBeenCalledTimes(1);
  });

  test("Shift を押しながらクリックすると、撤去だけをする", () => {
    fire(canvas, "pointerdown", { ...at, shiftKey: true });
    expect(wiring.remove.mock.calls).toEqual([[point]]);
    expect(wiring.press).not.toHaveBeenCalled();
  });

  test("右クリックは1回だけ撤去を伝え、標準のメニューを出さない", () => {
    fire(canvas, "pointerdown", { ...at, button: 2 });
    const menu = fire(canvas, "contextmenu", { ...at, button: 2 });
    fire(canvas, "pointerup", { ...at, button: 2 });
    expect(wiring.remove.mock.calls).toEqual([[point]]);
    expect(menu.defaultPrevented).toBe(true);
    expect(wiring.press).not.toHaveBeenCalled();
    expect(wiring.release).not.toHaveBeenCalled();
  });

  test("Control を押しながらのクリックは、右クリックとして扱う", () => {
    fire(canvas, "pointerdown", { ...at, ctrlKey: true });
    fire(canvas, "contextmenu", { ...at, ctrlKey: true });
    expect(wiring.press).not.toHaveBeenCalled();
    expect(wiring.remove.mock.calls).toEqual([[point]]);
  });

  test("中断されたら取り消し、外へ出たら指していないことを伝える", () => {
    fire(canvas, "pointercancel", at);
    expect(wiring.cancel).toHaveBeenCalledTimes(1);
    fire(canvas, "pointerleave", at);
    expect(wiring.leave).toHaveBeenCalledTimes(1);
  });

  test("盤面が届く前は、何も伝えない", () => {
    const early = new FakeCanvas(600, 340);
    view.locate.mockReturnValue(undefined);
    listenPointer(early as unknown as HTMLCanvasElement, view, asWiring);
    for (const type of ["pointerdown", "pointermove", "pointerup"]) fire(early, type, at);
    const menu = fire(early, "contextmenu", at);
    expect(menu.defaultPrevented).toBe(true);
    for (const call of [wiring.press, wiring.move, wiring.release, wiring.remove]) {
      expect(call).not.toHaveBeenCalled();
    }
  });

  describe("盤面の拡大と移動", () => {
    test("2本指のスクロールで、盤面を動かす", () => {
      const event = fire(canvas, "wheel", { ...at, deltaX: 30, deltaY: -12 });
      expect(view.pan.mock.calls).toEqual([[{ x: -30, y: 12 }]]);
      expect(view.zoomBy).not.toHaveBeenCalled();
      expect(event.defaultPrevented).toBe(true);
    });

    test.each(["ctrlKey", "metaKey"])(
      "%s を押しながらのスクロールで、指した位置を拡大縮小する",
      (key) => {
        fire(canvas, "wheel", { ...at, deltaX: 0, deltaY: -10, [key]: true });
        fire(canvas, "wheel", { ...at, deltaX: 0, deltaY: 10, [key]: true });
        const [[closer, first], [away, second]] = view.zoomBy.mock.calls as [
          [number, Point],
          [number, Point],
        ];
        expect(closer).toBeGreaterThan(1);
        expect(closer * away).toBeCloseTo(1);
        expect([first, second]).toEqual([
          { x: 10, y: 20 },
          { x: 10, y: 20 },
        ]);
        expect(view.pan).not.toHaveBeenCalled();
      },
    );

    test("マウスのホイールの大きな1目盛りでも、急に変えない", () => {
      fire(canvas, "wheel", { ...at, deltaX: 0, deltaY: -400, ctrlKey: true });
      expect(view.zoomBy.mock.calls[0]?.[0]).toBeLessThan(1.5);
    });

    test("ピンチでは、前に届いたときから開いた分だけ、指した位置を拡大する", () => {
      const pinch = (type: string, scale: number) =>
        fire(canvas, type, { scale, clientX: 100, clientY: 176 });
      for (let i = 0; i < 2; i += 1) {
        view.zoomBy.mockClear();
        expect(pinch("gesturestart", 1).defaultPrevented).toBe(true);
        expect(pinch("gesturechange", 1.5).defaultPrevented).toBe(true);
        pinch("gesturechange", 1.2);
        expect(pinch("gestureend", 1.2).defaultPrevented).toBe(true);
        expect(view.zoomBy.mock.calls).toEqual([
          [1.5, { x: 100, y: 100 }],
          [1.2 / 1.5, { x: 100, y: 100 }],
        ]);
      }
    });

    test("何もないところをドラッグすると、盤面を動かし、離すと終わる", () => {
      wiring.press.mockReturnValue(false);
      fire(canvas, "pointerdown", at);
      expect(canvas.captured).toEqual([5]);
      fire(canvas, "pointermove", { ...at, offsetX: 25 });
      fire(canvas, "pointermove", { ...at, offsetX: 25, offsetY: 60 });
      expect(view.pan.mock.calls).toEqual([[{ x: 15, y: 0 }], [{ x: 0, y: 40 }]]);
      fire(canvas, "pointermove", { ...at, offsetX: 90, pointerId: 6 });
      fire(canvas, "pointerup", at);
      fire(canvas, "pointermove", { ...at, offsetX: 90 });
      expect(view.pan).toHaveBeenCalledTimes(2);
    });

    test.each([
      ["中断された", "pointercancel", {}],
      ["別のボタンを最後に離した", "pointerup", { button: 2 }],
    ])("盤面を動かすドラッグは、%sら終わる", (_, type, more) => {
      wiring.press.mockReturnValue(false);
      fire(canvas, "pointerdown", at);
      fire(canvas, type, { ...at, ...more });
      fire(canvas, "pointermove", { ...at, offsetX: 90 });
      expect(view.pan).not.toHaveBeenCalled();
    });

    test("ノードからのドラッグと撤去では、盤面を動かさない", () => {
      fire(canvas, "pointerdown", at);
      fire(canvas, "pointermove", { ...at, offsetX: 90 });
      fire(canvas, "pointerup", at);
      wiring.dragging = false;
      fire(canvas, "pointerdown", { ...at, shiftKey: true });
      fire(canvas, "pointermove", { ...at, offsetX: 90 });
      expect(view.pan).not.toHaveBeenCalled();
    });

    test("写す範囲が変わったら、止まっているポインタの、盤面での位置を伝え直す", () => {
      refresh();
      expect(wiring.move).not.toHaveBeenCalled();
      fire(canvas, "pointermove", at);
      view.locate.mockReturnValue({ x: 7, y: 8 });
      refresh();
      expect(wiring.move).toHaveBeenLastCalledWith({ x: 7, y: 8 });
      view.locate.mockReturnValue(undefined);
      refresh();
      expect(wiring.move).toHaveBeenCalledTimes(2);
      view.locate.mockReturnValue({ x: 7, y: 8 });
      fire(canvas, "pointerleave", at);
      refresh();
      expect(wiring.move).toHaveBeenCalledTimes(2);
    });
  });
});

describe("キー操作", () => {
  const speed = { set: vi.fn<SpeedControl["set"]>(), toggle: vi.fn<SpeedControl["toggle"]>() };
  let target = new EventTarget();
  let playing = true;

  beforeEach(() => {
    target = new EventTarget();
    playing = true;
    listenKeys(target, () => playing, speed as unknown as SpeedControl, asWiring, view);
  });

  test("Space で一時停止と再開を切り替え、画面を送らない", () => {
    const event = fire(target, "keydown", { code: "Space" });
    expect(speed.toggle).toHaveBeenCalledTimes(1);
    expect(event.defaultPrevented).toBe(true);
  });

  test("Tab でボタンに焦点を移したら、Space はボタンを押すのに残し、ほかのキーは受け取る", () => {
    const button = Object.assign(new EventTarget(), {
      matches: (selector: string) => selector === "button",
    });
    listenKeys(button, () => playing, speed as unknown as SpeedControl, asWiring, view);
    fire(button, "keydown", { code: "Tab" });
    expect(fire(button, "keydown", { code: "Space" }).defaultPrevented).toBe(false);
    expect(speed.toggle).not.toHaveBeenCalled();
    fire(button, "keydown", { code: "Digit2" });
    expect(speed.set.mock.calls).toEqual([[2]]);

    // マウスで押したボタンにも焦点は残るが、続けて押す Space は一時停止に使う
    fire(button, "pointerdown", at);
    expect(fire(button, "keydown", { code: "Space" }).defaultPrevented).toBe(true);
    expect(speed.toggle).toHaveBeenCalledTimes(1);
  });

  test("Tab のあとでも、焦点がボタンになければ、Space で一時停止する", () => {
    fire(target, "keydown", { code: "Tab" });
    fire(target, "keydown", { code: "Space" });
    expect(speed.toggle).toHaveBeenCalledTimes(1);
  });

  test.each([
    ["Digit1", 1],
    ["Digit2", 2],
    ["Numpad1", 1],
    ["Numpad2", 2],
  ])("%s で %d 倍速にする", (code, expected) => {
    const event = fire(target, "keydown", { code });
    expect(speed.set.mock.calls).toEqual([[expected]]);
    expect(event.defaultPrevented).toBe(true);
  });

  test.each([
    ["Equal", "=", 1],
    ["NumpadAdd", "+", 1],
    // JIS 配列では、「+」が「;」のキーにある
    ["Semicolon", "+", 1],
    ["Minus", "-", -1],
    ["NumpadSubtract", "-", -1],
  ])("%s（%s）で、盤面を1段ずつ拡大縮小する", (code, key, direction) => {
    expect(fire(target, "keydown", { code, key }).defaultPrevented).toBe(true);
    expect(view.step.mock.calls).toEqual([[direction]]);
  });

  test.each(["Digit0", "Numpad0"])("%s で、盤面の全体を写す", (code) => {
    fire(target, "keydown", { code, key: "0" });
    expect(view.showAll).toHaveBeenCalledTimes(1);
  });

  test("拡大縮小のキーは、Mac の習慣に合わせて、Command と一緒でも受け取る", () => {
    for (const code of ["Equal", "Minus", "Digit0"]) {
      expect(fire(target, "keydown", { code, metaKey: true }).defaultPrevented).toBe(true);
      expect(fire(target, "keydown", { code, ctrlKey: true }).defaultPrevented).toBe(false);
    }
    expect(view.step.mock.calls).toEqual([[1], [-1]]);
    expect(view.showAll).toHaveBeenCalledTimes(1);
  });

  test("「;」だけでは、拡大しない", () => {
    expect(fire(target, "keydown", { code: "Semicolon", key: ";" }).defaultPrevented).toBe(false);
    expect(view.step).not.toHaveBeenCalled();
  });

  test("Esc でドラッグを取り消す", () => {
    fire(target, "keydown", { code: "Escape" });
    expect(wiring.cancel).toHaveBeenCalledTimes(1);
  });

  test("押し続けても、繰り返さない", () => {
    const event = fire(target, "keydown", { code: "Space", repeat: true });
    expect(speed.toggle).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(true);
  });

  test.each(["metaKey", "ctrlKey", "altKey"])("%s との組み合わせは、横取りしない", (key) => {
    const event = fire(target, "keydown", { code: "Digit1", [key]: true });
    expect(speed.set).not.toHaveBeenCalled();
    expect(event.defaultPrevented).toBe(false);
  });

  test("プレイ中以外と、ほかのキーでは、何もしない", () => {
    expect(fire(target, "keydown", { code: "KeyA" }).defaultPrevented).toBe(false);
    playing = false;
    // カイゼンの選択などで、ボタンを押すのに使う
    expect(fire(target, "keydown", { code: "Space" }).defaultPrevented).toBe(false);
    fire(target, "keydown", { code: "Digit2" });
    expect(speed.toggle).not.toHaveBeenCalled();
    expect(speed.set).not.toHaveBeenCalled();
  });
});
