import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { stageTitle } from "./difficulty";
import { shippedText } from "./shipped";

/** ゲームの状況と、再生速度を示す項目。 */
export interface HudParts {
  readonly stage: HTMLElement;
  /** カレンダーと時計のまとまり。 */
  readonly date: HTMLElement;
  readonly week: HTMLElement;
  /** 1週の日を並べるところ。 */
  readonly days: HTMLElement;
  readonly clock: HTMLElement;
  /** 出荷数の見出し。 */
  readonly goal: HTMLElement;
  readonly shipped: HTMLElement;
  readonly stock: HTMLElement;
  /** コンベア残量のゲージ。 */
  readonly belt: HTMLElement;
  readonly lines: HTMLElement;
  /** 一時停止中だけ見せる。 */
  readonly paused: HTMLElement;
  readonly speeds: Readonly<Record<Speed, HTMLButtonElement>>;
}

const SPEEDS: readonly Speed[] = [0, 1, 2];

/** 目印の間隔。全量の2倍にして、ベルトの外に出す。 */
const NO_MARKS = 2;

/** ゲームの状況と再生速度を示し、速度のボタンを受け取る。 */
export class Hud {
  readonly #parts: HudParts;
  /** 今出している文字。 */
  readonly #shown = new Map<HTMLElement, string>();
  /** 今カレンダーに出している日。 */
  #date: string | undefined;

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
    const { stage, challenging, lines, maxConnections } = snapshot;
    const parts = this.#parts;
    this.#write(parts.stage, stageTitle(stage));
    this.#showDate(snapshot);
    this.#write(parts.goal, challenging ? "挑戦中" : "出荷数");
    this.#write(parts.shipped, shippedText(snapshot));
    this.#write(parts.lines, `${lines.length.toString()} / ${maxConnections.toString()}`);
    this.#showStock(snapshot);
  }

  /** カレンダーに今日を、時計に1日の進み具合を示す。 */
  #showDate({ week, day, daysPerWeek, dayProgress }: Snapshot): void {
    const { date, days, clock } = this.#parts;
    clock.style.setProperty("--progress", dayProgress.toString());
    const text = `${week.toString()}週目 ${day.toString()}日目`;
    if (this.#date === text) return;
    this.#date = text;
    date.setAttribute("aria-label", text);
    this.#write(this.#parts.week, `${week.toString()}週目`);
    days.replaceChildren(
      ...Array.from({ length: daysPerWeek }, (_, index) => {
        const cell = document.createElement("span");
        cell.textContent = (index + 1).toString();
        cell.dataset.state = index + 1 < day ? "past" : index + 1 === day ? "today" : "rest";
        return cell;
      }),
    );
  }

  /** 持っているコンベアのうち、残っている分を、数とベルトの長さで示す。ベルトの桟は、線1本分ごとに入れる。 */
  #showStock({ conveyorStock, conveyorTotal, averageLineCost }: Snapshot): void {
    const { stock, belt } = this.#parts;
    const [left, total] = [conveyorStock.toString(), conveyorTotal.toString()];
    this.#write(stock, left);
    belt.style.setProperty(
      "--left",
      (conveyorTotal === 0 ? 0 : conveyorStock / conveyorTotal).toString(),
    );
    belt.style.setProperty(
      "--line",
      (averageLineCost === null || conveyorTotal === 0
        ? NO_MARKS
        : averageLineCost / conveyorTotal
      ).toString(),
    );
    belt.setAttribute("aria-valuenow", left);
    belt.setAttribute("aria-valuemax", total);
    belt.setAttribute("aria-valuetext", `残り${left}、全部で${total}`);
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
