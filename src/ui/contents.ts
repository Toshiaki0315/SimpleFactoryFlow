/** 選択や結果の画面に、何を出すかを決める。 */
import type { NodeId } from "../generated/NodeId";
import type { Offer } from "../generated/Offer";
import type { Snapshot } from "../generated/Snapshot";
import type { StageId } from "../generated/StageId";
import type { StageRecord } from "../generated/StageRecord";
import type { StageSummary } from "../generated/StageSummary";
import type { Upgrade } from "../generated/Upgrade";
import { NODE_NAMES } from "../view/scene";

/** 画面のボタンで行うこと。 */
export type Action =
  | { readonly type: "upgrade"; readonly id: Upgrade }
  | { readonly type: "start"; readonly stageId: StageId }
  | { readonly type: "stages" }
  | { readonly type: "open" }
  | { readonly type: "resume" };

export interface Choice {
  readonly label: string;
  /** 名前に添える説明。 */
  readonly detail?: string;
  readonly action: Action;
}

interface Fact {
  readonly label: string;
  readonly value: string;
}

/** 順番のある説明。 */
interface Note {
  readonly label: string;
  readonly detail: string;
}

/** ダイアログに出す内容。 */
export interface PanelContent {
  readonly tone: "plain" | "good" | "bad";
  /** 見出しの上に添える短い文。 */
  readonly kicker: string;
  readonly title: string;
  readonly facts: readonly Fact[];
  readonly notes?: readonly Note[];
  /** 説明つきの大きな選択肢。 */
  readonly cards: readonly Choice[];
  /** 下に並べるボタン。先頭を目立たせる。 */
  readonly buttons: readonly Choice[];
  /** 盤面を隠さないように、寄せる側。なければ中央に置く。 */
  readonly side?: "left" | "right";
}

const CHOOSE_STAGE: Choice = { label: "ステージを選ぶ", action: { type: "stages" } };

/** 今のステージの、クリアする前とあとの記録。初めてのクリアなら、前の記録はない。 */
export interface RecordChange {
  readonly before: StageRecord | undefined;
  readonly after: StageRecord;
}

/**
 * ゲームの進行状態に応じて出す内容を決める。プレイ中は `undefined`。
 *
 * `change` はクリアの画面で使う。なければ、自己ベストを出さない。
 */
export function phasePanel(
  snapshot: Snapshot,
  stages: readonly StageSummary[],
  change?: RecordChange,
): PanelContent | undefined {
  switch (snapshot.phase) {
    case "PLAYING":
      return undefined;
    case "UPGRADE":
      return upgradePanel(snapshot);
    case "CLEAR":
      return clearPanel(snapshot, stages, change);
    case "GAMEOVER":
      return gameOverPanel(snapshot, stages);
  }
}

/** 初めて遊ぶときの案内。 */
export function guidePanel(): PanelContent {
  return {
    tone: "plain",
    kicker: "はじめての方へ",
    title: "遊び方",
    facts: [],
    notes: [
      {
        label: "線をつなぐ",
        detail: "工程から次の工程へドラッグします。仕入れ → 生産 → 梱包 → 出荷の順につなげます。",
      },
      { label: "分岐する", detail: "1つの工程から2本以上つなぐと、物資を順番に振り分けます。" },
      {
        label: "撤去する",
        detail: "線の上で右クリック（2本指クリック）か、Shift+クリック。使った残量は戻ります。",
      },
    ],
    cards: [],
    buttons: [{ label: "はじめる", action: { type: "resume" } }],
  };
}

/** 起動時に、ステージの一覧を読めなかったとき。 */
export function openFailedPanel(): PanelContent {
  return {
    tone: "bad",
    kicker: "Simple Factory Flow",
    title: "ステージを読み込めません",
    facts: [],
    cards: [],
    buttons: [{ label: "もう一度", action: { type: "open" } }],
  };
}

/** ステージの選択。`playing` は、プレイ中に開いたときの今のステージ。 */
export function stagePanel(stages: readonly StageSummary[], playing?: StageId): PanelContent {
  return {
    tone: "plain",
    kicker: "Simple Factory Flow",
    title: "ステージを選んでください",
    facts: [],
    cards: stages.map((stage, index) => ({
      label: `${(index + 1).toString()} ${stage.name}`,
      detail:
        `目標 ${stage.targetShipped.toString()}個` + (stage.id === playing ? "（やり直す）" : ""),
      action: { type: "start", stageId: stage.id },
    })),
    buttons: playing === undefined ? [] : [{ label: "ゲームに戻る", action: { type: "resume" } }],
  };
}

