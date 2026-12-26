import { describe, expect, test } from "vitest";

import { itemOf, lineOf, nodeOf, snapshotOf } from "../../tests/snapshot";
import type { ItemKind } from "../generated/ItemKind";
import type { NodeKind } from "../generated/NodeKind";
import type { Snapshot } from "../generated/Snapshot";
import { NODE_RADIUS } from "./board";
import { type Overlay, sceneOf } from "./scene";

const from = nodeOf({ id: "n1", x: 100, y: 100 });
const right = nodeOf({ id: "n2", x: 500, y: 100 });
const below = nodeOf({ id: "n3", x: 100, y: 500 });
const nodes = [from, right, below];

describe("ライン", () => {
  test("送り元と送り先の中心を結ぶ", () => {
    const { lines } = sceneOf(snapshotOf({ nodes, lines: [lineOf({ from: "n1", to: "n3" })] }));
    expect(lines).toMatchObject([
      { from: { x: 100, y: 100 }, to: { x: 100, y: 500 }, draining: false },
    ]);
  });

  test("続けて引いたラインは色が違い、ほかのラインを撤去しても色は変わらない", () => {
    const [first, second] = [lineOf({ id: 1, to: "n2" }), lineOf({ id: 2, to: "n3" })];
    const before = sceneOf(snapshotOf({ nodes, lines: [first, second] })).lines;
    const after = sceneOf(snapshotOf({ nodes, lines: [second] })).lines;
    expect(before[0]?.color).not.toBe(before[1]?.color);
    expect(after[0]?.color).toBe(before[1]?.color);
  });

  test("何本引いても色が決まる", () => {
    const lines = Array.from({ length: 40 }, (_, id) => lineOf({ id }));
    const colors = sceneOf(snapshotOf({ nodes, lines })).lines.map((line) => line.color);
    expect(colors).toHaveLength(40);
    for (const color of colors) expect(color).toMatch(/^#[0-9a-f]{6}$/);
  });

  test("撤去中のラインには、矢印を付けない", () => {
    const scene = sceneOf(snapshotOf({ nodes, lines: [lineOf({ draining: true })] }));
    expect(scene.lines).toMatchObject([{ draining: true }]);
    expect(scene.arrows).toEqual([]);
  });
});

describe("次に流れるラインの矢印", () => {
  const next = lineOf({ id: 1, to: "n2", next: true });
  const other = lineOf({ id: 2, to: "n3" });

  test("ラインの根元に、送り先を向けて、ラインと同じ色で置く", () => {
    const { arrows, lines } = sceneOf(snapshotOf({ nodes, lines: [next, other] }));
    expect(arrows).toHaveLength(2);
    expect(arrows[0]).toMatchObject({ y: 100, angle: 0, color: lines[0]?.color });
    expect(arrows[1]).toMatchObject({ angle: Math.PI / 2, color: lines[1]?.color });
    expect(arrows[1]?.x).toBeCloseTo(100);
    // ノードに隠れず、離れすぎない
    expect(arrows[0]?.x).toBeGreaterThan(100 + NODE_RADIUS);
    expect(arrows[0]?.x).toBeLessThan(100 + NODE_RADIUS * 2);
  });

  test("2本以上に分岐していれば、次に流れるラインだけを強調する", () => {
    const { arrows } = sceneOf(snapshotOf({ nodes, lines: [next, other] }));
    expect(arrows.map((arrow) => arrow.emphasized)).toEqual([true, false]);
  });

  test("1本だけなら強調しない。撤去中のラインや、ほかのノードのラインは数えない", () => {
    const draining = lineOf({ id: 2, to: "n3", draining: true });
    const elsewhere = lineOf({ id: 3, from: "n2", to: "n3" });
    const { arrows } = sceneOf(snapshotOf({ nodes, lines: [next, draining, elsewhere] }));
    expect(arrows.map((arrow) => arrow.emphasized)).toEqual([false, false]);
  });
});

describe("物資", () => {
  test("搬送中の物資は、ラインの上の割合どおりの位置に置く", () => {
    const items = [
      itemOf({ id: 1, kind: "packed", progress: 0.25 }),
      itemOf({ id: 2, progress: 1 }),
    ];
    const { items: shown } = sceneOf(snapshotOf({ nodes, lines: [lineOf({ items })] }));
    expect(shown).toEqual([
      { x: 200, y: 100, kind: "packed" },
      { x: 500, y: 100, kind: "raw" },
    ]);
  });

  test("保管中の物資は、ノードの下に、並び順どおり左右の中央に並べる", () => {
    const items: ItemKind[] = ["raw", "raw", "processed"];
    const stock = sceneOf(snapshotOf({ nodes: [nodeOf({ ...from, items })] })).nodes[0]?.stock;
    expect(stock?.map((item) => item.kind)).toEqual(items);
    expect(stock?.[1]?.x).toBe(100);
    expect((stock?.[0]?.x ?? 0) + (stock?.[2]?.x ?? 0)).toBe(200);
    for (const item of stock ?? []) expect(item.y).toBeGreaterThan(100 + NODE_RADIUS);
  });

  test("保管中の物資が多ければ途中まで並べ、数は名札で示す", () => {
    const items = Array.from({ length: 14 }, (): ItemKind => "packed");
    const node = sceneOf(snapshotOf({ nodes: [nodeOf({ items, maxCap: 18 })] })).nodes[0];
    expect(node?.stock).toHaveLength(10);
    expect(node?.label).toContain("14/18");
  });
});

describe("ノード", () => {
  test.each<[NodeKind, string]>([
    ["SUPPLY", "仕入れ 2/6"],
    ["PROCESS", "生産 2/6"],
    ["PACKING", "梱包 2/6"],
    ["SHIPPING", "出荷 2/6"],
  ])("%s の名札は、工程名と保管数／上限の「%s」", (kind, label) => {
    const node = nodeOf({ kind, items: ["raw", "raw"] });
    expect(sceneOf(snapshotOf({ nodes: [node] })).nodes).toMatchObject([
      { x: node.x, y: node.y, kind, label },
    ]);
  });

  test("保管数が上限に達したときだけ、満杯とする", () => {
    const shown = sceneOf(
      snapshotOf({
        nodes: [
          nodeOf({ items: ["raw"], maxCap: 2 }),
          nodeOf({ items: ["raw", "raw"], maxCap: 2 }),
        ],
      }),
    ).nodes;
    expect(shown.map((node) => node.full)).toEqual([false, true]);
  });

  test("ゲームオーバーの原因になったノードだけを示す", () => {
    const shown = sceneOf(
      snapshotOf({ nodes: [nodeOf({ id: "n1" }), nodeOf({ id: "n2" })], overflowedNode: "n2" }),
    ).nodes;
    expect(shown.map((node) => node.cause)).toEqual([false, true]);
  });

  test("過密ゲージの値をそのまま伝える", () => {
    const shown = sceneOf(snapshotOf({ nodes: [nodeOf({ overflow: 0.35 })] })).nodes;
    expect(shown[0]?.overflow).toBe(0.35);
  });
});

describe("操作の途中の様子", () => {
  const board = snapshotOf({ nodes, lines: [lineOf({ id: 7, from: "n1", to: "n2" })] });
  const candidates = [
    { to: "n2", cost: 12 },
    { to: "n3", cost: 0 },
  ];
  const away = { x: 300, y: 300 };

  test("操作していなければ、強調も仮の線もない", () => {
    expect(sceneOf(board)).toMatchObject({ targets: [], lines: [{ hovered: false }] });
    expect(sceneOf(board).preview).toBeUndefined();
  });

  test("つなげる相手をすべて強調し、重ねた相手を区別する", () => {
    const { targets } = sceneOf(board, { pointer: right, drag: { from: "n1", candidates } });
    expect(targets).toEqual([
      { x: 500, y: 100, hovered: true },
      { x: 100, y: 500, hovered: false },
    ]);
  });

  test("仮の線は、押したノードからポインタまで引く", () => {
    const { preview } = sceneOf(board, { pointer: away, drag: { from: "n1", candidates } });
    expect(preview).toEqual({ from: { x: 100, y: 100 }, to: away });
  });

  test("つなげる相手に重ねたら、中心に吸い付け、必要な残量を示す", () => {
    const pointer = { x: 510, y: 95 };
    const { preview } = sceneOf(board, { pointer, drag: { from: "n1", candidates } });
    expect(preview).toMatchObject({
      to: { x: 500, y: 100 },
      allowed: true,
      note: "必要な残量 12",
    });
  });

  test("撤去中の区間に重ねたら、撤去の取り消しになることを示す", () => {
    const { preview } = sceneOf(board, { pointer: below, drag: { from: "n1", candidates } });
    expect(preview).toMatchObject({ allowed: true, note: "撤去を取り消す" });
  });

  test("つなげない相手に重ねたら、文字でも示す", () => {
    const drag = { from: "n2", candidates: [] };
    const { preview, targets } = sceneOf(board, { pointer: below, drag });
    expect(preview).toMatchObject({ allowed: false, note: "つなげません" });
    expect(targets).toEqual([]);
  });

  test("候補が届くまでと、押したノードの上では、つなげるかを示さない", () => {
    const waiting = { from: "n1", candidates: undefined };
    expect(sceneOf(board, { pointer: right, drag: waiting }).preview).toEqual({
      from: { x: 100, y: 100 },
      to: { x: 500, y: 100 },
    });
    const onSelf = sceneOf(board, { pointer: from, drag: { from: "n1", candidates } }).preview;
    expect(onSelf).toEqual({ from: { x: 100, y: 100 }, to: { x: 100, y: 100 } });
  });

  test("指しているラインを示す。ドラッグ中、撤去中、プレイ中以外は示さない", () => {
    const pointer = { x: 300, y: 104 };
    const hovered = (snapshot: Snapshot, overlay: Overlay) =>
      sceneOf(snapshot, overlay).lines.map((line) => line.hovered);
    expect(hovered(board, { pointer })).toEqual([true]);
    expect(hovered(board, { pointer: away })).toEqual([false]);
    expect(hovered(board, { pointer, drag: { from: "n1", candidates } })).toEqual([false]);
    expect(hovered({ ...board, phase: "CLEAR" }, { pointer })).toEqual([false]);
    const draining = snapshotOf({ nodes, lines: [lineOf({ draining: true })] });
    expect(hovered(draining, { pointer })).toEqual([false]);
  });
});
