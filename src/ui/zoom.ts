import { MAX_ZOOM, MIN_ZOOM } from "../view/camera";
import type { BoardScreen } from "../view/screen";

/** 盤面の拡大縮小のボタン。 */
export interface ZoomParts {
  readonly out: HTMLButtonElement;
  /** 今の倍率を示し、押すと 100% に戻す。 */
  readonly whole: HTMLButtonElement;
  readonly in: HTMLButtonElement;
}

/** 盤面の倍率を示し、拡大縮小のボタンを受け取る。 */
export class ZoomControl {
  readonly #parts: ZoomParts;
  #shown: number | undefined;

  constructor(parts: ZoomParts, view: Pick<BoardScreen, "step" | "showAll">) {
    this.#parts = parts;
    parts.out.addEventListener("click", () => {
      view.step(-1);
    });
    parts.whole.addEventListener("click", () => {
      view.showAll();
    });
    parts.in.addEventListener("click", () => {
      view.step(1);
    });
    this.show(1);
  }

  /** 倍率を示す。盤面の全体が、ちょうど収まる大きさを1とする。 */
  show(zoom: number): void {
    if (this.#shown === zoom) return;
    this.#shown = zoom;
    const { out, whole, in: closer } = this.#parts;
    whole.textContent = `${Math.round(zoom * 100).toString()}%`;
    out.disabled = zoom <= MIN_ZOOM;
    whole.disabled = zoom === 1;
    closer.disabled = zoom >= MAX_ZOOM;
  }
}
