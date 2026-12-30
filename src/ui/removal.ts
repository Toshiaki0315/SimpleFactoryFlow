import type { LineView } from "../generated/LineView";
import type { Point } from "../view/board";

/** ボタンの高さ（px）。`style.css` の `#remove` と合わせる。 */
const HEIGHT = 44;

/** 触れた位置からの間隔（px）。指に隠れず、続けて触れても押し間違えないようにする。 */
const GAP = 22;

/** タッチで選んだラインの、撤去のボタン。 */
export class RemoveButton {
  readonly #element: HTMLButtonElement;
  #label = "";

  constructor(element: HTMLButtonElement, onPress: () => void) {
    this.#element = element;
    element.addEventListener("click", onPress);
  }

  /** `line` のボタンを、盤面の上の `at` のそばに出す。どちらかがなければ隠す。 */
  show(line: LineView | undefined, at: Point | undefined): void {
    const element = this.#element;
    element.hidden = !line || !at;
    if (!line || !at) return;
    const label = line.draining ? "撤去を取り消す" : `撤去 +${line.refund.toString()}`;
    if (label !== this.#label) element.textContent = label;
    this.#label = label;
    const above = at.y - GAP - HEIGHT;
    const y = above >= 0 ? above : at.y + GAP;
    element.style.setProperty("--x", `${at.x.toString()}px`);
    element.style.setProperty("--y", `${y.toString()}px`);
  }
}
