import { describe, expect, test } from "vitest";

import { lineOf, nodeOf, snapshotOf } from "../../tests/snapshot";
import type { Snapshot } from "../generated/Snapshot";
import { NODE_RADIUS } from "./board";
import { Effects } from "./effects";

/** 状態を順に届け、今見せているものを返す。 */
function after(...snapshots: Snapshot[]): Effects {
  const effects = new Effects();
  for (const snapshot of snapshots) effects.push(snapshot);
  return effects;
}

/** 出荷ノード1つの、出荷した数。 */
function shipped(count: number): Snapshot {
  return snapshotOf({ nodes: [nodeOf({ id: "t1", kind: "SHIPPING", shipped: count })] });
}

/** 効いた回数だけが違う、2つのノード。 */
function relieved(count: number): Snapshot {
  return snapshotOf({
    nodes: [nodeOf({ id: "n1", x: 200, y: 300, relieved: count }), nodeOf({ id: "n2", x: 500 })],
  });
}

const ends = [nodeOf({ id: "n1", x: 100, y: 200 }), nodeOf({ id: "n2", x: 300, y: 500 })];

/** ライン2本のうち、`left` に挙げた ID だけが残る盤面。 */
function withLines(left: number[], draining = false): Snapshot {
  const lines = [
    lineOf({ id: 1, refund: 12, draining }),
    lineOf({ id: 2, from: "n2", to: "n1", refund: 7 }),
  ];
  return snapshotOf({ nodes: ends, lines: lines.filter(({ id }) => left.includes(id)) });
}

describe("出荷の「+1」", () => {
  test("出荷したノードの右上に出す", () => {
    const { floats } = after(shipped(4), shipped(5)).shapes;
    expect(floats).toHaveLength(1);
    expect(floats[0]).toMatchObject({ text: "+1", progress: 0 });
    expect(floats[0]?.x).toBeGreaterThan(200 + NODE_RADIUS);
    expect(floats[0]?.y).toBeLessThan(300);
  });

  test("数が変わらなければ、出さない", () => {
    expect(after(shipped(4), shipped(4)).shapes.floats).toEqual([]);
  });

  test("一度に増えた分は、まとめて出す", () => {
    expect(after(shipped(4), shipped(10)).shapes.floats).toMatchObject([{ text: "+6" }]);
  });

  test("続けて出荷したら重ねず、前の表示と入れ替える", () => {
    const effects = after(shipped(4), shipped(5));
    effects.advance(0.4);
    effects.push(shipped(6));
    expect(effects.shapes.floats).toMatchObject([{ text: "+1", progress: 0 }]);
  });

  test("ノードごとに出す", () => {
    const both = (count: number) =>
      snapshotOf({
        nodes: [nodeOf({ id: "t1", shipped: count }), nodeOf({ id: "t2", x: 900, shipped: count })],
      });
    expect(after(both(0), both(1)).shapes.floats).toHaveLength(2);
  });
});

describe("撤去で返った残量", () => {
  test("消えたラインの真ん中に出す", () => {
    const { floats } = after(withLines([1, 2]), withLines([2])).shapes;
    expect(floats).toEqual([{ x: 200, y: 350, text: "残量 +12", progress: 0 }]);
  });

  test("流れ切るのを待つ間は、出さない", () => {
    const { floats } = after(withLines([1, 2]), withLines([1, 2], true)).shapes;
    expect(floats).toEqual([]);
  });

  test("同時に消えたら、それぞれに出す", () => {
    const { floats } = after(withLines([1, 2]), withLines([])).shapes;
    expect(floats.map(({ text }) => text)).toEqual(["残量 +12", "残量 +7"]);
  });
});

describe("線の効果の輪", () => {
  test("効いた回数が増えたノードに出す", () => {
    const { floats, pulses } = after(relieved(0), relieved(1)).shapes;
    expect(pulses).toEqual([{ x: 200, y: 300, progress: 0 }]);
    expect(floats).toEqual([]);
  });

  test("回数が変わらなければ、出さない", () => {
    expect(after(relieved(1), relieved(1)).shapes.pulses).toEqual([]);
  });
});

describe("集荷のトラック", () => {
  test("集荷のあったノードから去り、見せ終えたら消える", () => {
    const visited = (visits: number) => {
      const truck = { wait: 8, visits, brought: 0, moved: 6 };
      return snapshotOf({ nodes: [nodeOf({ kind: "SHIPPING", truck })] });
    };
    const effects = after(visited(0), visited(1));
    expect(effects.shapes.trucks).toMatchObject([{ away: 0, moving: { progress: 0 } }]);
    effects.advance(1);
    expect(effects.shapes.trucks).toEqual([]);
  });
});

describe("手応えの長さ", () => {
  test("1秒の間だけ見せる", () => {
    const effects = after(shipped(0), shipped(1));
    effects.push({ ...shipped(1), nodes: relieved(0).nodes });
    effects.push({ ...shipped(1), nodes: relieved(1).nodes });
    effects.advance(0.25);
    expect(effects.shapes.floats[0]?.progress).toBeCloseTo(0.25);
    expect(effects.shapes.pulses[0]?.progress).toBeCloseTo(0.25);
    effects.advance(0.7);
    expect(effects.shapes.floats).toHaveLength(1);
    expect(effects.shapes.pulses).toHaveLength(1);
    effects.advance(0.1);
    expect(effects.shapes).toEqual({ floats: [], pulses: [], trucks: [] });
  });

  test("最初に届いた状態と、新しく出たノードでは、何も出さない", () => {
    const first = snapshotOf({ nodes: [nodeOf({ shipped: 3, relieved: 2 })] });
    expect(after(first).shapes).toEqual({ floats: [], pulses: [], trucks: [] });
    expect(after(snapshotOf(), first).shapes).toEqual({ floats: [], pulses: [], trucks: [] });
  });
});
