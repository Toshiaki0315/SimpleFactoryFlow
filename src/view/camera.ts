import { type BoardFit, fitBoard, type Point, type Size, toBoard } from "./board";

/** 倍率の上限。盤面の全体が収まる大きさを1とする。 */
export const MAX_ZOOM = 3;

/** ボタンやキーで、1回に変える倍率。 */
const ZOOM_STEP = 0.5;

/** 盤面のどこを、どの大きさで写しているか。描画と、指した位置の計算の両方で使う。 */
export class Camera {
  #zoom = 1;
  /** 画面の中央に写す、盤面の位置。`undefined` なら、盤面の中央。 */
  #center: Point | undefined;

  /** 盤面の全体が収まる大きさを1とした倍率。 */
  get zoom(): number {
    return this.#zoom;
  }

  /** 盤面を画面に写すための倍率と、左上のずれを求める。盤面の外は、できるだけ写さない。 */
  fit(view: Size, board: Size): BoardFit {
    const whole = fitBoard(view, board);
    if (this.#zoom === 1 || !this.#center) return whole;
    const scale = whole.scale * this.#zoom;
    return {
      scale,
      offsetX: offsetOf(view.width, board.width * scale, this.#center.x * scale),
      offsetY: offsetOf(view.height, board.height * scale, this.#center.y * scale),
    };
  }

  /** 倍率を変える。画面の `at` に写っている位置は動かさない。 */
  zoomTo(zoom: number, at: Point, view: Size, board: Size): void {
    const point = toBoard(this.fit(view, board), at);
    this.#zoom = Math.min(Math.max(zoom, 1), MAX_ZOOM);
    const scale = fitBoard(view, board).scale * this.#zoom;
    this.#center = {
      x: point.x + (view.width / 2 - at.x) / scale,
      y: point.y + (view.height / 2 - at.y) / scale,
    };
  }

  /** 倍率を、次の切りのよい段へ変える。 */
  step(direction: 1 | -1, at: Point, view: Size, board: Size): void {
    const steps = this.#zoom / ZOOM_STEP;
    const next = direction === 1 ? Math.floor(steps) + 1 : Math.ceil(steps) - 1;
    this.zoomTo(next * ZOOM_STEP, at, view, board);
  }

  /** 写している盤面を、画面の上で `by` だけ動かす。端で止まった分はためないので、すぐ逆へ動かせる。 */
  pan(by: Point, view: Size, board: Size): void {
    const middle = { x: view.width / 2 - by.x, y: view.height / 2 - by.y };
    this.#center = toBoard(this.fit(view, board), middle);
  }

  /** 盤面の全体を写す。 */
  reset(): void {
    this.#zoom = 1;
    this.#center = undefined;
  }
}

/** 1つの向きの、左か上のずれ。画面より小さければ中央に置き、大きければ端を越えない。 */
function offsetOf(view: number, size: number, center: number): number {
  if (size <= view) return (view - size) / 2;
  return Math.min(Math.max(view / 2 - center, view - size), 0);
}
