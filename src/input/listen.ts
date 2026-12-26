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
  /** ドラッグを始めたポインタ。 */
  let owner: number | undefined;
  /** ドラッグ中に届いた、ほかのポインタの操作か。混ざると、意図しない相手につながる。 */
  const isStray = ({ pointerId }: PointerEvent) => wiring.dragging && pointerId !== owner;

  canvas.addEventListener("pointerdown", (event) => {
    if (isStray(event)) return;
    // 右クリックと Control+クリックは、contextmenu で受け取る
    if (event.button !== 0 || event.ctrlKey) return;
    const point = pointOf(event);
    if (!point) return;
    if (event.shiftKey) wiring.remove(point);
    // ウィンドウの外で離しても、終わりを受け取れるようにする
    else if (wiring.press(point)) {
      owner = event.pointerId;
      canvas.setPointerCapture(event.pointerId);
    }
  });
  canvas.addEventListener("pointermove", (event) => {
    if (isStray(event)) return;
    const point = pointOf(event);
    if (point) wiring.move(point);
  });
  canvas.addEventListener("pointerup", (event) => {
    if (isStray(event)) return;
    // 複数のボタンを押していたら、最後に離したボタンで1回だけ届く。左でなければ、つなぐ位置が分からない
    if (event.button !== 0) {
      wiring.cancel();
      return;
    }
    const point = pointOf(event);
    if (point) wiring.release(point);
  });
  canvas.addEventListener("pointercancel", (event) => {
    if (!isStray(event)) wiring.cancel();
  });
  canvas.addEventListener("pointerleave", (event) => {
    if (!isStray(event)) wiring.leave();
  });
  canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    const point = pointOf(event);
    if (point) wiring.remove(point);
  });
}

function isButton(target: EventTarget | null): boolean {
  return target !== null && "matches" in target && (target as Element).matches("button");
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
  // マウスで押したボタンにも焦点が残ることがある。`:focus-visible` は、キーを押すと変わるため使えない
  let focusedByTab = false;
  target.addEventListener("pointerdown", () => {
    focusedByTab = false;
  });
  target.addEventListener("keydown", (event) => {
    const { code, repeat, metaKey, ctrlKey, altKey } = event as KeyboardEvent;
    if (code === "Tab") focusedByTab = true;
    const action = actions.get(code);
    // プレイ中以外は、ボタンの操作などにキーを使えるように残す
    if (!action || metaKey || ctrlKey || altKey || !playing()) return;
    // 選んだボタンを押せるように残す
    if (code === "Space" && focusedByTab && isButton(event.target)) return;
    event.preventDefault();
    if (!repeat) action();
  });
}
