import type { ItemView } from "../generated/ItemView";
import type { LineId } from "../generated/LineId";
import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";

/**
 * 最新の状態から遅れて見せてよい長さ（実時間の秒）。
 *
 * スナップショットの間隔は一定ではないため、少し遅らせないと動きが止まって見える。
 */
const MAX_LAG = 0.15;

/** 残しておくスナップショットの数。`MAX_LAG` の間に届く数より多くする。 */
const KEPT_SNAPSHOTS = 10;

/**
 * とびとびに届くスナップショットを、滑らかにつないで見せる。
 *
 * 補うのは搬送中の物資の位置だけで、ほかはいつも最新の状態にする。
 */
export class Playback {
  /** 直近のスナップショット。古い順に並ぶ。 */
  readonly #recent: Snapshot[] = [];
  /** 物資の位置を見せている、ゲーム内の時間（秒）。 */
  #shown = 0;
  #travel = 0;

  /** 表示を始めてから、ベルトが進んだ距離（盤面の px）。物資と同じだけ進む。 */
  get travel(): number {
    return this.#travel;
  }

  /** 届いたスナップショットを加える。 */
  push(snapshot: Snapshot): void {
    this.#recent.push(snapshot);
    if (this.#recent.length > KEPT_SNAPSHOTS) this.#recent.shift();
    // 残していない時点は見せられない
    this.#shown = Math.max(this.#shown, this.#recent[0]?.elapsedSeconds ?? 0);
  }

  /**
   * 表示を実時間で `seconds` 秒だけ進める。最新の状態より先へは進めない。
   *
   * 停止中も1倍速で進め、残りを見せ切ってから止まる。
   */
  advance(seconds: number, speed: Speed): void {
    const {
      elapsedSeconds: latest = 0,
      normalSpeed = 0,
      beltSpeed = 0,
    } = this.#recent.at(-1) ?? {};
    const rate = Math.max(Math.max(speed, 1) * normalSpeed, (latest - this.#shown) / MAX_LAG);
    const before = this.#shown;
    this.#shown = Math.min(before + seconds * rate, latest);
    this.#travel += (this.#shown - before) * beltSpeed;
  }

  /** 今見せる状態を返す。まだ何も届いていなければ `undefined`。 */
  frame(): Snapshot | undefined {
    const latest = this.#recent.at(-1);
    const next = this.#recent.findIndex((snapshot) => snapshot.elapsedSeconds > this.#shown);
    const [before, after] = [this.#recent[next - 1], this.#recent[next]];
    if (!latest || !before || !after) return latest;

    const span = after.elapsedSeconds - before.elapsedSeconds;
    const ratio = (this.#shown - before.elapsedSeconds) / span;
    return {
      ...latest,
      lines: latest.lines.map((line) => ({
        ...line,
        items: blend(itemsOn(before, line.id), itemsOn(after, line.id), ratio),
      })),
    };
  }
}

function itemsOn(snapshot: Snapshot, id: LineId): readonly ItemView[] {
  return snapshot.lines.find((line) => line.id === id)?.items ?? [];
}

/** 2つの時点の間の、物資の位置を求める。`ratio` は 0 で前、1 で後。 */
function blend(before: readonly ItemView[], after: readonly ItemView[], ratio: number): ItemView[] {
  const between = (item: ItemView, from: number, to: number): ItemView => ({
    ...item,
    progress: from + (to - from) * ratio,
  });
  const started = after.filter((item) => !before.some(({ id }) => id === item.id));
  return [
    // 後の時点にないものは、間に送り先へ着いている
    ...before.map((item) =>
      between(item, item.progress, after.find(({ id }) => id === item.id)?.progress ?? 1),
    ),
    ...started.map((item) => between(item, 0, item.progress)),
  ];
}
