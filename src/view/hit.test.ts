import { describe, expect, test } from "vitest";

import { lineOf, nodeOf, snapshotOf } from "../../tests/snapshot";
import { NODE_RADIUS } from "./board";
import { lineAt, nodeAt } from "./hit";

const nodes = [
  nodeOf({ id: "n1", x: 100, y: 100 }),
  nodeOf({ id: "n2", x: 500, y: 100 }),
  nodeOf({ id: "n3", x: 500, y: 500 }),
  nodeOf({ id: "n4", x: 100, y: 500 }),
];

describe("ノードの当たり判定", () => {
  const board = snapshotOf({ nodes });

  test("縁の少し外まで拾う", () => {
    expect(nodeAt(board, { x: 100, y: 100 })?.id).toBe("n1");
    expect(nodeAt(board, { x: 500, y: 100 + NODE_RADIUS + 8 })?.id).toBe("n2");
  });

  test("図形を小さくしても、押せる範囲は中心から 38px まで残す", () => {
    expect(nodeAt(board, { x: 138, y: 100 })?.id).toBe("n1");
    expect(nodeAt(board, { x: 139, y: 100 })).toBeUndefined();
  });

  test("離れていれば拾わない", () => {
    expect(nodeAt(board, { x: 100 + NODE_RADIUS + 20, y: 100 })).toBeUndefined();
  });
});

describe("ラインの当たり判定", () => {
  const board = snapshotOf({
    nodes,
    lines: [lineOf({ id: 1, from: "n1", to: "n3" }), lineOf({ id: 2, from: "n4", to: "n2" })],
  });

  test("帯の少し外まで拾い、離れていれば拾わない", () => {
    expect(lineAt(board, { x: 200, y: 212 })?.id).toBe(1);
    expect(lineAt(board, { x: 200, y: 300 })).toBeUndefined();
  });

  test("交差の近くでは、一番近いものを選ぶ", () => {
    expect(lineAt(board, { x: 309, y: 307 })?.id).toBe(1);
    expect(lineAt(board, { x: 309, y: 293 })?.id).toBe(2);
  });

  test("端を越えた延長上では拾わない", () => {
    const short = snapshotOf({ nodes, lines: [lineOf({ id: 1, from: "n1", to: "n2" })] });
    expect(lineAt(short, { x: 550, y: 100 })).toBeUndefined();
    expect(lineAt(short, { x: 50, y: 100 })).toBeUndefined();
  });

  test("ノードの上では、どのラインか決まらないので拾わない", () => {
    expect(lineAt(board, { x: 110, y: 110 })).toBeUndefined();
    expect(lineAt(board, { x: 100 + NODE_RADIUS, y: 100 + NODE_RADIUS })?.id).toBe(1);
  });

  test("ノードのないラインは無視する", () => {
    const broken = snapshotOf({ nodes: [], lines: [lineOf()] });
    expect(lineAt(broken, { x: 0, y: 0 })).toBeUndefined();
  });
});

test("届く範囲を広げても、ノードの上と、一番近いラインを選ぶことは変わらない", () => {
  const [a, b, c] = [
    nodeOf({ id: "a", x: 0, y: 0 }),
    nodeOf({ id: "b", x: 400, y: 0 }),
    nodeOf({ id: "c", x: 400, y: 100 }),
  ];
  const board = snapshotOf({
    nodes: [a, b, c],
    lines: [lineOf({ id: 1, from: "a", to: "b" }), lineOf({ id: 2, from: "a", to: "c" })],
  });
  expect(lineAt(board, { x: 200, y: -30 })).toBeUndefined();
  expect(lineAt(board, { x: 200, y: -30 }, 40)?.id).toBe(1);
  expect(lineAt(board, { x: 200, y: 40 }, 60)?.id).toBe(2);
  expect(lineAt(board, { x: 10, y: 0 }, 60)).toBeUndefined();
});
