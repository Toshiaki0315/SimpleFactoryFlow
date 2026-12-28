/** テストで使うスナップショットの部品。 */
import type { ItemView } from "../src/generated/ItemView";
import type { LineView } from "../src/generated/LineView";
import type { NodeView } from "../src/generated/NodeView";
import type { Snapshot } from "../src/generated/Snapshot";
import type { StageSummary } from "../src/generated/StageSummary";

export function stageOf(changes: Partial<StageSummary> = {}): StageSummary {
  return {
    id: "stage-1",
    name: "町工場",
    feature: null,
    targetShipped: 100,
    difficulty: "EASY",
    flow: ["SUPPLY", "PROCESS", "PACKING", "SHIPPING"],
    ...changes,
  };
}

/** 生産と梱包の間に組立が入る、難のステージ。 */
export function hardStageOf(changes: Partial<StageSummary> = {}): StageSummary {
  return stageOf({
    id: "stage-1-hard",
    difficulty: "HARD",
    flow: ["SUPPLY", "PROCESS", "ASSEMBLY", "PACKING", "SHIPPING"],
    ...changes,
  });
}

export function snapshotOf(changes: Partial<Snapshot> = {}): Snapshot {
  return {
    stage: stageOf(),
    board: { width: 1200, height: 680 },
    phase: "PLAYING",
    challenging: false,
    elapsedSeconds: 0,
    week: 1,
    day: 1,
    daysPerWeek: 7,
    dayProgress: 0,
    shippedCount: 0,
    conveyorStock: 65,
    conveyorTotal: 90,
    averageLineCost: 9,
    normalSpeed: 1,
    beltSpeed: 100,
    maxConnections: 12,
    nodes: [],
    upcoming: null,
    lines: [],
    offers: [],
    overflowedNode: null,
    ...changes,
  };
}

export function nodeOf(changes: Partial<NodeView> = {}): NodeView {
  return {
    id: "n1",
    kind: "SUPPLY",
    x: 200,
    y: 300,
    items: [],
    maxCap: 6,
    overflow: 0,
    warned: false,
    stranded: false,
    shipped: 0,
    emptied: 0,
    lastShipment: null,
    relieved: 0,
    ...changes,
  };
}

export function lineOf(changes: Partial<LineView> = {}): LineView {
  return {
    id: 1,
    from: "n1",
    to: "n2",
    draining: false,
    next: false,
    refund: 5,
    items: [],
    ...changes,
  };
}

export function itemOf(changes: Partial<ItemView> = {}): ItemView {
  return { id: 1, kind: "raw", progress: 0, ...changes };
}
