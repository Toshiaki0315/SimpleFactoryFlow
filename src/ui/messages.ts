import type { GameError } from "../generated/GameError";
import type { StorageError } from "../generated/StorageError";

type Refusal = GameError | StorageError;

const MESSAGES: Record<Refusal["kind"], string> = {
  unknown_stage: "ステージが見つかりません",
  not_playing: "今は操作できません",
  not_upgrading: "今はカイゼンを選べません",
  not_cleared: "クリアしたあとにだけ挑戦できます",
  not_offered: "そのカイゼンは選べません",
  unknown_node: "ノードが見つかりません",
  unknown_line: "ラインはもうありません",
  already_removing: "すでに撤去中です",
  same_node: "同じノードにはつなげません",
  wrong_order: "つなげるのは次の工程だけです（仕入れ → 生産 → 梱包 → 出荷）",
  already_connected: "すでにつながっています",
  too_many_lines: "接続数が上限に達しています",
  not_enough_stock: "コンベアの残量が足りません",
  save_failed: "記録を保存できませんでした",
  read_failed: "記録を読めませんでした。遊べますが、今回の記録は残りません",
};

/** 操作が断られた理由を、画面に出す文にする。 */
export function messageOf(error: unknown): string {
  if (!isRefusal(error)) return "操作できませんでした";
  const message = MESSAGES[error.kind];
  return "required" in error ? `${message}（必要 ${error.required.toString()}）` : message;
}

function isRefusal(error: unknown): error is Refusal {
  if (typeof error !== "object" || error === null || !("kind" in error)) return false;
  return typeof error.kind === "string" && Object.hasOwn(MESSAGES, error.kind);
}
