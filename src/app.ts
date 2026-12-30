import * as game from "./bridge/game";
import type { Difficulty } from "./generated/Difficulty";
import type { Records } from "./generated/Records";
import type { Snapshot } from "./generated/Snapshot";
import type { Speed } from "./generated/Speed";
import type { StageId } from "./generated/StageId";
import type { StageSummary } from "./generated/StageSummary";
import { listenKeys, listenPointer } from "./input/listen";
import { SpeedControl } from "./input/speed";
import { Wiring } from "./input/wiring";
import {
  type Action,
  type ChallengeChange,
  guidePanel,
  openFailedPanel,
  type PanelContent,
  phasePanel,
  type RecordChange,
  stagePanel,
} from "./ui/contents";
import { Hud, type HudParts } from "./ui/hud";
import { messageOf } from "./ui/messages";
import { Notice } from "./ui/notice";
import { Panel } from "./ui/panel";
import { RemoveButton } from "./ui/removal";
import { ZoomControl, type ZoomParts } from "./ui/zoom";
import { BoardScreen } from "./view/screen";

/** 起動したときに選んでおく難易度。 */
const FIRST_DIFFICULTY: Difficulty = "EASY";

/** 主に指で操作する端末か。操作そのものは、触れたかどうかで見分ける。 */
function isTouchDevice(): boolean {
  return matchMedia("(pointer: coarse)").matches;
}

/** 画面の部品。 */
export interface AppParts {
  readonly canvas: HTMLCanvasElement;
  readonly notice: HTMLElement;
  readonly hud: HudParts;
  readonly zoom: ZoomParts;
  /** ステージの選択を開くボタン。 */
  readonly menu: HTMLButtonElement;
  /** タッチで選んだラインを撤去するボタン。 */
  readonly remove: HTMLButtonElement;
  readonly dialog: HTMLDialogElement;
}

/** 盤面の表示と操作、各画面を、Rust 側のゲームにつなぐ。 */
export class App {
  readonly #notice: Notice;
  readonly #screen: BoardScreen;
  readonly #wiring: Wiring;
  readonly #speed: SpeedControl;
  readonly #hud: Hud;
  readonly #panel: Panel;
  #stages: readonly StageSummary[] = [];
  /** 最後に読めた記録。 */
  #records: Records | undefined;
  /** 進行中のゲームの、最後に届いた状態。 */
  #latest: Snapshot | undefined;

