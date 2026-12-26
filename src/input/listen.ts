import type { Point } from "../view/board";
import type { SpeedControl } from "./speed";
import type { Wiring } from "./wiring";

/**
 * マウスとトラックパッドの操作を受け取る。
 *
 * `locate` は Canvas の左上から測った位置を、盤面の座標に直す。
 */
export function listenPointer(
  canvas: HTMLCanvasElement,
  locate: (offset: Point) => Point | undefined,
  wiring: Wiring,
): void {
  const pointOf = (event: MouseEvent) => locate({ x: event.offsetX, y: event.offsetY });

  canvas.addEventListener("pointerdown", (event) => {
    // 右クリックと Control+クリックは、contextmenu で受け取る
    if (event.button !== 0 || event.ctrlKey) return;
    const point = pointOf(event);
    if (!point) return;
    if (event.shiftKey) wiring.remove(point);
    // ウィンドウの外で離しても、終わりを受け取れるようにする
    else if (wiring.press(point)) canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove", (event) => {
    const point = pointOf(event);
    if (point) wiring.move(point);
  });
  canvas.addEventListener("pointerup", (event) => {
    const point = pointOf(event);
    if (point && event.button === 0) wiring.release(point);
  });
  canvas.addEventListener("pointercancel", () => {
    wiring.cancel();
  });
  canvas.addEventListener("pointerleave", () => {
    wiring.leave();
  });
  canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    const point = pointOf(event);
    if (point) wiring.remove(point);
  });
}

/** キー操作を受け取る。`playing` は、プレイ中かどうかを返す。 */
export function listenKeys(
  target: EventTarget,
  playing: () => boolean,
  speed: SpeedControl,
  wiring: Wiring,
): void {
  // 配列や入力方式に左右されないように、文字ではなくキーの位置で見分ける
  const actions = new Map<string, () => void>([
    [
      "Space",
      () => {
        speed.toggle();
      },
    ],
    [
      "Digit1",
      () => {
        speed.set(1);
      },
    ],
    [
      "Numpad1",
      () => {
        speed.set(1);
      },
    ],
    [
      "Digit2",
      () => {
        speed.set(2);
      },
    ],
    [
      "Numpad2",
      () => {
        speed.set(2);
      },
    ],
    [
      "Escape",
      () => {
        wiring.cancel();
      },
    ],
  ]);
  target.addEventListener("keydown", (event) => {
    const { code, repeat, metaKey, ctrlKey, altKey } = event as KeyboardEvent;
    const action = actions.get(code);
    // プレイ中以外は、ボタンの操作などにキーを使えるように残す
    if (!action || metaKey || ctrlKey || altKey || !playing()) return;
    event.preventDefault();
    if (!repeat) action();
  });
}