function upgradePanel({ week, offers }: Snapshot): PanelContent {
  return {
    tone: "plain",
    kicker: `${week.toString()}週目が終わりました`,
    title: "週末カイゼンを1つ選んでください",
    facts: [],
    cards: offers.map((offer) => ({
      ...describe(offer),
      action: { type: "upgrade", id: offer.id },
    })),
    buttons: [],
  };
}

/** カイゼンの名称と効果。 */
function describe(offer: Offer): { label: string; detail: string } {
  switch (offer.id) {
    case "conveyor_stock":
      return {
        label: "コンベア増強",
        detail: `残量 +${offer.stock.toString()}、接続数の上限 +${offer.connections.toString()}`,
      };
    case "express_belt":
      return { label: "高速コンベア", detail: `搬送の速さ ×${offer.factor.toString()}` };
    case "process_boost":
      return { label: "工程スピードUP", detail: `生産と梱包の速さ ×${offer.factor.toString()}` };
    case "buffer_expand":
      return {
        label: "一時保管バッファ増設",
        detail: `各ノードの保管上限 +${offer.cap.toString()}`,
      };
    case "extra_truck":
      return { label: "追加出荷トラック", detail: `出荷の速さ ×${offer.factor.toString()}` };
  }
}

function clearPanel(
  snapshot: Snapshot,
  stages: readonly StageSummary[],
  change: RecordChange | undefined,
): PanelContent {
  const next = stages[indexOf(snapshot, stages) + 1];
  return {
    tone: "good",
    kicker: stageName(snapshot, stages),
    title: "目標の出荷数を達成しました",
    facts: [
      { label: "クリアタイム", value: timeText(snapshot.elapsedSeconds) },
      ...(change ? [bestFact(change, snapshot.elapsedSeconds)] : []),
      shippedFact(snapshot),
    ],
    cards: [],
    buttons: [
      ...(next
        ? [{ label: "次のステージへ", action: { type: "start", stageId: next.id } } as const]
        : []),
      retry(snapshot),
      CHOOSE_STAGE,
    ],
  };
}

function gameOverPanel(snapshot: Snapshot, stages: readonly StageSummary[]): PanelContent {
  const cause = findNode(snapshot, snapshot.overflowedNode);
  return {
    tone: "bad",
    kicker: stageName(snapshot, stages),
    title: "工程がパンクしました",
    facts: [
      ...(cause ? [{ label: "原因の工程", value: NODE_NAMES[cause.kind] }] : []),
      shippedFact(snapshot),
    ],
    cards: [],
    buttons: [retry(snapshot), CHOOSE_STAGE],
    side: cause && cause.x > snapshot.board.width / 2 ? "left" : "right",
  };
}

function findNode(snapshot: Snapshot, id: NodeId | null) {
  return snapshot.nodes.find((node) => node.id === id);
}

function retry({ stage }: Snapshot): Choice {
  return { label: "もう一度", action: { type: "start", stageId: stage.id } };
}

function indexOf({ stage }: Snapshot, stages: readonly StageSummary[]): number {
  return stages.findIndex(({ id }) => id === stage.id);
}

function stageName(snapshot: Snapshot, stages: readonly StageSummary[]): string {
  return `ステージ${(indexOf(snapshot, stages) + 1).toString()} ${snapshot.stage.name}`;
}

function shippedFact({ shippedCount, stage }: Snapshot): Fact {
  return {
    label: "出荷数",
    value: `${shippedCount.toString()} / ${stage.targetShipped.toString()}`,
  };
}

function bestFact({ before, after }: RecordChange, seconds: number): Fact {
  const best = after.bestTimeSeconds;
  // 最短は、同時に動く別のアプリが縮めていることもある
  const renewed = before !== undefined && best < before.bestTimeSeconds && seconds <= best;
  return { label: renewed ? "自己ベスト更新" : "自己ベスト", value: timeText(best) };
}

/** 秒の端数を切り捨てて、「2分05秒」の形にする。 */
function timeText(seconds: number): string {
  const whole = Math.floor(seconds);
  const rest = (whole % 60).toString().padStart(2, "0");
  return `${Math.floor(whole / 60).toString()}分${rest}秒`;
}
