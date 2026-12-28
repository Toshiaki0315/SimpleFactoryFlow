import type { Snapshot } from "../generated/Snapshot";

/** 出荷した個数。 */
export function countText(count: number): string {
  return `${count.toString()}個`;
}

/** 今の出荷数。目標があれば添える。限界に挑戦の間は、目標がない。 */
export function shippedText({ challenging, shippedCount, stage }: Snapshot): string {
  return challenging
    ? countText(shippedCount)
    : `${shippedCount.toString()} / ${stage.targetShipped.toString()}`;
}
