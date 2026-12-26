import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { fitBoard, pixelSize, type Point, toBoard } from "./board";
import { drawScene, type Motion } from "./draw";
import { Effects } from "./effects";
import { Playback } from "./playback";
import { type Overlay, sceneOf } from "./scene";

/** 盤面の画面。届いたスナップショットを、画面の更新に合わせて描き続ける。 */
export class BoardScreen {
  /** 再生速度。Rust 側に伝えた値と合わせる。 */
  speed: Speed = 1;

  /** 操作の途中の様子。描画のたびに読む。 */
  overlay: () => Overlay = () => ({});

  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  /** 「視差効果を減らす」の設定。遊んでいる間に変わることもある。 */
  readonly #reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  #playback = new Playback();
  #effects = new Effects();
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
    this.#effects = new Effects();
    this.speed = 1;
  }

  /** 届いたスナップショットを、次の描画から反映する。 */
  show(snapshot: Snapshot): void {
    this.#playback.push(snapshot);
  }

  /** Canvas の左上から測った位置を、盤面の座標に直す。まだ盤面がなければ `undefined`。 */
  locate(offset: Point): Point | undefined {
    const board = this.#playback.frame()?.board;
    if (!board) return undefined;
    const view = { width: this.#canvas.clientWidth, height: this.#canvas.clientHeight };
    return toBoard(fitBoard(view, board), offset);
  }

  readonly #draw = (now: number): void => {
    requestAnimationFrame(this.#draw);
    const seconds = (now - (this.#last ?? now)) / 1000;
    this.#last = now;
    this.#playback.advance(seconds, this.speed);
    const frame = this.#playback.frame();
    if (!frame) return;
    // 描いていなかった間に起きたことも、見せ始めから見せる
    this.#effects.advance(seconds);
    this.#effects.push(frame);

    this.#fitPixels();
    const fit = fitBoard(this.#canvas, frame.board);
    const motion: Motion | undefined = this.#reducedMotion.matches
      ? undefined
      : { seconds: now / 1000, travel: this.#playback.travel };
    const scene = sceneOf(frame, this.overlay(), this.#effects.shapes);
    drawScene(this.#context, this.#canvas, fit, scene, motion);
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
