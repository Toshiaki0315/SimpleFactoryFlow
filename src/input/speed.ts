import type { Speed } from "../generated/Speed";

/** 再生速度を選ぶ。一時停止から戻すときのために、直前の速度を覚えておく。 */
export class SpeedControl {
  readonly #apply: (speed: Speed) => void;
  #current: Speed = 1;
  /** 最後に選んだ、停止以外の速度。 */
  #running: Speed = 1;

  /** 速度が変わったら `apply` で伝える。 */
  constructor(apply: (speed: Speed) => void) {
    this.#apply = apply;
  }

  set(speed: Speed): void {
    this.#current = speed;
    if (speed !== 0) this.#running = speed;
    this.#apply(speed);
  }

  /** 一時停止と再開を切り替える。 */
  toggle(): void {
    this.set(this.#current === 0 ? this.#running : 0);
  }

  /** 新しいゲームに備える。ゲームは1倍速で始まるため、伝えずに覚え直す。 */
  reset(): void {
    this.#current = 1;
    this.#running = 1;
  }
}
