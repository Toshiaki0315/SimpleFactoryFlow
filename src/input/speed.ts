import type { Speed } from "../generated/Speed";

/** 再生速度を選ぶ。一時停止から戻すときのために、直前の速度を覚えておく。 */
export class SpeedControl {
  readonly #apply: (speed: Speed) => void;
  #current: Speed = 1;
  /** 最後に選んだ、停止以外の速度。 */
  #running: Speed = 1;
  /** `suspend` で止める前の速度。止めていなければ `undefined`。 */
  #suspended: Speed | undefined;

  /** 速度が変わったら `apply` で伝える。 */
  constructor(apply: (speed: Speed) => void) {
    this.#apply = apply;
  }

  get current(): Speed {
    return this.#current;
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

  /** 一時停止する。すでに止まっていれば何もしない。 */
  pause(): void {
    if (this.#current !== 0) this.set(0);
  }

  /** 画面を開いている間だけ止める。速度は `restore` で元に戻る。 */
  suspend(): void {
    if (this.#suspended !== undefined) return;
    this.#suspended = this.#current;
    this.pause();
  }

  /** `suspend` で止める前の速度に戻す。止めていなければ何もしない。 */
  restore(): void {
    const speed = this.#suspended;
    this.#suspended = undefined;
    if (speed) this.set(speed);
  }

  /**
   * 新しいゲームに備える。ゲームは1倍速で始まるため、伝えずに覚え直す。
   *
   * 返した関数を呼ぶと、覚え直す前に戻る。
   */
  reset(): () => void {
    const [current, running, suspended] = [this.#current, this.#running, this.#suspended];
    this.#current = 1;
    this.#running = 1;
    this.#suspended = undefined;
    return () => {
      this.#current = current;
      this.#running = running;
      this.#suspended = suspended;
    };
  }
}
