/**
 * Rust 側のコマンドを呼ぶ窓口。
 *
 * 操作が断られたときは、Rust が返した `GameError` で失敗する。
 */
import { Channel, invoke } from "@tauri-apps/api/core";

import type { Candidate } from "../generated/Candidate";
import type { LineId } from "../generated/LineId";
import type { NodeId } from "../generated/NodeId";
import type { Records } from "../generated/Records";
import type { Removal } from "../generated/Removal";
import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import type { StageId } from "../generated/StageId";
import type { StageSummary } from "../generated/StageSummary";
import type { Upgrade } from "../generated/Upgrade";

/** 1回分のゲームの受け口。 */
interface Receiver {
  readonly onSnapshot: (snapshot: Snapshot) => void;
  /** 次のゲームを始める間に届いた、最後の状態。 */
  missed: Snapshot | undefined;
}

/** 進行中のゲームの受け口。 */
let latest: Receiver | undefined;

/** 選べるステージの一覧を、表示する順に返す。 */
export function listStages(): Promise<StageSummary[]> {
  return invoke("list_stages");
}

/**
 * ゲームを1倍速で始める。前のゲームは終わる。始められなければ、前のゲームが続く。
 * 待つ間に前のゲームから届いた状態は、`catchUp` で受け取る。
 *
 * 状態が変わるたびに `onSnapshot` を呼ぶ。`seed` を省くと、毎回違う展開になる。
 */
export async function startGame(
  stageId: StageId,
  onSnapshot: (snapshot: Snapshot) => void,
  seed?: number,
): Promise<void> {
  const receiver: Receiver = { onSnapshot, missed: undefined };
  const channel = new Channel<Snapshot>((snapshot) => {
    // 送信済みだった前のゲームの分が、始めたあとに届くことがある
    if (receiver === latest) onSnapshot(snapshot);
    else receiver.missed = snapshot;
  });
  const previous = latest;
  latest = receiver;
  try {
    await invoke("start_game", { stageId, seed, onSnapshot: channel });
  } catch (error) {
    if (latest === receiver) latest = previous;
    throw error;
  }
}

/**
 * 次のゲームを始められなかったとき、待つ間に届いていた、続いているゲームの最新の状態を伝える。
 *
 * なければ何もしない。
 */
export function catchUp(): void {
  const receiver = latest;
  if (!receiver?.missed) return;
  const { missed } = receiver;
  receiver.missed = undefined;
  receiver.onSnapshot(missed);
}

/** 再生速度を変える。0 は一時停止。 */
export function setSpeed(speed: Speed): Promise<void> {
  return invoke("set_speed", { speed });
}

/** 接続できる相手と、必要な残量の一覧を返す。 */
export function connectionCandidates(fromId: NodeId): Promise<Candidate[]> {
  return invoke("connection_candidates", { fromId });
}

/** ラインを引く。撤去中の区間なら、撤去を取り消す。 */
export function connectNodes(fromId: NodeId, toId: NodeId): Promise<LineId> {
  return invoke("connect_nodes", { fromId, toId });
}

/** ラインの撤去を指示し、その場で完了したか、流れ切るのを待つかを返す。 */
export function removeLine(lineId: LineId): Promise<Removal> {
  return invoke("remove_line", { lineId });
}

/** 週末のカイゼンを選び、次の週を始める。 */
export function chooseUpgrade(upgradeId: Upgrade): Promise<void> {
  return invoke("choose_upgrade", { upgradeId });
}

/** クリアしたゲームをそのまま続け、限界に挑戦する。 */
export function startChallenge(): Promise<void> {
  return invoke("start_challenge");
}

/** 初回案内を見たことを残す。書けなければ、`StorageError` で失敗する。 */
export function markTutorialSeen(): Promise<void> {
  return invoke("mark_tutorial_seen");
}

/** 保存してある記録を返す。書けていない記録があれば、`StorageError` で失敗する。 */
export function loadRecords(): Promise<Records> {
  return invoke("load_records");
}
