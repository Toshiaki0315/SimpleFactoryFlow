/** 選択や結果の画面に、何を出すかを決める。 */
import type { Difficulty } from "../generated/Difficulty";
import type { NodeId } from "../generated/NodeId";
import type { NodeKind } from "../generated/NodeKind";
import type { Offer } from "../generated/Offer";
import type { Snapshot } from "../generated/Snapshot";
import type { StageId } from "../generated/StageId";
import type { StageRecord } from "../generated/StageRecord";
import type { StageSummary } from "../generated/StageSummary";
import type { Upgrade } from "../generated/Upgrade";
import { NODE_NAMES } from "../view/scene";
import { DIFFICULTIES, stageTitle } from "./difficulty";
import { countText, shippedText } from "./shipped";

/** 画面のボタンで行うこと。 */
export type Action =
  | { readonly type: "upgrade"; readonly id: Upgrade }
  | { readonly type: "start"; readonly stageId: StageId }
  | { readonly type: "challenge" }
  | { readonly type: "stages" }
  | { readonly type: "difficulty"; readonly difficulty: Difficulty }
  | { readonly type: "open" }
  | { readonly type: "resume" };

export interface Choice {
  readonly label: string;
  /** 名前に添える説明。改行で行を分ける。 */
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

/** 押したほうに切り替わる、ボタンの並び。 */
interface Toggle {
  readonly label: string;
  /** 選んでいるほうの説明。 */
  readonly detail: string;
  readonly options: readonly {
    readonly label: string;
    /** 読み上げる名前。 */
    readonly reading: string;
    readonly pressed: boolean;
    readonly action: Action;
  }[];
}

/** ダイアログに出す内容。 */
export interface PanelContent {
  readonly tone: "plain" | "good" | "bad";
  /** 見出しの上に添える短い文。 */
  readonly kicker: string;
  readonly title: string;
  readonly facts: readonly Fact[];
  readonly notes?: readonly Note[];
  readonly toggle?: Toggle;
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

/** 今のステージの、限界に挑戦の最多出荷数。初めての挑戦なら、前の記録はない。 */
export interface ChallengeChange {
  readonly before: number | undefined;
  readonly after: number;
}

/**
 * ゲームの進行状態に応じて出す内容を決める。プレイ中は `undefined`。
 *
 * `change` と `challenge` は結果の画面で使う。なければ、その記録を出さない。
 */
export function phasePanel(
  snapshot: Snapshot,
  stages: readonly StageSummary[],
  change?: RecordChange,
  challenge?: ChallengeChange,
): PanelContent | undefined {
  switch (snapshot.phase) {
    case "PLAYING":
      return undefined;
    case "UPGRADE":
      return upgradePanel(snapshot);
    case "CLEAR":
      return clearPanel(snapshot, stages, change, challenge);
    case "GAMEOVER":
      return gameOverPanel(snapshot, stages, challenge);
  }
}

/** 初めて遊ぶときの案内。`stage` は、始めたステージ。`touch` は、指で操作する端末か。 */
export function guidePanel({ flow }: StageSummary, touch = false): PanelContent {
  return {
    tone: "plain",
    kicker: "はじめての方へ",
    title: "遊び方",
    facts: [],
    notes: [
      {
        label: "線をつなぐ",
        detail: `工程から次の工程へドラッグします。${flowText(flow)}の順です。`,
      },
      { label: "分岐する", detail: "1つの工程から2本以上つなぐと、物資を順番に振り分けます。" },
      {
        label: "撤去する",
        detail: touch
          ? "線をタップし、出てきたボタンを押します。使った残量は戻ります。"
          : "線の上で右クリック（2本指クリック）か、Shift+クリック。使った残量は戻ります。",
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
export function stagePanel(
  stages: readonly StageSummary[],
  difficulty: Difficulty,
  playing?: StageId,
): PanelContent {
  const choices = stages.filter((stage) => stage.difficulty === difficulty);
  return {
    tone: "plain",
    kicker: "Simple Factory Flow",
    title: "ステージを選んでください",
    facts: [],
    toggle: {
      label: "難易度",
      detail: flowText(choices[0]?.flow ?? []),
      options: [...new Set(stages.map((stage) => stage.difficulty))].map((each) => ({
        ...DIFFICULTIES[each],
        pressed: each === difficulty,
        action: { type: "difficulty", difficulty: each },
      })),
    },
    cards: choices.map((stage, index) => ({
      label: `${(index + 1).toString()} ${stage.name}`,
      detail:
        `目標 ${stage.targetShipped.toString()}個` +
        (stage.id === playing ? "（やり直す）" : "") +
        (stage.feature === null ? "" : `\n${stage.feature}`),
      action: { type: "start", stageId: stage.id },
    })),
    buttons: playing === undefined ? [] : [{ label: "ゲームに戻る", action: { type: "resume" } }],
  };
}

/** 物資の通る工程を、順に書く。 */
function flowText(flow: readonly NodeKind[]): string {
  return flow.map((kind) => NODE_NAMES[kind]).join(" → ");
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

/** 残量に掛ける倍率を、割引として示す。0.85 なら「15%引き」。 */
function percentOff(multiplier: number): string {
  return `${Math.round((1 - multiplier) * 100).toString()}%引き`;
}

/** カイゼンの名称と効果。 */
function describe(offer: Offer): { label: string; detail: string } {
  switch (offer.id) {
    case "conveyor_stock":
      return { label: "コンベア増強", detail: `残量 +${offer.stock.toString()}` };
    case "express_belt":
      return {
        label: "高速コンベア",
        detail: `搬送の速さ ×${offer.factor.toString()}、線に使う残量 ${percentOff(offer.cost)}（今の線も）`,
      };
    case "process_boost":
      return {
        label: "工程スピードUP",
        detail: `${offer.kinds.map((kind) => NODE_NAMES[kind]).join("と")}の速さ ×${offer.factor.toString()}`,
      };
    case "buffer_expand":
      return {
        label: "一時保管バッファ増設",
        detail: `各ノードの保管上限 +${offer.cap.toString()}`,
      };
    case "extra_truck":
      return {
        label: "追加出荷トラック",
        detail: `どの出荷にも、トラック +${offer.trucks.toString()}台`,
      };
  }
}

function clearPanel(
  snapshot: Snapshot,
  stages: readonly StageSummary[],
  change: RecordChange | undefined,
  challenge: ChallengeChange | undefined,
): PanelContent {
  const next = siblings(snapshot, stages)[indexOf(snapshot, stages) + 1];
  return {
    tone: "good",
    kicker: stageName(snapshot, stages),
    title: "目標の出荷数を達成しました",
    facts: [
      { label: "クリアタイム", value: timeText(snapshot.elapsedSeconds) },
      ...(change ? [bestFact(change, snapshot.elapsedSeconds)] : []),
      shippedFact(snapshot),
      ...(challenge ? [{ label: "挑戦の最多出荷数", value: countText(challenge.after) }] : []),
    ],
    cards: [],
    buttons: [
      ...(next
        ? [{ label: "次のステージへ", action: { type: "start", stageId: next.id } } as const]
        : []),
      retry(snapshot),
      { label: "このまま限界に挑戦", action: { type: "challenge" } },
      CHOOSE_STAGE,
    ],
  };
}

function gameOverPanel(
  snapshot: Snapshot,
  stages: readonly StageSummary[],
  challenge: ChallengeChange | undefined,
): PanelContent {
  const cause = findNode(snapshot, snapshot.overflowedNode);
  return {
    tone: "bad",
    kicker: stageName(snapshot, stages) + (snapshot.challenging ? " 限界に挑戦" : ""),
    title: "工程がパンクしました",
    facts: [
      ...(cause ? [{ label: "原因の工程", value: NODE_NAMES[cause.kind] }] : []),
      shippedFact(snapshot),
      ...(challenge ? [mostFact(challenge, snapshot.shippedCount)] : []),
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

/** 今のステージと同じ難易度のステージ。 */
function siblings({ stage }: Snapshot, stages: readonly StageSummary[]): readonly StageSummary[] {
  return stages.filter(({ difficulty }) => difficulty === stage.difficulty);
}

function indexOf(snapshot: Snapshot, stages: readonly StageSummary[]): number {
  return siblings(snapshot, stages).findIndex(({ id }) => id === snapshot.stage.id);
}

function stageName(snapshot: Snapshot, stages: readonly StageSummary[]): string {
  return `ステージ${(indexOf(snapshot, stages) + 1).toString()} ${stageTitle(snapshot.stage)}`;
}

function shippedFact(snapshot: Snapshot): Fact {
  return { label: "出荷数", value: shippedText(snapshot) };
}

/** 限界に挑戦の最多出荷数。 */
function mostFact({ before, after }: ChallengeChange, shipped: number): Fact {
  // 最多は、同時に動く別のアプリが増やしていることもある
  const renewed = before !== undefined && after > before && shipped >= after;
  return { label: renewed ? "最多出荷数更新" : "最多出荷数", value: countText(after) };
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
