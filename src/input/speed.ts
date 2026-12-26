import type { Speed } from "../generated/Speed";

/** 速度を変えたときの伝え先。 */
export interface SpeedHandlers {
  /** ゲームに伝える。断られたら失敗する。 */
  readonly send: (speed: Speed) => Promise<void>;
  /** 画面に示す。 */
  readonly show: (speed: Speed) => void;
  /** 断られたため、実際の速度を示し直した。 */
  readonly refused: (error: unknown) => void;
}

/** 1回分のゲームの速度。 */
interface State {
  current: Speed;
  /** 最後に選んだ、停止以外の速度。 */
  running: Speed;
  /** `suspend` で止める前の速度。止めていなければ `undefined`。 */
  suspended: Speed | undefined;
  /** ゲームが最後に受け入れた速度。 */
  accepted: Speed;
  /** 伝えた回数。 */
  sent: number;
}

/** 始めた直後の速度。ゲームは1倍速で始まる。 */
function initial(): State {
  return { current: 1, running: 1, suspended: undefined, accepted: 1, sent: 0 };
}

/**
 * 再生速度を選ぶ。一時停止から戻すときのために、直前の速度を覚えておく。
 *
 * 答えを待たずに画面へ示し、断られたら、実際の速度に戻す。
 */
export class SpeedControl {
  readonly #handlers: SpeedHandlers;
  #state = initial();

  constructor(handlers: SpeedHandlers) {
    this.#handlers = handlers;
  }

  get current(): Speed {
    return this.#state.current;
  }

  set(speed: Speed): void {
    const state = this.#state;
    state.current = speed;
    if (speed !== 0) state.running = speed;
    state.sent += 1;
    const order = state.sent;
    this.#handlers.show(speed);
    this.#handlers.send(speed).then(
      () => {
        state.accepted = speed;
      },
      (error: unknown) => {
        // あとから別の速度を伝えていれば、その結果に任せる
        if (order === state.sent) this.#revert(state, error);
      },
    );
  }

  /** ゲームが受け入れている速度に戻す。 */
  #revert(state: State, error: unknown): void {
    state.current = state.accepted;
    if (state.accepted !== 0) state.running = state.accepted;
    state.suspended = undefined;
    // やり直したあとなら、前のゲームの結果は見せない
    if (state !== this.#state) return;
    this.#handlers.show(state.current);
    this.#handlers.refused(error);
  }

  /** 一時停止と再開を切り替える。 */
  toggle(): void {
    this.set(this.current === 0 ? this.#state.running : 0);
  }

  /** 一時停止する。すでに止まっていれば何もしない。 */
  pause(): void {
    if (this.current !== 0) this.set(0);
  }

  /** 画面を開いている間だけ止める。速度は `restore` で元に戻る。 */
  suspend(): void {
    if (this.#state.suspended !== undefined) return;
    this.#state.suspended = this.current;
    this.pause();
  }

  /** `suspend` で止める前の速度に戻す。止めていなければ何もしない。 */
  restore(): void {
    const speed = this.#state.suspended;
    this.#state.suspended = undefined;
    if (speed) this.set(speed);
  }

  /**
   * 新しいゲームに備える。ゲームは1倍速で始まるため、伝えずに覚え直す。
   *
   * 返した関数を呼ぶと、覚え直す前に戻る。
   */
  reset(): () => void {
    const before = this.#state;
    this.#state = initial();
    return () => {
      this.#state = before;
    };
  }
}
