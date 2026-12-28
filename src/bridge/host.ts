import type { Snapshot } from "../generated/Snapshot";
import type { StageId } from "../generated/StageId";

/** Rust 側のコマンドの呼び方。アプリと Web 版で違う。 */
export interface Host {
  /** コマンドを呼び、戻り値を返す。断られたら、Rust の決めた理由で失敗する。 */
  invoke<T>(command: string, args?: Record<string, unknown>): Promise<T>;
  /** ゲームを始め、状態が変わるたびに `onSnapshot` を呼ぶ。`seed` を省くと、毎回違う展開になる。 */
  start(args: StartArgs, onSnapshot: (snapshot: Snapshot) => void): Promise<void>;
}

export interface StartArgs {
  readonly stageId: StageId;
  readonly seed?: number | undefined;
}
