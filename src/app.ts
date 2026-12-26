import * as game from "./bridge/game";
import type { StageId } from "./generated/StageId";
import { listenKeys, listenPointer } from "./input/listen";
import { SpeedControl } from "./input/speed";
import { Wiring } from "./input/wiring";
import { messageOf } from "./ui/messages";
import { Notice } from "./ui/notice";
import { BoardScreen } from "./view/screen";

/** 盤面の表示と操作を、Rust 側のゲームにつなぐ。 */
export class App {
  readonly #screen: BoardScreen;
  readonly #wiring: Wiring;
  readonly #speed: SpeedControl;

  /** `canvas` に盤面を、`notice` にお知らせを出す。 */
  constructor(canvas: HTMLCanvasElement, notice: HTMLElement) {
    const notices = new Notice(notice);
    const notify = (message: string): void => {
      notices.show(message);
    };
    const screen = new BoardScreen(canvas);
    const wiring = new Wiring(game, notify);
    const speed = new SpeedControl((next) => {
      screen.speed = next;
      game.setSpeed(next).catch((error: unknown) => {
        notify(messageOf(error));
      });
    });
    screen.overlay = () => wiring.overlay;
    listenPointer(canvas, (offset) => screen.locate(offset), wiring);
    listenKeys(window, () => wiring.playing, speed, wiring);
    this.#screen = screen;
    this.#wiring = wiring;
    this.#speed = speed;
  }

  /** ステージを始める。進行中のゲームがあれば終わらせる。 */
  async start(stageId: StageId, seed?: number): Promise<void> {
    this.#screen.reset();
    this.#wiring.reset();
    this.#speed.reset();
    await game.startGame(
      stageId,
      (snapshot) => {
        this.#screen.show(snapshot);
        this.#wiring.update(snapshot);
      },
      seed,
    );
  }
}
