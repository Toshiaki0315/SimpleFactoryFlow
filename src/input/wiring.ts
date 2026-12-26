import type * as game from "../bridge/game";
import type { Candidate } from "../generated/Candidate";
import type { NodeId } from "../generated/NodeId";
import type { Snapshot } from "../generated/Snapshot";
import { messageOf } from "../ui/messages";
import type { Point } from "../view/board";
import { lineAt, nodeAt } from "../view/hit";
import type { Overlay } from "../view/scene";

/** 配線に使うコマンド。 */
export type WiringCommands = Pick<
  typeof game,
  "connectionCandidates" | "connectNodes" | "removeLine"
>;

interface Drag {
  readonly from: NodeId;
  /** つなげる相手。最初の答えが届くまでは `undefined`。 */
  candidates: readonly Candidate[] | undefined;
  /** 問い合わせた回数。最後の問い合わせの答えだけを使う。 */
  requests: number;
}

/**
 * ポインタの動きを、ラインの接続と撤去に変える。位置はすべて盤面の座標で受け取る。
 *
 * つなげるかどうかは Rust 側に問い合わせ、ここでは判定しない。
 */
export class Wiring {
  readonly #commands: WiringCommands;
  readonly #notify: (message: string) => void;
  #latest: Snapshot | undefined;
  #pointer: Point | undefined;
  #drag: Drag | undefined;

  /** 操作が断られたら、理由を `notify` で知らせる。 */
  constructor(commands: WiringCommands, notify: (message: string) => void) {
    this.#commands = commands;
    this.#notify = notify;
  }

  /** 操作を受け付ける状態か。 */
  get playing(): boolean {
    return this.#latest?.phase === "PLAYING";
  }

  /** ドラッグ中か。 */
  get dragging(): boolean {
    return this.#drag !== undefined;
  }

  /** 画面に重ねて見せる、操作の途中の様子。 */
  get overlay(): Overlay {
    const drag = this.#drag;
    return {
      pointer: this.#pointer,
      drag: drag && { from: drag.from, candidates: drag.candidates },
    };
  }

  /** 新しいゲームに備え、前の盤面を操作できないようにする。 */
  reset(): void {
    this.cancel();
    this.#latest = undefined;
  }

  /** 届いた盤面に合わせる。プレイ中でなくなったら、ドラッグを取り消す。 */
  update(snapshot: Snapshot): void {
    const before = this.#latest;
    this.#latest = snapshot;
    if (!this.playing) this.cancel();
    if (this.#drag && before && affectsCandidates(before, snapshot)) this.#ask(this.#drag);
  }

  /** ボタンを押した。ノードの上ならドラッグを始め、始めたかどうかを返す。 */
  press(point: Point): boolean {
    this.#pointer = point;
    const node = this.#latest && this.playing ? nodeAt(this.#latest, point) : undefined;
    if (!node) return false;
    this.#drag = { from: node.id, candidates: undefined, requests: 0 };
    this.#ask(this.#drag);
    return true;
  }

  move(point: Point): void {
    this.#pointer = point;
  }

  /** ポインタが盤面の外へ出た。 */
  leave(): void {
    this.#pointer = undefined;
  }

  /** ボタンを離した。ドラッグ中で、別のノードの上ならつなぐ。 */
  release(point: Point): void {
    this.#pointer = point;
    const from = this.#drag?.from;
    this.cancel();
    if (from === undefined || !this.#latest) return;
    const to = nodeAt(this.#latest, point)?.id;
    if (to === undefined || to === from) return;
    this.#commands.connectNodes(from, to).catch(this.#refused);
  }

  /** ドラッグを取り消す。 */
  cancel(): void {
    this.#drag = undefined;
  }

  /** その位置のラインの撤去を指示する。 */
  remove(point: Point): void {
    if (!this.#latest || !this.playing || this.#drag) return;
    const line = lineAt(this.#latest, point);
    if (line) this.#commands.removeLine(line.id).catch(this.#refused);
  }

  /** つなげる相手を問い合わせる。前の答えは、新しい答えが届くまで見せておく。 */
  #ask(drag: Drag): void {
    drag.requests += 1;
    const request = drag.requests;
    this.#commands.connectionCandidates(drag.from).then(
      (candidates) => {
        if (request === drag.requests) drag.candidates = candidates;
      },
      (error: unknown) => {
        // 終わったドラッグの失敗は、もう操作に関わらない
        if (request === drag.requests && drag === this.#drag) this.#refused(error);
      },
    );
  }

  readonly #refused = (error: unknown): void => {
    this.#notify(messageOf(error));
  };
}

/** つなげる相手や必要な残量が、変わりうる違いか。 */
function affectsCandidates(before: Snapshot, after: Snapshot): boolean {
  return (
    before.nodes.length !== after.nodes.length ||
    before.conveyorStock !== after.conveyorStock ||
    before.maxConnections !== after.maxConnections ||
    before.lines.length !== after.lines.length ||
    before.lines.some((line, i) => {
      const other = after.lines[i];
      return line.id !== other?.id || line.draining !== other.draining;
    })
  );
}
