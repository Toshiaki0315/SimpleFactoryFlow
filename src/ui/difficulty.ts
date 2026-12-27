/** 難易度の名前。 */
import type { Difficulty } from "../generated/Difficulty";
import type { StageSummary } from "../generated/StageSummary";

/** 画面に出す名前と、1文字では伝わらない読み上げの名前。 */
export const DIFFICULTIES: Record<
  Difficulty,
  { readonly label: string; readonly reading: string }
> = {
  EASY: { label: "易", reading: "易しい" },
  HARD: { label: "難", reading: "難しい" },
};

/** 難易度を添えた、ステージの名前。 */
export function stageTitle({ name, difficulty }: StageSummary): string {
  return `${name}（${DIFFICULTIES[difficulty].label}）`;
}
