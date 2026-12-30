import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { pixelSize, type Point, type Size, toBoard, toScreen } from "./board";
import { Camera } from "./camera";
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

  /** 写す範囲が変わったら、今の倍率を添えて呼ぶ。 */
  moved: (zoom: number) => void = () => undefined;

  /** 盤面を描くたびに呼ぶ。盤面に重ねる部品を、同じ場所に保つために使う。 */
  drawn: () => void = () => undefined;

  readonly #canvas: HTMLCanvasElement;
  readonly #context: CanvasRenderingContext2D;
  /** 「視差効果を減らす」の設定。遊んでいる間に変わることもある。 */
  readonly #reducedMotion = matchMedia("(prefers-reduced-motion: reduce)");
  readonly #camera = new Camera();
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

  /** 新しいゲームに備える。前のゲームの表示は引き継がず、全体の表示と1倍速に戻す。 */
  reset(): void {
    this.#playback = new Playback();
    this.#effects = new Effects();
    this.speed = 1;
    this.showAll();
  }

  /** 届いたスナップショットを、次の描画から反映する。 */
  show(snapshot: Snapshot): void {
    this.#playback.push(snapshot);
  }

  /** Canvas の左上から測った位置を、盤面の座標に直す。まだ盤面がなければ `undefined`。 */
  locate(offset: Point): Point | undefined {
    const board = this.#playback.frame()?.board;
    return board && toBoard(this.#camera.fit(this.#view, board), offset);
  }

  /** 盤面の座標が写っている、Canvas の左上から測った位置を返す。まだ盤面がなければ `undefined`。 */
  place(point: Point): Point | undefined {
    const board = this.#playback.frame()?.board;
    return board && toScreen(this.#camera.fit(this.#view, board), point);
  }

  /** `at` に写っている位置を動かさずに、倍率を `factor` 倍にする。 */
  zoomBy(factor: number, at: Point): void {
    this.#move((view, board) => {
      this.#camera.zoomTo(this.#camera.zoom * factor, at, view, board);
    });
  }

  /** 画面の中央を動かさずに、倍率を1段変える。 */
  step(direction: 1 | -1): void {
    this.#move((view, board) => {
      this.#camera.step(direction, { x: view.width / 2, y: view.height / 2 }, view, board);
    });
  }

  /** 写している盤面を、画面の上で `by` だけ動かす。 */
  pan(by: Point): void {
    this.#move((view, board) => {
      this.#camera.pan(by, view, board);
    });
  }

  /** 盤面の全体を、ちょうど収める。 */
  showAll(): void {
    this.#camera.reset();
    this.moved(this.#camera.zoom);
  }

  /** 写す範囲を変えて、伝える。まだ盤面がなければ、何もしない。 */
  #move(change: (view: Size, board: Size) => void): void {
    const board = this.#playback.frame()?.board;
    if (!board) return;
    change(this.#view, board);
    this.moved(this.#camera.zoom);
  }

  /** Canvas の表示の大きさ。 */
  get #view(): Size {
    return { width: this.#canvas.clientWidth, height: this.#canvas.clientHeight };
  }

  readonly #draw = (now: number): void => {
    requestAnimationFrame(this.#draw);
    const seconds = (now - (this.#last ?? now)) / 1000;
    this.#last = now;
    this.#playback.advance(seconds, this.speed);
    const frame = this.#playback.frame();
    if (!frame) return;
    // 描いていなかった間に起きたことも、見せ始めから見せる
    this.#effects.advance(seconds, this.speed);
    this.#effects.push(frame);

    this.#fitPixels();
    const fit = this.#camera.fit(this.#canvas, frame.board);
    const motion: Motion | undefined = this.#reducedMotion.matches
      ? undefined
      : { seconds: now / 1000, travel: this.#playback.travel };
    const scene = sceneOf(frame, this.overlay(), this.#effects.shapes);
    drawScene(this.#context, this.#canvas, fit, scene, motion);
    this.drawn();
  };

  /** Canvas の画素を、画面の画素と1対1にする。大きさを変えると絵が消えるため、違うときだけ直す。 */
  #fitPixels(): void {
    const canvas = this.#canvas;
    const { width, height } = pixelSize(this.#view, devicePixelRatio);
    if (canvas.width === width && canvas.height === height) return;
    canvas.width = width;
    canvas.height = height;
  }
}
