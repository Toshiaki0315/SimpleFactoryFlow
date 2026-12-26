import { beforeEach, describe, expect, test, vi } from "vitest";

import { FakeCanvas } from "../../tests/canvas";
import { fire } from "../../tests/events";
import type { Point } from "../view/board";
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
};
const asWiring = wiring as unknown as Wiring;

/** 盤面の座標は、画面の位置の2倍とする。 */
const double = ({ x, y }: Point): Point => ({ x: x * 2, y: y * 2 });

const at = { offsetX: 10, offsetY: 20, button: 0, pointerId: 5 };
const point = { x: 20, y: 40 };

beforeEach(() => {
  vi.resetAllMocks();
  wiring.dragging = false;
  wiring.press.mockImplementation(() => {
    wiring.dragging = true;
    return true;
  });
});

describe("ポインタの操作", () => {
  let canvas = new FakeCanvas(600, 340);

  beforeEach(() => {
    canvas = new FakeCanvas(600, 340);
    listenPointer(canvas as unknown as HTMLCanvasElement, double, asWiring);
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
    wiring.dragging = false;
    wiring.press.mockReturnValue(false);
    fire(canvas, "pointerdown", { ...at, pointerId: 6 });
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
    listenPointer(early as unknown as HTMLCanvasElement, () => undefined, asWiring);
    for (const type of ["pointerdown", "pointermove", "pointerup"]) fire(early, type, at);
    const menu = fire(early, "contextmenu", at);
    expect(menu.defaultPrevented).toBe(true);
    for (const call of [wiring.press, wiring.move, wiring.release, wiring.remove]) {
      expect(call).not.toHaveBeenCalled();
    }
  });
});

describe("キー操作", () => {
  const speed = { set: vi.fn<SpeedControl["set"]>(), toggle: vi.fn<SpeedControl["toggle"]>() };
  let target = new EventTarget();
  let playing = true;

  beforeEach(() => {
    target = new EventTarget();
    playing = true;
    listenKeys(target, () => playing, speed as unknown as SpeedControl, asWiring);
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
    listenKeys(button, () => playing, speed as unknown as SpeedControl, asWiring);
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
