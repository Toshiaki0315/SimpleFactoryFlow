import { describe, expect, test } from "vitest";

import { itemOf, lineOf, nodeOf, snapshotOf } from "../../tests/snapshot";
import type { ItemKind } from "../generated/ItemKind";
import type { NodeKind } from "../generated/NodeKind";
import type { Snapshot } from "../generated/Snapshot";
import { NODE_RADIUS, type Point } from "./board";
import { type Overlay, sceneOf, type TruckShape } from "./scene";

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

describe("つながっていないノードのそばを通るライン", () => {
  /** (100, 100) から (500, 100) へのラインの、ほかのノードがあるときに見せる区間の両端の x。 */
  function shownWith(...places: [number, number][]): number[][] | undefined {
    const others = places.map(([x, y], i) => nodeOf({ id: `o${i.toString()}`, x, y }));
    const [line] = sceneOf(
      snapshotOf({ nodes: [from, right, ...others], lines: [lineOf()] }),
    ).lines;
    return line?.passing?.visible.map((part) => {
      expect(part.from.y).toBeCloseTo(100);
      expect(part.to.y).toBeCloseTo(100);
      return [part.from.x, part.to.x];
    });
  }

  test("ノードのまわりだけ途切れさせ、両側は残す", () => {
    const parts = shownWith([300, 110]) ?? [];
    expect(parts).toHaveLength(2);
    const [[start, left] = [], [next, end] = []] = parts;
    expect([start, end]).toEqual([100, 500]);
    // 過密ゲージの外側まで空け、空けすぎない
    for (const gap of [300 - (left ?? NaN), (next ?? NaN) - 300]) {
      expect(gap).toBeGreaterThan(NODE_RADIUS + 10);
      expect(gap).toBeLessThan(NODE_RADIUS * 2.5);
    }
  });

  test("見せない区間は、隠れる区間としてすきまなく渡す", () => {
    const others = [nodeOf({ id: "o1", x: 230, y: 100 }), nodeOf({ id: "o2", x: 380, y: 90 })];
    const [line] = sceneOf(
      snapshotOf({ nodes: [from, right, ...others], lines: [lineOf()] }),
    ).lines;
    const { visible = [], hidden = [] } = line?.passing ?? {};
    expect(visible).toHaveLength(3);
    expect(hidden).toEqual([
      { from: visible[0]?.to, to: visible[1]?.from },
      { from: visible[1]?.to, to: visible[2]?.from },
    ]);
  });

  test("重ならないノードと、つながっているノードのまわりは、途切れさせない", () => {
    expect(shownWith()).toBeUndefined();
    expect(shownWith([300, 160])).toBeUndefined();
    // 送り先の先にあるノードは、ラインが届かない
    expect(shownWith([590, 100])).toBeUndefined();
  });

  test("両端の近くのノードを避けても、矢印の置き場所は残す", () => {
    const [first] = shownWith([190, 100]) ?? [];
    expect(first?.[0]).toBe(100);
    expect(first?.[1]).toBeGreaterThan(100 + NODE_RADIUS * 2);
  });

  test("近いノードが続けば、まとめて途切れさせる", () => {
    const parts = shownWith([340, 130], [280, 70], [420, 100]) ?? [];
    expect(parts.flat()).toEqual([...parts.flat()].sort((a, b) => a - b));
    expect(parts).toHaveLength(2);
    expect(parts[0]?.[1]).toBeLessThan(280);
    expect(parts[1]?.[0]).toBeGreaterThan(420);
  });

  test("搬送中の物資も、ベルトと同じ区間だけ見せる", () => {
    const line = lineOf({ items: [itemOf({ progress: 0.5 })] });
    const board = snapshotOf({
      nodes: [from, right, nodeOf({ id: "o", x: 300, y: 100 })],
      lines: [line],
    });
    const { lines, items } = sceneOf(board);
    expect(items[0]?.visible).toHaveLength(2);
    expect(items[0]?.visible).toEqual(lines[0]?.passing?.visible);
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

  test("納品のトラックから移っている途中の数を除いて、列に移り終えた数を示す", () => {
    const items = Array.from({ length: 5 }, (): ItemKind => "raw");
    const nodes = [nodeOf({ id: "s1", items }), nodeOf({ id: "s2", items })];
    const landed = (changes: Partial<TruckShape>) => {
      const truck: TruckShape = {
        node: "s1",
        side: "left",
        x: 0,
        y: 0,
        away: 0,
        cargo: "raw",
        kept: 0,
        moving: undefined,
        ...changes,
      };
      const effects = { floats: [], pulses: [], trucks: [truck] };
      return sceneOf(snapshotOf({ nodes }), {}, effects).nodes.map((node) => node.landed);
    };
    const moving = (progress: number, count = 3) => ({
      moving: { progress, slots: Array.from({ length: count }, () => ({ x: 0, y: 0 })) },
    });
    expect(landed({})).toEqual([5, 5]);
    expect([0, 0.7, 1].map((progress) => landed(moving(progress))[0])).toEqual([2, 3, 5]);
    expect(landed(moving(0))[1], "ほかの仕入れには関係しない").toBe(5);
    expect(landed(moving(0, 6))[0], "移る前に送り出された分がある").toBe(0);
    expect(landed({ ...moving(0), side: "right" })[0], "集荷では除かない").toBe(5);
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

  test("警告中かを、そのまま伝える", () => {
    const nodes = [nodeOf({ warned: true }), nodeOf({ warned: false })];
    const shown = sceneOf(snapshotOf({ nodes })).nodes;
    expect(shown.map((node) => node.warned)).toEqual([true, false]);
  });
});

describe("「出口なし」の札", () => {
  const stuck = nodeOf({ id: "n1", x: 300, y: 300, stranded: true });

  /** まわりの `places` にもノードがあるときの、札の中心。 */
  function tagWith(...places: [number, number][]): Point | undefined {
    const others = places.map(([x, y], i) => nodeOf({ id: `o${i.toString()}`, x, y }));
    return sceneOf(snapshotOf({ nodes: [stuck, ...others] })).nodes[0]?.noExit;
  }

  test("出口がないノードにだけ、矢印の出る右側に置く", () => {
    const { nodes } = sceneOf(snapshotOf({ nodes: [stuck, nodeOf({ id: "n2", x: 700 })] }));
    expect(nodes[0]?.noExit?.y).toBe(300);
    expect(nodes[0]?.noExit?.x).toBeGreaterThan(300);
    expect(nodes[1]?.noExit).toBeUndefined();
  });

  test("ほかのノードと重なるなら、下、上の順に空いているところへ移す", () => {
    const toRight: [number, number] = [390, 300];
    const toBelow: [number, number] = [300, 390];
    const toAbove: [number, number] = [300, 210];
    expect(tagWith(toBelow, toAbove)).toEqual(tagWith());
    const below = tagWith(toRight);
    expect(below?.x).toBe(300);
    expect(below?.y).toBeGreaterThan(300);
    const above = tagWith(toRight, toBelow);
    expect(above?.x).toBe(300);
    expect(above?.y).toBeLessThan(300);
    // どこも空いていなければ、右に重ねる
    expect(tagWith(toRight, toBelow, toAbove)).toEqual(tagWith());
  });

  test("次に出るノードとも重ならないようにする", () => {
    const [shape] = sceneOf(
      snapshotOf({ nodes: [stuck], upcoming: { kind: "PROCESS", x: 390, y: 300 } }),
    ).nodes;
    expect(shape?.noExit).toEqual(tagWith([390, 300]));
    expect(shape?.noExit).not.toEqual(tagWith());
  });

  test("右側のノードと少しでも重なる間は、右に置かない", () => {
    const gaps = Array.from({ length: 12 }, (_, i) => 90 + i * 5);
    for (const gap of gaps) {
      const tag = tagWith([300 + gap, 300]);
      // 札の幅の半分と、ノードの半径を足した距離
      if (tag?.y === 300) expect(300 + gap - tag.x).toBeGreaterThanOrEqual(28 + NODE_RADIUS);
    }
    expect(tagWith([300 + 90, 300])?.y).not.toBe(300);
    expect(tagWith([300 + 145, 300])?.y).toBe(300);
  });
});

describe("次に出るノード", () => {
  test("予告された位置に、種類と名札を示す", () => {
    for (const [kind, label] of [
      ["SUPPLY", "次は仕入れ"],
      ["PROCESS", "次は生産"],
      ["ASSEMBLY", "次は組立"],
      ["PACKING", "次は梱包"],
      ["SHIPPING", "次は出荷"],
    ] as const) {
      const scene = sceneOf(snapshotOf({ nodes, upcoming: { kind, x: 300, y: 250 } }));
      expect(scene.upcoming).toEqual({ kind, x: 300, y: 250, label });
      expect(scene.nodes, "ノードには数えない").toHaveLength(nodes.length);
    }
  });

  test("予告がなければ、何も示さない", () => {
    expect(sceneOf(snapshotOf({ nodes })).upcoming).toBeUndefined();
  });

  test("ドラッグの先が重なっても、つなぐ相手として扱わない", () => {
    const pointer = { x: 302, y: 251 };
    const { preview, targets } = sceneOf(
      snapshotOf({ nodes, upcoming: { kind: "PROCESS", x: 300, y: 250 } }),
      { pointer, drag: { from: "n1", candidates: [{ to: "n2", cost: 5 }] } },
    );
    expect(preview).toMatchObject({ to: pointer, allowed: undefined, note: undefined });
    expect(targets).toHaveLength(1);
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

  test("タッチで選んだラインを、撤去中でも示す。プレイ中以外は示さない", () => {
    const lines = [lineOf({ id: 1, draining: true }), lineOf({ id: 2 })];
    const board = snapshotOf({
      nodes: [nodeOf({ id: "n1" }), nodeOf({ id: "n2", x: 500 })],
      lines,
    });
    const hovered = (snapshot: Snapshot) =>
      sceneOf(snapshot, { selected: 1 }).lines.map((line) => line.hovered);
    expect(hovered(board)).toEqual([true, false]);
    expect(hovered({ ...board, phase: "CLEAR" })).toEqual([false, false]);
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