  constructor({ canvas, notice, hud, zoom, menu, remove, dialog }: AppParts) {
    this.#notice = new Notice(notice);
    this.#screen = new BoardScreen(canvas);
    this.#wiring = new Wiring(game, (message) => {
      this.#notice.show(message);
    });
    this.#speed = new SpeedControl({
      send: game.setSpeed,
      show: (speed) => {
        this.#showSpeed(speed);
      },
      refused: (error) => {
        this.#refused(error);
        // 止められなかったら、進んでいるゲームを隠さない
        if (this.#latest?.phase === "PLAYING" && this.#speed.current !== 0) this.#panel.hide();
      },
    });
    this.#hud = new Hud(hud, (speed) => {
      this.#speed.set(speed);
    });
    this.#panel = new Panel(dialog, notice, (action) => {
      this.#act(action);
    });
    this.#screen.overlay = () => this.#wiring.overlay;
    const repoint = listenPointer(canvas, this.#screen, this.#wiring);
    listenKeys(window, () => this.#operable, this.#speed, this.#wiring, this.#screen);
    const zoomControl = new ZoomControl(zoom, this.#screen);
    this.#screen.moved = (scale) => {
      zoomControl.show(scale);
      repoint();
    };
    const removeButton = new RemoveButton(remove, () => {
      this.#wiring.removeSelected();
    });
    this.#screen.drawn = () => {
      const selection = this.#wiring.selection;
      removeButton.show(selection?.line, selection && this.#screen.place(selection.at));
    };
    menu.addEventListener("click", () => {
      if (this.#latest && this.#operable) {
        const { id, difficulty } = this.#latest.stage;
        this.#interrupt(stagePanel(this.#stages, difficulty, id));
      }
    });
    document.addEventListener("visibilitychange", this.#pauseIfHidden);
  }

  /** ステージの一覧と記録を読み、選ぶ画面を開く。一覧を読めなければ、読み直す画面を開く。 */
  async open(): Promise<void> {
    try {
      this.#stages = await game.listStages();
    } catch {
      this.#panel.show(openFailedPanel());
      return;
    }
    await this.#loadRecords();
    this.#panel.show(stagePanel(this.#stages, FIRST_DIFFICULTY));
  }

  /** ステージを始める。進行中のゲームがあれば終わらせる。始められなければ、そのゲームの表示に戻す。 */
  async start(stageId: StageId, seed?: number): Promise<void> {
    const before = this.#latest;
    this.#latest = undefined;
    this.#screen.reset();
    this.#wiring.reset();
    const undo = this.#speed.reset();
    this.#showSpeed(1);
    try {
      await game.startGame(stageId, this.#update, seed);
    } catch (error) {
      if (before) {
        this.#latest = before;
        this.#screen.show(before);
        this.#wiring.update(before);
        undo();
        this.#showSpeed(this.#speed.current);
      }
      // 待つ間に前のゲームが終わっていれば、その結果を示す
      game.catchUp();
      throw error;
    }
  }

  #showSpeed(speed: Speed): void {
    this.#screen.speed = speed;
    this.#hud.showSpeed(speed);
  }

  /** 盤面と速度を操作できるか。 */
  get #operable(): boolean {
    return this.#wiring.playing && !this.#panel.open;
  }

  /** 届いた状態を、すべての表示に反映する。 */
  readonly #update = (snapshot: Snapshot): void => {
    const before = this.#latest?.phase;
    this.#latest = snapshot;
    this.#screen.show(snapshot);
    this.#wiring.update(snapshot);
    this.#hud.show(snapshot);
    if (snapshot.phase === before) return;
    // メニューを開くのと入れ違いに週末などへ進んだら、止めた速度を戻しておく
    this.#speed.restore();
    // 原因のノードが、画面の外に隠れないようにする
    if (snapshot.phase === "GAMEOVER") this.#screen.showAll();
    const recorded = snapshot.phase === "GAMEOVER" && snapshot.challenging;
    if (snapshot.phase === "CLEAR" || recorded) void this.#showResult(snapshot);
    else this.#showPhase(snapshot);
    if (snapshot.phase !== "PLAYING") return;
    if (this.#records?.tutorialSeen === false)
      this.#interrupt(guidePanel(snapshot.stage, isTouchDevice()));
    this.#pauseIfHidden();
  };

  /** 画面が見えない間に進まないように止める。見えるようになっても、再開は遊ぶ人に任せる。 */
  readonly #pauseIfHidden = (): void => {
    if (document.hidden && this.#operable) this.#speed.pause();
  };

  /** 記録を読む。読めなければ理由を出し、`undefined` を返す。 */
  async #loadRecords(): Promise<Records | undefined> {
    try {
      this.#records = await game.loadRecords();
      return this.#records;
    } catch (error) {
      this.#refused(error);
      return undefined;
    }
  }

  /** 記録を読んでから、結果の画面を開く。今回の分は、もう記録に入っている。 */
  async #showResult(snapshot: Snapshot): Promise<void> {
    const { id } = snapshot.stage;
    const before = this.#records;
    const after = await this.#loadRecords();
    if (this.#latest?.phase !== snapshot.phase) return;
    const clear = after?.stages[id];
    const most = after?.challenges[id];
    this.#showPhase(
      snapshot,
      clear && { before: before?.stages[id], after: clear },
      most === undefined ? undefined : { before: before?.challenges[id], after: most },
    );
  }

  /** 進行状態に応じた画面を開く。プレイ中なら閉じる。 */
  #showPhase(snapshot: Snapshot, change?: RecordChange, challenge?: ChallengeChange): void {
    const content = phasePanel(snapshot, this.#stages, change, challenge);
    if (content) this.#panel.show(content);
    else this.#panel.hide();
  }

  /** プレイ中に、ゲームを止めて画面を開く。 */
  #interrupt(content: PanelContent): void {
    this.#wiring.cancel();
    this.#speed.suspend();
    this.#panel.show(content);
  }

  /** 開いていた画面を閉じ、ゲームを元の速度で続ける。 */
  #resume(): void {
    this.#panel.hide();
    this.#speed.restore();
    if (this.#records?.tutorialSeen !== false) return;
    // 残せなくても、起動している間は出し直さない
    this.#records = { ...this.#records, tutorialSeen: true };
    game.markTutorialSeen().catch(this.#refused);
  }

  #act(action: Action): void {
    switch (action.type) {
      case "upgrade":
        this.#attempt(game.chooseUpgrade(action.id), () => {
          // 断られる間に、次の週が始まっていることがある
          if (this.#latest) this.#showPhase(this.#latest);
        });
        break;
      case "start":
        this.#attempt(this.start(action.stageId), () => {
          this.#panel.reopen();
        });
        break;
      case "challenge":
        this.#attempt(game.startChallenge(), () => {
          this.#panel.reopen();
        });
        break;
      case "open":
        this.#panel.hide();
        void this.open();
        break;
      case "stages":
        this.#showStages(this.#latest?.stage.difficulty ?? FIRST_DIFFICULTY);
        break;
      case "difficulty":
        this.#showStages(action.difficulty);
        break;
      case "resume":
        this.#resume();
        break;
    }
  }

  /** その難易度のステージを並べる。プレイ中なら、ゲームに戻れるようにする。 */
  #showStages(difficulty: Difficulty): void {
    const playing = this.#latest?.phase === "PLAYING" ? this.#latest.stage.id : undefined;
    this.#panel.show(stagePanel(this.#stages, difficulty, playing));
  }

  /** 続けて押せないように画面を閉じて待ち、断られたら `reopen` で開き直す。 */
  #attempt(work: Promise<void>, reopen: () => void): void {
    this.#panel.hide();
    work.catch((error: unknown) => {
      this.#refused(error);
      reopen();
    });
  }

  readonly #refused = (error: unknown): void => {
    this.#notice.show(messageOf(error));
  };
}
