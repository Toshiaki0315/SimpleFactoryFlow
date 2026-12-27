import type { Point } from "../view/board";
import type { BoardScreen } from "../view/screen";
import type { SpeedControl } from "./speed";
import type { Wiring } from "./wiring";

/** WebKit が、トラックパッドのピンチで起こすイベント。`scale` は、始めたときからの倍率。 */
interface PinchEvent extends Event {
  readonly scale: number;
  readonly clientX: number;
  readonly clientY: number;
}

/** スクロールした長さ（px）を、倍率に直す割合。 */
const ZOOM_PER_PIXEL = 0.01;

/** 1回のスクロールで倍率に使う長さの上限（px）。マウスのホイールは、1目盛りが大きい。 */
const MAX_ZOOM_SCROLL = 25;

/**
 * マウスとトラックパッドの操作を受け取る。
 *
 * 盤面の写す範囲が変わったら、返した関数を呼ぶ。止まっているポインタの、盤面での位置を伝え直す。
 */
export function listenPointer(
  canvas: HTMLCanvasElement,
  view: Pick<BoardScreen, "locate" | "zoomBy" | "pan">,
  wiring: Wiring,
): () => void {
  const offsetOf = (event: MouseEvent): Point => ({ x: event.offsetX, y: event.offsetY });
  const pointOf = (event: MouseEvent) => view.locate(offsetOf(event));
  /** 最後に届いた、ポインタの Canvas の中での位置。 */
  let last: Point | undefined;
  /** 盤面を動かしているポインタと、前に届いた位置。 */
  let hold: { readonly pointerId: number; readonly at: Point } | undefined;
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
    else {
      if (wiring.press(point)) owner = event.pointerId;
      else hold = { pointerId: event.pointerId, at: offsetOf(event) };
      canvas.setPointerCapture(event.pointerId);
    }
  });
  canvas.addEventListener("pointermove", (event) => {
    if (isStray(event)) return;
    last = offsetOf(event);
    if (hold?.pointerId === event.pointerId) {
      const { at } = hold;
      hold = { pointerId: event.pointerId, at: last };
      view.pan({ x: last.x - at.x, y: last.y - at.y });
    }
    const point = pointOf(event);
    if (point) wiring.move(point);
  });
  canvas.addEventListener("pointerup", (event) => {
    if (isStray(event)) return;
    hold = undefined;
    // 複数のボタンを押していたら、最後に離したボタンで1回だけ届く。左でなければ、つなぐ位置が分からない
    if (event.button !== 0) {
      wiring.cancel();
      return;
    }
    const point = pointOf(event);
    if (point) wiring.release(point);
  });
  canvas.addEventListener("pointercancel", (event) => {
    if (isStray(event)) return;
    hold = undefined;
    wiring.cancel();
  });
  canvas.addEventListener("pointerleave", (event) => {
    if (isStray(event)) return;
    last = undefined;
    wiring.leave();
  });
  canvas.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    const point = pointOf(event);
    if (point) wiring.remove(point);
  });
  canvas.addEventListener(
    "wheel",
    (event) => {
      event.preventDefault();
      const { deltaX, deltaY } = event;
      if (event.ctrlKey || event.metaKey) {
        const scroll = Math.min(Math.max(deltaY, -MAX_ZOOM_SCROLL), MAX_ZOOM_SCROLL);
        view.zoomBy(Math.exp(-scroll * ZOOM_PER_PIXEL), offsetOf(event));
      } else view.pan({ x: -deltaX, y: -deltaY });
    },
    { passive: false },
  );
  /** 前に届いたピンチの倍率。 */
  let pinched = 1;
  canvas.addEventListener("gesturestart", (event) => {
    event.preventDefault();
    pinched = 1;
  });
  canvas.addEventListener("gesturechange", (event) => {
    event.preventDefault();
    const { scale, clientX, clientY } = event as PinchEvent;
    const { left, top } = canvas.getBoundingClientRect();
    view.zoomBy(scale / pinched, { x: clientX - left, y: clientY - top });
    pinched = scale;
  });
  canvas.addEventListener("gestureend", (event) => {
    event.preventDefault();
  });
  return () => {
    const point = last && view.locate(last);
    if (point) wiring.move(point);
  };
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
  view: Pick<BoardScreen, "step" | "showAll">,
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
  const zoomIn = () => {
    view.step(1);
  };
  const zoomOut = () => {
    view.step(-1);
  };
  const showAll = () => {
    view.showAll();
  };
  // Mac のほかのアプリに合わせて、Command と一緒でも受け取る
  const zooms = new Map([
    ["Equal", zoomIn],
    ["NumpadAdd", zoomIn],
    ["Minus", zoomOut],
    ["NumpadSubtract", zoomOut],
    ["Digit0", showAll],
    ["Numpad0", showAll],
  ]);
  // マウスで押したボタンにも焦点が残ることがある。`:focus-visible` は、キーを押すと変わるため使えない
  let focusedByTab = false;
  target.addEventListener("pointerdown", () => {
    focusedByTab = false;
  });
  target.addEventListener("keydown", (event) => {
    const { code, key, repeat, metaKey, ctrlKey, altKey } = event as KeyboardEvent;
    if (code === "Tab") focusedByTab = true;
    // 「+」のキーの位置は、配列によって違う
    const zoom = key === "+" ? zoomIn : zooms.get(code);
    const action = zoom ?? (metaKey ? undefined : actions.get(code));
    // プレイ中以外は、ボタンの操作などにキーを使えるように残す
    if (!action || ctrlKey || altKey || !playing()) return;
    // 選んだボタンを押せるように残す
    if (code === "Space" && focusedByTab && isButton(event.target)) return;
    event.preventDefault();
    if (!repeat) action();
  });
}
