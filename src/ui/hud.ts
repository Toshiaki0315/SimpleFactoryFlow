import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { stageTitle } from "./difficulty";

/** 画面の上に並べる項目。 */
export interface HudParts {
  readonly stage: HTMLElement;
  readonly calendar: HTMLElement;
  readonly shipped: HTMLElement;
  readonly stock: HTMLElement;
  readonly lines: HTMLElement;
  /** 一時停止中だけ見せる。 */
  readonly paused: HTMLElement;
  readonly speeds: Readonly<Record<Speed, HTMLButtonElement>>;
}

const SPEEDS: readonly Speed[] = [0, 1, 2];

/** ゲームの状況と再生速度を示し、速度のボタンを受け取る。 */
export class Hud {
  readonly #parts: HudParts;
  /** 今出している文字。 */
  readonly #shown = new Map<HTMLElement, string>();

  /** 速度のボタンを押したら、`choose` で伝える。 */
  constructor(parts: HudParts, choose: (speed: Speed) => void) {
    this.#parts = parts;
    for (const speed of SPEEDS) {
      parts.speeds[speed].addEventListener("click", () => {
        choose(speed);
      });
    }
    this.showSpeed(1);
  }

  show(snapshot: Snapshot): void {
    const { stage, week, day, shippedCount, conveyorStock, lines, maxConnections } = snapshot;
    const parts = this.#parts;
    this.#write(parts.stage, stageTitle(stage));
    this.#write(parts.calendar, `${week.toString()}週目 ${day.toString()}日目`);
    this.#write(parts.shipped, `${shippedCount.toString()} / ${stage.targetShipped.toString()}`);
    this.#write(parts.stock, conveyorStock.toString());
    this.#write(parts.lines, `${lines.length.toString()} / ${maxConnections.toString()}`);
  }

  /** 選んでいる速度を示す。 */
  showSpeed(speed: Speed): void {
    for (const each of SPEEDS) {
      this.#parts.speeds[each].setAttribute("aria-pressed", String(each === speed));
    }
    this.#parts.paused.hidden = speed !== 0;
  }

  /** 毎秒何十回も届くため、変わったときだけ書き直す。 */
  #write(part: HTMLElement, text: string): void {
    if (this.#shown.get(part) === text) return;
    this.#shown.set(part, text);
    part.textContent = text;
  }
}
