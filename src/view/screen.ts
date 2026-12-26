import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { fitBoard, pixelSize } from "./board";
import { drawScene } from "./draw";
import { Playback } from "./playback";
import { sceneOf } from "./scene";

/** 盤面の画面。届いたスナップショットを、画面の更新に合わせて描き続ける。 */
export class BoardScreen {
  /** 再生速度。Rust 側に伝えた値と合わせる。 */
  speed: Speed = 1;

  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  #playback = new Playback();
  /** 前に描いた時刻（ミリ秒）。 */
  #last: number | undefined;

  constructor(canvas: HTMLCanvasElement) {
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Canvas に描けません");
    this.#canvas = canvas;
    this.#context = context;
    requestAnimationFrame(this.#draw);
  }

  /** 新しいゲームに備える。前のゲームの表示は引き継がず、1倍速に戻す。 */
  reset(): void {
    this.#playback = new Playback();
    this.speed = 1;
  }

  /** 届いたスナップショットを、次の描画から反映する。 */
  show(snapshot: Snapshot): void {
    this.#playback.push(snapshot);
  }

  readonly #draw = (now: number): void => {
    requestAnimationFrame(this.#draw);
    const seconds = (now - (this.#last ?? now)) / 1000;
    this.#last = now;
    this.#playback.advance(seconds, this.speed);
    const frame = this.#playback.frame();
    if (!frame) return;

    this.#fitPixels();
    const fit = fitBoard(this.#canvas, frame.board);
    drawScene(this.#context, this.#canvas, fit, sceneOf(frame), now / 1000);
  };

  /** Canvas の画素を、画面の画素と1対1にする。大きさを変えると絵が消えるため、違うときだけ直す。 */
  #fitPixels(): void {
    const canvas = this.#canvas;
    const view = { width: canvas.clientWidth, height: canvas.clientHeight };
    const { width, height } = pixelSize(view, devicePixelRatio);
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
  }
}
