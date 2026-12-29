import { describe, expect, test } from "vitest";

import { type Call, fakeContext, tracedPoints } from "../../tests/canvas";
import { nodeOf, snapshotOf } from "../../tests/snapshot";
import balance from "../../data/balance.json";
import type { ItemKind } from "../generated/ItemKind";
import type { NodeKind } from "../generated/NodeKind";
import { NODE_RADIUS } from "./board";
import { drawScene, type Motion } from "./draw";
import { Effects } from "./effects";
import {
  type ArrowShape,
  type ItemShape,
  type NodeShape,
  type PreviewShape,
  type Scene,
  sceneOf,
  type TruckShape,
} from "./scene";

const pixels = { width: 2400, height: 1544 };
const fit = { scale: 2, offsetX: 0, offsetY: 92 };

const empty: Scene = {
  lines: [],
  arrows: [],
  items: [],
  nodes: [],
  upcoming: undefined,
  targets: [],
  preview: undefined,
  floats: [],
  pulses: [],
  trucks: [],
};

/** 描き始めの時刻の、動きの進み具合。 */
const still: Motion = { seconds: 0, travel: 0 };

/** 描いた命令のうち、名前が一致するもの。 */
function named(calls: Call[], ...names: string[]): Call[] {
  return calls.filter((call) => names.includes(call.name));
}

/** 指定したものだけがある盤面を描き、何もない盤面との差を返す。 */
function draw(parts: Partial<Scene>, seconds = 0, travel = 0): Call[] {
  const [target, base] = [fakeContext(), fakeContext()];
  drawScene(target.context, pixels, fit, { ...empty, ...parts }, { seconds, travel });
  drawScene(base.context, pixels, fit, empty, { seconds, travel });
  return target.calls.slice(base.calls.length);
}

/** 「視差効果を減らす」の間の盤面を描く。 */
function drawStill(parts: Partial<Scene>): Call[] {
  const [target, base] = [fakeContext(), fakeContext()];
  drawScene(target.context, pixels, fit, { ...empty, ...parts }, undefined);
  drawScene(base.context, pixels, fit, empty, undefined);
  return target.calls.slice(base.calls.length);
}

/** 背景の色。 */
function paper(): string | undefined {
  const { context, calls } = fakeContext();
  drawScene(context, pixels, fit, empty, still);
  return named(calls, "fillRect")[0]?.style.fillStyle;
}

function nodeShape(changes: Partial<NodeShape> = {}): NodeShape {
  return {
    x: 200,
    y: 300,
    kind: "SUPPLY",
    label: "仕入れ 0/6",
    full: false,
    overflow: 0,
    warned: false,
    noExit: undefined,
    stock: [],
    landed: 10,
    cause: false,
    ...changes,
  };
}

/** 色の明るさ（WCAG の相対輝度）。 */
function luminance(color = ""): number {
  const [red = NaN, green = NaN, blue = NaN] = [1, 3, 5].map((start) => {
    const value = parseInt(color.slice(start, start + 2), 16) / 255;
    return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

/** 赤が、緑と青よりはっきり強い色か。 */
function isRed(color = ""): boolean {
  const [red = NaN, green = NaN, blue = NaN] = [1, 3, 5].map((start) =>
    parseInt(color.slice(start, start + 2), 16),
  );
  return red > 1.5 * Math.max(green, blue);
}

/** 2つの色の明るさの差。1（同じ）から 21（黒と白）まで。 */
function contrast(a?: string, b?: string): number {
  const [dark = NaN, light = NaN] = [luminance(a), luminance(b)].sort((x, y) => x - y);
  return (light + 0.05) / (dark + 0.05);
}

/** 書いた文字のうち `text` と、そのすぐ前に塗った色。 */
function textOn(calls: Call[], text: string): { color?: string; under?: string } {
  const index = calls.findIndex((call) => call.name === "fillText" && call.args[0] === text);
  return {
    color: calls[index]?.style.fillStyle,
    under: named(calls.slice(0, index), "fill").at(-1)?.style.fillStyle,
  };
}

/** 形を比べるための、命令と引数の並び。 */
function shapeOf(calls: Call[]): string {
  return JSON.stringify(calls.map(({ name, args }) => [name, args]));
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

/** 描いたものを囲む四角。 */
function boxOf(calls: Call[]): Box {
  const points = tracedPoints(calls);
  const [xs, ys] = [points.map(({ x }) => x), points.map(({ y }) => y)];
  return {
    left: Math.min(...xs),
    right: Math.max(...xs),
    top: Math.min(...ys),
    bottom: Math.max(...ys),
  };
}

/** 最初に塗るまでの命令。物資とノードでは、輪郭になる。 */
function silhouette(calls: Call[]): Call[] {
  return calls.slice(0, calls.findIndex((call) => call.name === "fill") + 1);
}

/** ノードの中の絵の命令。輪郭と名札のあいだに描く。 */
function iconOf(kind: NodeKind): Call[] {
  const calls = draw({ nodes: [nodeShape({ x: 0, y: 0, kind })] });
  // 輪郭は、塗ってから縁を描く
  const start = silhouette(calls).length + 1;
  const end = calls.findIndex((call) => call.name === "strokeText");
  return calls.slice(start, end);
}

/** 保管中の物資を描いた命令。 */
function stockOf(item: ItemShape): Call[] {
  const plain = draw({ nodes: [nodeShape()] });
  return draw({ nodes: [nodeShape({ stock: [item] })] }).slice(plain.length);
}

/** ノードの中心が (200, 300) のときの、保管中の物資の高さ。 */
function stockHeight(): number {
  const board = snapshotOf({ nodes: [nodeOf({ x: 200, y: 300, items: ["raw"] })] });
  return sceneOf(board).nodes[0]?.stock[0]?.y ?? NaN;
}

/** 点から、右回りの凸多角形の一番近い辺までの長さ。外側なら負になる。 */
function depthIn(outline: { x: number; y: number }[], point: { x: number; y: number }): number {
  const depths = outline.flatMap((from, i) => {
    const to = outline[(i + 1) % outline.length] ?? from;
    const [dx, dy] = [to.x - from.x, to.y - from.y];
    const length = Math.hypot(dx, dy);
    return length === 0 ? [] : [(dx * (point.y - from.y) - dy * (point.x - from.x)) / length];
  });
  return Math.min(...depths);
}

const NODE_KINDS: NodeKind[] = ["SUPPLY", "PROCESS", "ASSEMBLY", "PACKING", "SHIPPING"];
const ITEM_KINDS: ItemKind[] = ["raw", "processed", "assembled", "packed"];

describe("背景", () => {
  test("Canvas 全体を塗り直してから、盤面を画素に直す変換をかける", () => {
    const { context, calls } = fakeContext();
    drawScene(context, pixels, fit, empty, still);
    expect(named(calls, "setTransform", "fillRect").slice(0, 2)).toMatchObject([
      { name: "setTransform", args: [1, 0, 0, 1, 0, 0] },
      { name: "fillRect", args: [0, 0, 2400, 1544] },
    ]);
    expect(named(calls, "setTransform").at(-1)?.args).toEqual([2, 0, 0, 2, 0, 92]);
  });

  test("格子線は、半端な倍率でも画素の境目にそろえる", () => {
    const { context, calls } = fakeContext();
    const uneven = { scale: 1.37, offsetX: 10.3, offsetY: 7.7 };
    drawScene(context, pixels, uneven, empty, still);
    const grid = named(calls, "fillRect").slice(1);
    expect(grid.length).toBeGreaterThan(10);
    for (const line of grid) {
      expect(line.args.every((value) => Number.isInteger(value))).toBe(true);
      expect(line.args[2] === 1 || line.args[3] === 1).toBe(true);
    }
  });
});

describe("ライン", () => {
  const line = {
    from: { x: 0, y: 0 },
    to: { x: 100, y: 50 },
    color: "#2f80ed",
    draining: false,
    hovered: false,
  };

  test("送り元から送り先まで、ラインの色で引く", () => {
    const calls = draw({ lines: [line] });
    expect(named(calls, "moveTo", "lineTo").map((call) => call.args)).toEqual([
      [0, 0],
      [100, 50],
    ]);
    expect(named(calls, "stroke")[0]?.style).toMatchObject({
      strokeStyle: "#2f80ed",
      lineDash: [],
    });
  });

  test("ラインの色の枠の中に、暗いベルトの面と、桟を重ねる", () => {
    const [frame, surface, slats, ...rest] = named(draw({ lines: [line] }), "stroke").map(
      (call) => call.style,
    );
    expect(rest).toEqual([]);
    expect(surface?.lineDash).toEqual([]);
    // 枠は、両脇に 2px 以上見せる
    expect(surface?.lineWidth).toBeLessThanOrEqual((frame?.lineWidth ?? NaN) - 4);
    expect(luminance(surface?.strokeStyle)).toBeLessThan(luminance(frame?.strokeStyle));
    // 桟は、ベルトを横切る短い線。面からはみ出さない
    const [length = NaN, gap = NaN] = slats?.lineDash ?? [];
    expect(length).toBeLessThan(gap / 2);
    expect(slats?.lineWidth).toBe(surface?.lineWidth);
    // 見えるが、上を流れる物資の白い縁ほどは目立たせない
    const seen = contrast(slats?.strokeStyle, surface?.strokeStyle);
    expect(seen).toBeGreaterThan(1.3);
    expect(seen).toBeLessThan(contrast("#ffffff", surface?.strokeStyle) / 3);
  });

  test("桟は、ベルトが進んだ分だけ、送り先へ動く", () => {
    const slats = (travel: number) =>
      named(draw({ lines: [line] }, 0, travel), "stroke").at(-1)?.style;
    const [length = NaN, gap = NaN] = slats(0)?.lineDash ?? [];
    const step = length + gap;
    for (const travel of [0, 1, 5, step + 1, step * 1000 + 3]) {
      // 破線の始まりをずらす量は、負なら終点の側へ動く
      const moved = -(slats(travel)?.lineDashOffset ?? NaN);
      expect((((moved - travel) % step) + step + 1) % step).toBeCloseTo(1);
    }
  });

  test("動きを減らすときは、桟を動かさない", () => {
    const { context, calls } = fakeContext();
    drawScene(context, pixels, fit, { ...empty, lines: [line] }, undefined);
    expect(named(calls, "stroke")).toEqual(named(draw({ lines: [line] }), "stroke"));
  });

  test("撤去中のラインには、桟を描かず、ベルトの面も途切れさせる", () => {
    const strokes = named(draw({ lines: [{ ...line, draining: true }] }), "stroke");
    expect(strokes).toHaveLength(2);
    expect(strokes[1]?.style.lineDash).toEqual(strokes[0]?.style.lineDash);
  });

  test("撤去中のラインは、薄い破線にする", () => {
    const [normal] = named(draw({ lines: [line] }), "stroke");
    const [draining] = named(draw({ lines: [{ ...line, draining: true }] }), "stroke");
    expect(draining?.style.lineDash).not.toEqual([]);
    expect(draining?.style.globalAlpha).toBeLessThan((normal?.style.globalAlpha ?? 0) / 2);
  });
});

describe("途切れるライン", () => {
  const visible = [
    { from: { x: 0, y: 0 }, to: { x: 100, y: 0 } },
    { from: { x: 200, y: 0 }, to: { x: 300, y: 0 } },
  ];
  const passing = { visible, hidden: [{ from: { x: 100, y: 0 }, to: { x: 200, y: 0 } }] };
  const line = {
    from: { x: 0, y: 0 },
    to: { x: 300, y: 0 },
    color: "#2f80ed",
    draining: false,
    hovered: true,
  };
  /** 切り抜く前に、下を通る区間へ引いた線。 */
  const underOf = (draining: boolean) => {
    const calls = draw({ lines: [{ ...line, draining, passing }] });
    return calls.slice(
      0,
      calls.findIndex((call) => call.name === "clip"),
    );
  };
  /** 切り抜くまでの命令。 */
  const cutOf = (calls: Call[]) =>
    calls.slice(0, calls.findIndex((call) => call.name === "clip") + 1);

  test("見せる区間がなければ、切り抜かない", () => {
    const calls = draw({ lines: [line], items: [{ x: 50, y: 0, kind: "raw" }] });
    expect(named(calls, "clip")).toEqual([]);
  });

  test("隠れる区間には、下を通っていると分かるように、ベルトの薄い影を残す", () => {
    const calls = underOf(false);
    const [shadow] = named(calls, "stroke");
    expect(shadow?.style.globalAlpha).toBeLessThan(0.3);
    expect(shadow?.style.lineDash).toEqual([]);
    const points = tracedPoints(
      calls.slice(
        0,
        calls.findIndex((call) => call === shadow),
      ),
    );
    expect(points).toEqual([
      { x: 100, y: 0 },
      { x: 200, y: 0 },
    ]);
  });

  test("隠れる区間の両ふちに、ラインの色の細い点線を引く", () => {
    const calls = underOf(false);
    const [shadow, edges, ...rest] = named(calls, "stroke");
    expect(rest).toEqual([]);
    expect(edges?.style.strokeStyle).toBe(line.color);
    expect(edges?.style.globalAlpha).toBe(1);
    expect(edges?.style.lineWidth).toBeLessThanOrEqual(1.5);
    // 撤去中の破線と見間違えないように、細かい点にする
    const [draining] = named(draw({ lines: [{ ...line, draining: true }] }), "stroke");
    const dots = edges?.style.lineDash ?? [];
    expect(dots).toHaveLength(2);
    expect(Math.max(...dots)).toBeLessThan(Math.min(...(draining?.style.lineDash ?? [])));
    // 影の幅の内側の、両側のふちに沿わせる
    const drawn = calls.slice(
      calls.findIndex((call) => call === shadow) + 1,
      calls.findIndex((call) => call === edges),
    );
    const half = (shadow?.style.lineWidth ?? NaN) / 2;
    for (const [side, points] of [
      [1, tracedPoints(drawn).filter(({ y }) => y > 0)],
      [-1, tracedPoints(drawn).filter(({ y }) => y < 0)],
    ] as const) {
      expect(points.map(({ x }) => x)).toEqual([100, 200]);
      for (const { y } of points) {
        expect(y * side).toBeGreaterThan(half - 2.5);
        expect(y * side).toBeLessThan(half);
      }
    }
  });

  test("撤去中なら、隠れる区間の点線も薄くする", () => {
    const [normal, draining] = [false, true].map((value) => named(underOf(value), "stroke")[1]);
    expect(draining?.style.globalAlpha).toBeLessThan((normal?.style.globalAlpha ?? 0) / 2);
  });

  test("ベルトも物資も、見せる区間だけに切り抜いてから描く", () => {
    for (const [parts, size] of [
      [{ lines: [{ ...line, passing }] }, 21],
      [{ items: [{ x: 150, y: 0, kind: "packed" as const, visible }] }, 27],
    ] as const) {
      const calls = draw(parts);
      expect(named(calls, "clip")).toHaveLength(1);
      // 影のあとに、切り抜く形をたどり直す
      const start = cutOf(calls)
        .map((call) => call.name)
        .lastIndexOf("beginPath");
      const corners = tracedPoints(cutOf(calls).slice(start));
      // 切り抜く前に描くのは、下を通る区間の薄い影と細い点線だけ
      for (const { style } of named(cutOf(calls), "stroke", "fill")) {
        expect(style.globalAlpha < 0.3 || style.lineWidth <= 1.5).toBe(true);
      }
      expect(named(calls.slice(cutOf(calls).length), "stroke").length).toBeGreaterThan(0);
      expect(new Set(corners.map(({ x }) => Math.round(x)))).toEqual(new Set([0, 100, 200, 300]));
      // 幅は削らない
      expect(Math.min(...corners.map(({ y }) => y))).toBeLessThan(-size / 2);
      expect(Math.max(...corners.map(({ y }) => y))).toBeGreaterThan(size / 2);
      // ほかの形まで切り抜かないように、元に戻す
      const after = calls.slice(cutOf(calls).length).map((call) => call.name);
      expect(after.at(-1)).toBe("restore");
    }
  });
});

describe("矢印", () => {
  const arrow: ArrowShape = { x: 50, y: 60, angle: 1, color: "#2f80ed", emphasized: false };
  const emphasized = { ...arrow, emphasized: true };

  test("置く場所へ動かし、送り先の向きに回して、ラインの色で塗る", () => {
    const calls = draw({ arrows: [arrow] });
    expect(named(calls, "translate")[0]?.args).toEqual([50, 60]);
    expect(named(calls, "rotate")[0]?.args).toEqual([1]);
    expect(named(calls, "fill")[0]?.style.fillStyle).toBe("#2f80ed");
  });

  test("強調した矢印は白抜きにし、大きさと濃さを時間とともに変える", () => {
    const looks = [0, 0.1, 0.2, 0.3].map((seconds) => {
      const calls = draw({ arrows: [emphasized] }, seconds);
      const [fill] = named(calls, "fill");
      expect(fill?.style.fillStyle).toBe("#ffffff");
      expect(named(calls, "stroke")[0]?.style.strokeStyle).toBe("#2f80ed");
      return { scale: named(calls, "scale")[0]?.args[0], alpha: fill?.style.globalAlpha };
    });
    expect(new Set(looks.map((look) => look.scale)).size).toBe(4);
    expect(new Set(looks.map((look) => look.alpha)).size).toBe(4);
    // 強調しない矢印より、いつも大きい
    for (const look of looks) expect(look.scale).toBeGreaterThan(1);
  });

  test("動きを減らすときは、強調した矢印を点滅させず、一番目立つ姿のまま示す", () => {
    const look = (seconds: number | undefined) => {
      const { context, calls } = fakeContext();
      const motion = seconds === undefined ? undefined : { seconds, travel: 0 };
      drawScene(context, pixels, fit, { ...empty, arrows: [emphasized] }, motion);
      return {
        scale: named(calls, "scale")[0]?.args[0] as number,
        alpha: named(calls, "fill").at(-1)?.style.globalAlpha ?? 0,
      };
    };
    const still = look(undefined);
    for (let seconds = 0; seconds < 1; seconds += 0.05) {
      expect(still.scale).toBeGreaterThanOrEqual(look(seconds).scale);
      expect(still.alpha).toBeGreaterThanOrEqual(look(seconds).alpha);
    }
  });

  test("強調した矢印は、ほかの矢印に隠れないように、あとから描く", () => {
    const calls = draw({ arrows: [emphasized, { ...arrow, x: 70 }] });
    expect(named(calls, "translate").map((call) => call.args[0])).toEqual([70, 50]);
  });

  test("強調しない矢印は、同じ色のラインに埋もれないように、背景の色で縁取る", () => {
    const calls = draw({ arrows: [arrow] });
    expect(named(calls, "stroke")[0]?.style.strokeStyle).toBe(paper());
  });

  test("強調しない矢印は、時間がたっても変わらない", () => {
    expect(draw({ arrows: [arrow] }, 0.3)).toEqual(draw({ arrows: [arrow] }, 0));
  });
});

describe("ノードと物資", () => {
  test("工程ごとに、違う形にする", () => {
    const shapes = NODE_KINDS.map((kind) =>
      shapeOf(silhouette(draw({ nodes: [nodeShape({ kind })] }))),
    );
    expect(new Set(shapes).size).toBe(5);
  });

  test("工程の絵は、工程ごとに違い、小さくても見分けられる大きさにする", () => {
    expect(new Set(NODE_KINDS.map((kind) => shapeOf(iconOf(kind)))).size).toBe(5);
    for (const kind of NODE_KINDS) {
      const { left, right, top, bottom } = boxOf(iconOf(kind));
      expect(right - left, kind).toBeGreaterThanOrEqual(18);
      expect(bottom - top, kind).toBeGreaterThanOrEqual(15);
    }
  });

  test("工程の絵は、外形の線に触れないように、内側に収める", () => {
    for (const kind of NODE_KINDS) {
      const outline = tracedPoints(silhouette(draw({ nodes: [nodeShape({ x: 0, y: 0, kind })] })));
      const depths = tracedPoints(iconOf(kind)).map((point) => depthIn(outline, point));
      expect(Math.min(...depths), kind).toBeGreaterThanOrEqual(3);
    }
  });

  test("盤面が混み合わないように、工程の図形は 42px、ベルトは 15px、流れる物資は 23px までにする", () => {
    const node = boxOf(silhouette(draw({ nodes: [nodeShape({ kind: "SUPPLY" })] })));
    expect(node.right - node.left).toBeCloseTo(42);
    const line = { from: { x: 0, y: 0 }, to: { x: 9, y: 9 }, color: "#2f80ed" };
    const [belt] = named(draw({ lines: [{ ...line, draining: false, hovered: false }] }), "stroke");
    expect(belt?.style.lineWidth).toBe(15);
    for (const kind of ITEM_KINDS) {
      const { left, right, top, bottom } = boxOf(draw({ items: [{ x: 100, y: 200, kind }] }));
      expect(Math.max(right - left, bottom - top), kind).toBeLessThanOrEqual(23);
    }
  });

  test("一番近い 90px に並んでも、上のノードの物資は、下のノードの名札に重ならない", () => {
    const calls = draw({ nodes: [nodeShape({ y: 390, full: true })] });
    // 塗った名札は、四隅が最後にたどった点になる
    const badge = calls.findIndex((call) => call.name === "roundRect");
    const corners = tracedPoints(calls.slice(0, badge + 1)).slice(-4);
    const top = Math.min(...corners.map(({ y }) => y));
    for (const kind of ITEM_KINDS) {
      const stock = boxOf(stockOf({ x: 200, y: stockHeight(), kind }));
      expect(top, kind).toBeGreaterThan(stock.bottom + 2);
    }
  });

  test("ノードの見た目は、出す場所を決めるときの範囲に収まる", () => {
    const [shape] = sceneOf(
      snapshotOf({
        nodes: [
          nodeOf({
            x: 0,
            y: 0,
            items: Array.from({ length: 6 }, (): ItemKind => "packed"),
            overflow: 1,
            warned: true,
          }),
        ],
      }),
    ).nodes;
    for (const kind of NODE_KINDS) {
      const points = shape ? tracedPoints(draw({ nodes: [{ ...shape, kind }] })) : [];
      expect(points.length).toBeGreaterThan(0);
      const outside = points.filter(
        ({ x, y }) =>
          !balance.nodeFootprint.some(
            (part) => x >= part.minX && x <= part.maxX && y >= part.minY && y <= part.maxY,
          ),
      );
      expect(outside, kind).toEqual([]);
    }
  });

  test("物資の種類ごとに、輪郭だけでも見分けられる形にする", () => {
    const shapes = ITEM_KINDS.map((kind) =>
      shapeOf(silhouette(draw({ items: [{ x: 10, y: 20, kind }] }))),
    );
    expect(new Set(shapes).size).toBe(4);
  });

  test("搬送中の物資は、ベルトの幅より大きく、中心を位置に合わせる", () => {
    const line = { from: { x: 0, y: 0 }, to: { x: 9, y: 9 }, color: "#2f80ed" };
    const [belt] = named(draw({ lines: [{ ...line, draining: false, hovered: false }] }), "stroke");
    const least = (belt?.style.lineWidth ?? Infinity) * 1.1;
    for (const kind of ITEM_KINDS) {
      const { left, right, top, bottom } = boxOf(draw({ items: [{ x: 100, y: 200, kind }] }));
      expect(right - left, kind).toBeGreaterThanOrEqual(least);
      expect(bottom - top, kind).toBeGreaterThanOrEqual(least);
      expect(Math.abs((left + right) / 2 - 100), kind).toBeLessThan(1);
      expect(Math.abs((top + bottom) / 2 - 200), kind).toBeLessThan(1);
    }
  });

  test("物資は、ラインの色に埋もれないように、白く縁取ってから塗る", () => {
    for (const kind of ITEM_KINDS) {
      const [edge, body] = named(draw({ items: [{ x: 10, y: 20, kind }] }), "stroke", "fill");
      expect(edge, kind).toMatchObject({ name: "stroke", style: { strokeStyle: "#ffffff" } });
      expect(body?.name, kind).toBe("fill");
    }
  });

  test("保管中の物資は、搬送中と同じ絵を小さくし、隣とも過密ゲージとも重ねない", () => {
    const [node] = sceneOf(
      snapshotOf({ nodes: [nodeOf({ x: 200, y: 300, items: ["raw", "raw"] })] }),
    ).nodes;
    const [first, second] = node?.stock ?? [];
    const gap = (second?.x ?? NaN) - (first?.x ?? NaN);
    const gauge = named(draw({ nodes: [nodeShape({ overflow: 1, warned: true })] }), "arc").find(
      (call) => call.args[3] === -Math.PI / 2,
    );
    const reach = (gauge?.args[2] as number) + (gauge?.style.lineWidth ?? NaN) / 2;
    for (const kind of ITEM_KINDS) {
      const item = { x: 200, y: first?.y ?? NaN, kind };
      const [moving, stored] = [draw({ items: [item] }), stockOf(item)];
      expect(named(stored, "fill"), kind).toHaveLength(named(moving, "fill").length);
      const [large, small] = [boxOf(moving), boxOf(stored)];
      expect(small.right - small.left, kind).toBeLessThan((large.right - large.left) / 2);
      expect(small.right - small.left, kind).toBeLessThan(gap);
      expect(small.top, kind).toBeGreaterThan(300 + reach);
    }
  });

  test("名札は、ラインと重なっても読めるように、背景の色で縁取ってから書く", () => {
    const [edge, text] = named(draw({ nodes: [nodeShape()] }), "strokeText", "fillText");
    expect(edge).toMatchObject({ name: "strokeText", style: { strokeStyle: paper() } });
    expect(text).toMatchObject({ name: "fillText", args: edge?.args });
    // 暗いベルトが文字の間からのぞかないように、太く縁取る
    expect(edge?.style.lineWidth).toBeGreaterThanOrEqual(7);
  });

  test("満杯の名札は、塗った札に文字を抜いて示し、色がなくても見分けられる", () => {
    const [normal, full] = [false, true].map((value) =>
      draw({ nodes: [nodeShape({ full: value })] }),
    ) as [Call[], Call[]];
    expect(named(normal, "fillText")[0]?.args[0]).toBe("仕入れ 0/6");
    expect(named(normal, "roundRect")).toEqual([]);
    expect(contrast(textOn(normal, "仕入れ 0/6").color, paper())).toBeGreaterThan(4.5);

    expect(named(full, "roundRect")).toHaveLength(1);
    const [x, y, width, height] = named(full, "roundRect")[0]?.args as number[];
    const [, right, baseline] = named(full, "fillText")[0]?.args as [string, number, number];
    expect(x).toBeLessThan(right - 40);
    expect((x ?? 0) + (width ?? 0)).toBeGreaterThan(right);
    expect(y).toBeLessThan(baseline - 8);
    expect((y ?? 0) + (height ?? 0)).toBeGreaterThan(baseline);
    // 地の色とも、文字とも、明るさが違う
    const { color, under } = textOn(full, "仕入れ 0/6");
    expect(contrast(under, paper())).toBeGreaterThan(3);
    expect(luminance(color)).toBeGreaterThan(luminance(under));
  });

  test("満杯の名札は、警告中だけ赤く塗る", () => {
    const [calm, warned] = [false, true].map(
      (value) =>
        textOn(draw({ nodes: [nodeShape({ full: true, warned: value })] }), "仕入れ 0/6").under,
    );
    expect(isRed(warned)).toBe(true);
    expect(isRed(calm)).toBe(false);
  });

  test("「出口なし」の札は、決めた位置に、ノードともゲージとも物資とも重ねずに描く", () => {
    const texts = (calls: Call[]) => named(calls, "fillText").map((call) => call.args[0]);
    expect(texts(draw({ nodes: [nodeShape()] }))).not.toContain("出口なし");
    const node = nodeOf({ x: 200, y: 300, overflow: 1, warned: true, stranded: true });
    const crowd = (...others: [number, number][]) => [
      node,
      ...others.map(([x, y], i) => nodeOf({ id: `o${i.toString()}`, x, y })),
    ];
    for (const nodes of [crowd(), crowd([290, 300]), crowd([290, 300], [200, 390])]) {
      const [shape] = sceneOf(snapshotOf({ nodes })).nodes;
      const calls = shape ? draw({ nodes: [shape] }) : [];
      expect(texts(calls)).toContain("出口なし");
      const [x = NaN, y = NaN, width = NaN, height = NaN] = named(calls, "roundRect")[0]
        ?.args as number[];
      expect({ x: x + width / 2, y: y + height / 2 }).toEqual(shape?.noExit);
      const gauge = named(calls, "arc").find((call) => call.args[3] === -Math.PI / 2);
      const reach = (gauge?.args[2] as number) + (gauge?.style.lineWidth ?? NaN) / 2;
      const away = [x - 200, 300 - (y + height), y - 300];
      expect(Math.max(...away)).toBeGreaterThan(reach);
      // 下に置いても、保管中の物資を隠さない
      const stock = boxOf(stockOf({ x: 200, y: stockHeight(), kind: "packed" }));
      if (y > 300) expect(y).toBeGreaterThan(stock.bottom);
    }
  });

  test("「出口なし」の札は、ほかのノードに隠れないように、ノードのあとに描く", () => {
    const calls = draw({
      nodes: [nodeShape({ noExit: { x: 280, y: 300 } }), nodeShape({ x: 290, label: "隣" })],
    });
    expect(named(calls, "fillText").map((call) => call.args[0])).toEqual([
      "仕入れ 0/6",
      "隣",
      "出口なし",
    ]);
  });

  test("色を塗った札やアイコンの文字は、背景と 4.5:1 以上の差をつける", () => {
    const warned = draw({
      nodes: [
        nodeShape({
          full: true,
          overflow: 0.5,
          warned: true,
          noExit: { x: 280, y: 300 },
          cause: true,
        }),
      ],
    });
    const note = (allowed: boolean) =>
      textOn(draw({ preview: { ...preview, allowed, note: "札" } }), "札");
    for (const { color, under } of [
      textOn(warned, "仕入れ 0/6"),
      textOn(draw({ nodes: [nodeShape({ full: true })] }), "仕入れ 0/6"),
      textOn(warned, "出口なし"),
      textOn(warned, "!"),
      textOn(warned, "パンク"),
      note(true),
      note(false),
    ]) {
      expect(contrast(color, under)).toBeGreaterThanOrEqual(4.5);
    }
  });
});

describe("次に出るノード", () => {
  /** 予告だけがある盤面を描く。 */
  const drawUpcoming = (kind: NodeKind) =>
    draw({ upcoming: { kind, x: 200, y: 300, label: "次は生産" } });

  test("出たときと同じ位置に、同じ大きさと形の輪郭を描く", () => {
    for (const kind of NODE_KINDS) {
      const node = silhouette(draw({ nodes: [nodeShape({ kind })] }));
      expect(shapeOf(silhouette(drawUpcoming(kind))), kind).toBe(shapeOf(node));
    }
  });

  test("ノードと見分けられるように、輪郭を灰色の破線にし、絵を薄くする", () => {
    for (const kind of NODE_KINDS) {
      const calls = drawUpcoming(kind);
      const outline = named(calls, "stroke").find((call) => call.style.lineDash.length > 0);
      const [solid] = named(draw({ nodes: [nodeShape({ kind })] }), "stroke");
      expect(outline, kind).toBeDefined();
      expect(solid?.style.lineDash, kind).toEqual([]);
      expect(luminance(outline?.style.strokeStyle)).toBeGreaterThan(
        luminance(solid?.style.strokeStyle),
      );
      expect(contrast(outline?.style.strokeStyle, paper()), kind).toBeGreaterThanOrEqual(3);

      // 輪郭と名札のあいだに、絵を描く
      const label = calls.findIndex((call) => call.name === "strokeText");
      const start = outline ? calls.indexOf(outline) + 1 : NaN;
      const icon = named(calls.slice(start, label), "fill", "stroke");
      expect(icon.length, kind).toBeGreaterThan(0);
      for (const { style } of icon) {
        expect(style.globalAlpha, kind).toBeLessThan(0.6);
        expect(style.lineDash, kind).toEqual([]);
      }
    }
  });

  test("暗いベルトと重なっても破線が埋もれないように、背景の色で縁取る", () => {
    const [halo, outline] = named(drawUpcoming("PROCESS"), "stroke");
    expect(halo?.style).toMatchObject({ strokeStyle: paper(), lineDash: [], globalAlpha: 1 });
    expect(outline?.style.lineDash.length).toBeGreaterThan(0);
    // 破線の外側に、はっきり見える幅を残す
    const extra = (halo?.style.lineWidth ?? 0) - (outline?.style.lineWidth ?? Infinity);
    expect(extra / 2).toBeGreaterThanOrEqual(2);
  });

  test("名札を、ノードの名札と同じ場所に、読める濃さで書く", () => {
    const [label] = named(drawUpcoming("PROCESS"), "fillText");
    const [name] = named(draw({ nodes: [nodeShape()] }), "fillText");
    expect(label?.args).toEqual(["次は生産", ...(name?.args.slice(1) ?? [])]);
    expect(label?.style.globalAlpha).toBe(1);
    expect(contrast(label?.style.fillStyle, paper())).toBeGreaterThanOrEqual(4.5);
  });

  test("動かさない", () => {
    const upcoming = { kind: "SUPPLY", x: 200, y: 300, label: "次は仕入れ" } as const;
    expect(draw({ upcoming }, 0.3, 40)).toEqual(draw({ upcoming }));
  });
});

describe("過密ゲージ", () => {
  /** ノードを描いた命令から、真上から始まる円弧の終わりの角度を取り出す。 */
  function gaugeEnd(calls: Call[]): unknown {
    return named(calls, "arc").find((call) => call.args[3] === -Math.PI / 2)?.args[4];
  }

  test("真上から右回りに、割合どおりの円弧を描く", () => {
    expect(gaugeEnd(draw({ nodes: [nodeShape({ overflow: 0.25 })] }))).toBeCloseTo(0);
    expect(gaugeEnd(draw({ nodes: [nodeShape({ overflow: 1 })] }))).toBeCloseTo(Math.PI * 1.5);
  });

  /** ゲージが進んでいるノードを描く。 */
  const rising = (warned: boolean) => draw({ nodes: [nodeShape({ overflow: 0.09, warned })] });

  test("警告中は、色だけに頼らず、警告アイコンを添える", () => {
    const texts = (warned: boolean) =>
      named(rising(warned), "fillText").map((call) => call.args[0]);
    expect(texts(true)).toContain("!");
    expect(texts(false)).not.toContain("!");
  });

  test("警告の前は、赤を使わず、警告中より細いゲージだけを描く", () => {
    const colors = (warned: boolean) =>
      rising(warned).flatMap(({ style }) => [style.strokeStyle, style.fillStyle]);
    expect(colors(true).some(isRed)).toBe(true);
    expect(colors(false).some(isRed)).toBe(false);
    const [calm, warned] = [false, true].map(
      (value) => named(rising(value), "arc").find((call) => call.args[3] === -Math.PI / 2)?.style,
    );
    expect(calm?.lineWidth).toBeLessThan(warned?.lineWidth ?? NaN);
    expect(contrast(calm?.strokeStyle, paper())).toBeGreaterThan(3);
  });

  test("警告中のノードは、色がなくても普段より沈まないように、外形を太くする", () => {
    const [normal, warned] = [false, true].map((value) => named(rising(value), "stroke")[0]?.style);
    expect(warned?.strokeStyle).not.toBe(normal?.strokeStyle);
    expect(warned?.lineWidth).toBeGreaterThan(normal?.lineWidth ?? Infinity);
  });

  test("0 なら、円弧を描かない", () => {
    expect(gaugeEnd(draw({ nodes: [nodeShape()] }))).toBeUndefined();
  });
});

const preview: PreviewShape = {
  from: { x: 10, y: 20 },
  to: { x: 300, y: 400 },
  allowed: undefined,
  note: undefined,
};

describe("ドラッグ中の表示", () => {
  /** 仮の線を引いた命令。 */
  function previewLine(allowed: boolean | undefined): Call | undefined {
    return named(draw({ preview: { ...preview, allowed } }), "stroke")[0];
  }

  test("つなげる相手を輪で囲み、重ねた相手はより太く囲む", () => {
    const [plain, hovered] = [false, true].map((value) =>
      draw({ targets: [{ x: 300, y: 400, hovered: value }] }),
    );
    expect(named(plain ?? [], "arc")[0]?.args.slice(0, 2)).toEqual([300, 400]);
    expect(named(plain ?? [], "arc")[0]?.args[2]).toBeGreaterThan(NODE_RADIUS);
    expect(named(hovered ?? [], "stroke")[0]?.style.lineWidth).toBeGreaterThan(
      named(plain ?? [], "stroke")[0]?.style.lineWidth ?? Infinity,
    );
  });

  test("仮の線を破線で引き、つなげるかどうかで色を変える", () => {
    const calls = draw({ preview });
    expect(named(calls, "moveTo", "lineTo").map((call) => call.args)).toEqual([
      [10, 20],
      [300, 400],
    ]);
    const looks = [undefined, true, false].map(previewLine);
    for (const look of looks) expect(look?.style.lineDash).not.toEqual([]);
    expect(new Set(looks.map((look) => look?.style.strokeStyle)).size).toBe(3);
  });

  test("添える文は、ノードより手前に、相手の上に出す", () => {
    const node = nodeShape({ x: 300, y: 400 });
    const calls = draw({
      nodes: [node],
      preview: { ...preview, allowed: true, note: "必要な残量 5" },
    });
    const note = named(calls, "fillText").at(-1);
    expect(note?.args[0]).toBe("必要な残量 5");
    expect(note?.args[1]).toBe(300);
    expect(note?.args[2]).toBeLessThan(400 - NODE_RADIUS);
    expect(named(draw({ nodes: [node], preview }), "fillText")).toHaveLength(1);
  });

  test("指しているラインは太くする", () => {
    const line = { from: { x: 0, y: 0 }, to: { x: 9, y: 9 }, color: "#2f80ed", draining: false };
    const [plain, hovered] = [false, true].map(
      (value) => named(draw({ lines: [{ ...line, hovered: value }] }), "stroke")[0],
    );
    expect(hovered?.style.lineWidth).toBeGreaterThan(plain?.style.lineWidth ?? Infinity);
  });
});

describe("ゲームオーバーの原因", () => {
  test("ノードのまわりを広く塗り、文字でも示す", () => {
    const node = nodeShape({ overflow: 1, warned: true });
    const [plain, cause] = [false, true].map((value) =>
      draw({ nodes: [{ ...node, cause: value }] }),
    );
    const texts = (calls: Call[] = []) => named(calls, "fillText").map((call) => call.args[0]);
    expect(texts(plain)).not.toContain("パンク");
    expect(texts(cause)).toContain("パンク");
    const widest = (calls: Call[] = []) =>
      Math.max(...named(calls, "arc").map((call) => call.args[2] as number));
    expect(widest(cause)).toBeGreaterThan(widest(plain));
  });

  test("名札を読めるように、まわりは線で囲まず、文字は保管中の物資の下に置く", () => {
    const stock: ItemShape = { x: 200, y: stockHeight(), kind: "packed" };
    const node = nodeShape({ stock: [stock] });
    const [plain, cause] = [false, true].map((value) =>
      draw({ nodes: [{ ...node, cause: value }] }),
    ) as [Call[], Call[]];
    expect(named(cause, "stroke")).toHaveLength(named(plain, "stroke").length);
    const top = named(cause, "roundRect")[0]?.args[1] as number;
    expect(top).toBeGreaterThan(boxOf(stockOf(stock)).bottom);
  });

  test("文字は、ほかのノードに隠れないように、最後に描く", () => {
    const calls = draw({ nodes: [nodeShape({ cause: true }), nodeShape({ x: 260 })] });
    expect(named(calls, "fillText").at(-1)?.args[0]).toBe("パンク");
  });
});

describe("手応え", () => {
  const float = (progress: number) => ({ floats: [{ x: 200, y: 300, text: "+1", progress }] });
  const pulse = (progress: number) => ({ pulses: [{ x: 200, y: 300, progress }] });
  const textOf = (calls: Call[]) => named(calls, "fillText")[0];
  const ringOf = (calls: Call[]) => boxOf(named(calls, "arc"));

  test("文は、決めた位置から浮かび上がりながら薄くなる", () => {
    const [start, middle, end] = [0, 0.5, 0.95].map((at) => textOf(draw(float(at))));
    expect(start?.args).toEqual(["+1", 200, 300]);
    expect(start?.style.globalAlpha).toBe(1);
    expect(middle?.args[2]).toBeLessThan(300);
    expect(end?.args[2]).toBeLessThan(middle?.args[2] as number);
    expect(end?.style.globalAlpha).toBeLessThan(0.2);
    expect(end?.style.globalAlpha).toBeGreaterThan(0);
  });

  test("文は、ラインの上でも読めるように、背景の色で縁取る", () => {
    const calls = draw(float(0));
    const outline = named(calls, "strokeText")[0];
    expect(outline?.args).toEqual(textOf(calls)?.args);
    expect(outline?.style.strokeStyle).toBe(paper());
    expect(contrast(textOf(calls)?.style.fillStyle, paper())).toBeGreaterThanOrEqual(4.5);
  });

  test("輪は、ノードの外側から広がりながら薄くなる", () => {
    const [start, end] = [0, 0.95].map((at) => draw(pulse(at))) as [Call[], Call[]];
    expect(ringOf(start).left).toBeLessThan(200 - NODE_RADIUS);
    expect(ringOf(end).left).toBeLessThan(ringOf(start).left);
    const [bright, faint] = [start, end].map((calls) => named(calls, "stroke")[0]?.style);
    expect(bright?.globalAlpha).toBe(1);
    expect(faint?.globalAlpha).toBeLessThan(0.2);
    expect(faint?.globalAlpha).toBeGreaterThan(0);
  });

  test("危険と見間違えないように、赤を使わない", () => {
    const calls = draw({ ...float(0), ...pulse(0) });
    const styles = named(calls, "fillText", "stroke").map(({ name, style }) =>
      name === "stroke" ? style.strokeStyle : style.fillStyle,
    );
    expect(styles).toHaveLength(2);
    expect(styles.filter(isRed)).toEqual([]);
  });

  test("「視差効果を減らす」の間は、動かさず、薄くもしない", () => {
    for (const parts of [float, pulse]) {
      const [start, end] = [drawStill(parts(0)), drawStill(parts(0.95))];
      expect(start.length).toBeGreaterThan(0);
      expect(end).toEqual(start);
      expect(named(start, "fillText", "stroke")[0]?.style.globalAlpha).toBe(1);
    }
    expect(textOf(drawStill(float(0.95)))?.args).toEqual(["+1", 200, 300]);
  });
});

describe("集荷のトラック", () => {
  const truckShape = (changes: Partial<TruckShape> = {}): TruckShape => ({
    node: "t1",
    side: "right",
    x: 255,
    y: 306,
    away: 0,
    cargo: "packed",
    kept: 0,
    moving: undefined,
    ...changes,
  });
  /** 保管していた `count` 個を、荷台へ移しているところ。 */
  const loading = (progress: number, count = 3): Partial<TruckShape> => ({
    moving: {
      progress,
      slots: Array.from({ length: count }, (_, i) => ({
        x: 200 + (i - (count - 1) / 2) * 10,
        y: 336,
      })),
    },
  });
  const drawn = (changes: Partial<TruckShape> = {}) => draw({ trucks: [truckShape(changes)] });
  const still = (changes: Partial<TruckShape> = {}) => drawStill({ trucks: [truckShape(changes)] });
  /** 荷台の箱の中心。車体を描いたあとに、箱ごとに移動してから描く。 */
  const boxesOf = (calls: Call[]) =>
    named(calls.slice(drawn().length - 1), "translate").map(({ args }) => {
      const [x = NaN, y = NaN] = args as number[];
      return { x, y };
    });
  const opaque = (calls: Call[]) =>
    named(calls, "fill", "stroke").every(({ style }) => style.globalAlpha === 1);

  test("着く場所を中心に描き、出荷の図形とは重ならない", () => {
    const { left, right, top, bottom } = boxOf(drawn());
    expect((left + right) / 2).toBeCloseTo(255, 0);
    expect(left).toBeGreaterThan(200 + NODE_RADIUS);
    expect(right - left).toBeGreaterThan(24);
    expect(top).toBeLessThan(306);
    expect(bottom).toBeGreaterThan(306);
  });

  test("離れるほど右に描き、薄くして消す", () => {
    const [near, far, gone] = [0, 0.5, 0.98].map((away) => drawn({ away })) as [
      Call[],
      Call[],
      Call[],
    ];
    expect(boxOf(far).left).toBeGreaterThan(boxOf(near).left + 20);
    expect(boxOf(gone).left).toBeGreaterThan(boxOf(far).left + 20);
    expect(boxOf(gone).top).toBeCloseTo(boxOf(near).top);
    expect(opaque(near)).toBe(true);
    for (const { style } of named(gone, "fill", "stroke")) {
      expect(style.globalAlpha).toBeLessThan(0.2);
    }
  });

  test("積んだ数だけ、荷台に箱を並べ、互いに重ねない", () => {
    expect(boxesOf(drawn())).toEqual([]);
    const { left, right } = boxOf(drawn());
    for (const kept of [1, 3, balance.truckCapacity]) {
      const boxes = boxesOf(drawn({ kept }));
      expect(boxes).toHaveLength(kept);
      for (const [i, { x, y }] of boxes.entries()) {
        expect(x).toBeGreaterThan(left);
        // 運転席には載せない
        expect(x).toBeLessThan((left + right) / 2 + 4);
        expect(y).toBeLessThan(306 + 4);
        for (const other of boxes.slice(i + 1)) {
          expect(Math.hypot(other.x - x, other.y - y)).toBeGreaterThanOrEqual(8);
        }
      }
    }
  });

  test("満載でも、上に出る「+6」と重ならない", () => {
    const at = { x: 200, y: 300 };
    const moved = balance.truckCapacity;
    const board = (shipped: number, visits: number) =>
      snapshotOf({
        nodes: [
          nodeOf({
            ...at,
            kind: "SHIPPING",
            shipped,
            truck: { wait: 8, visits, brought: 0, moved },
          }),
        ],
      });
    const effects = new Effects();
    effects.push(board(0, 0));
    effects.push(board(balance.truckCapacity, 1));
    const { floats } = effects.shapes;
    // 積み終えて、去り始めるところ
    effects.advance(0.45);
    const boxes = boxesOf(draw({ trucks: effects.shapes.trucks }));
    expect(boxes).toHaveLength(moved);
    // 文字の下端は、浮かべる位置そのもの。縁取りの分も空ける
    expect(floats[0]?.y).toBeLessThan(Math.min(...boxes.map(({ y }) => y)) - 9);
  });

  test("箱は、保管していた場所から、順に荷台へ動く", () => {
    const at = (progress: number) => boxesOf(drawn(loading(progress)));
    const [start, middle, end] = [at(0), at(0.5), at(1)];
    const bed = boxesOf(drawn({ kept: 3 }));
    expect(start).toEqual([190, 200, 210].map((x) => ({ x, y: 336 })));
    const moved = middle.map(({ x }, i) => (x - (start[i]?.x ?? NaN)) / 50);
    expect(moved).toEqual([...moved].sort((a, b) => b - a));
    expect(moved[0]).toBeGreaterThan(moved[2] ?? NaN);
    for (const [i, box] of end.entries()) {
      expect(box.x).toBeCloseTo(bed[i]?.x ?? NaN);
      expect(box.y).toBeCloseTo(bed[i]?.y ?? NaN);
    }
  });

  test("荷台の下から潜り込まないように、先に高さを合わせる", () => {
    const [box] = boxesOf(drawn(loading(0.4, 1)));
    const [bed] = boxesOf(drawn({ kept: 1 }));
    const ratio = (from: number, to = NaN, now = NaN) => (now - from) / (to - from);
    expect(ratio(336, bed?.y, box?.y)).toBeGreaterThan(ratio(200, bed?.x, box?.x) + 0.1);
  });

  test("「視差効果を減らす」の間は、着く場所に、薄くせずに描く", () => {
    for (const kept of [0, 4]) {
      const [near, far] = [still({ kept }), still({ kept, away: 0.9 })];
      expect(near.length).toBeGreaterThan(0);
      expect(far).toEqual(near);
      expect(opaque(near)).toBe(true);
    }
    expect(still(loading(0.2, 4))).toEqual(still({ kept: 4 }));
  });

  test("危険と見間違えないように、赤を使わない", () => {
    const styles = named(drawn({ kept: 4 }), "fill", "stroke").map(({ name, style }) =>
      name === "stroke" ? style.strokeStyle : style.fillStyle,
    );
    expect(styles.filter(isRed)).toEqual([]);
  });
});

describe("納品のトラック", () => {
  /** 仕入れの左に着いたトラック。集荷のトラックと、ノードの中心をはさんで向かい合う。 */
  const truckShape = (changes: Partial<TruckShape> = {}): TruckShape => ({
    node: "s1",
    side: "left",
    x: 145,
    y: 306,
    away: 0,
    cargo: "raw",
    kept: 0,
    moving: undefined,
    ...changes,
  });
  /** 荷台から保管の列へ、3個を移しているところ。 */
  const slots = [190, 200, 210].map((x) => ({ x, y: 336 }));
  const drawn = (changes: Partial<TruckShape> = {}) => draw({ trucks: [truckShape(changes)] });
  const still = (changes: Partial<TruckShape> = {}) => drawStill({ trucks: [truckShape(changes)] });
  const rocksOf = (calls: Call[]) =>
    named(calls.slice(drawn().length - 1), "translate").map(({ args }) => {
      const [x = NaN, y = NaN] = args as number[];
      return { x, y };
    });

  test("集荷のトラックを左右に返した形で、ノードと重ならない所に描く", () => {
    const [left, right] = [
      boxOf(drawn()),
      boxOf(draw({ trucks: [truckShape({ side: "right", x: 255 })] })),
    ];
    expect(left.right).toBeLessThan(200 - NODE_RADIUS);
    expect(right.left).toBeGreaterThan(200 + NODE_RADIUS);
    const points = (truck: Partial<TruckShape>) => tracedPoints(drawn(truck));
    const mirrored = points({ side: "right", x: 255 }).map(({ x, y }) => ({ x: 400 - x, y }));
    const facingLeft = points({});
    // 車輪は円なので、たどる向きが逆になる。輪郭と窓だけを比べる
    const count = 7 + 4;
    expect(facingLeft).toHaveLength(mirrored.length);
    for (const [i, { x, y }] of facingLeft.slice(0, count).entries()) {
      expect(x).toBeCloseTo(mirrored[i]?.x ?? NaN);
      expect(y).toBeCloseTo(mirrored[i]?.y ?? NaN);
    }
  });

  test("離れるほど左に描く", () => {
    const [near, far] = [boxOf(drawn()), boxOf(drawn({ away: 0.5 }))];
    expect(far.left).toBeLessThan(near.left - 20);
    expect(far.top).toBeCloseTo(near.top);
  });

  test("荷台の原材料は、互いに重ねず、運転席には載せない", () => {
    const { left, right } = boxOf(drawn());
    const rocks = rocksOf(drawn({ kept: balance.supplyTruckLoad }));
    expect(rocks).toHaveLength(balance.supplyTruckLoad);
    for (const [i, { x }] of rocks.entries()) {
      expect(x).toBeGreaterThan((left + right) / 2 - 4);
      expect(x).toBeLessThan(right);
      for (const other of rocks.slice(i + 1)) {
        expect(Math.abs(other.x - x)).toBeGreaterThanOrEqual(8);
      }
    }
  });

  test("原材料は、荷台の後ろから順に、保管の列へ動く", () => {
    const at = (progress: number) => rocksOf(drawn({ moving: { progress, slots } }));
    const [start, middle] = [at(0), at(0.5)];
    // 後ろは、ノードに近い側
    expect(start.map(({ x }) => x)).toEqual(start.map(({ x }) => x).sort((a, b) => b - a));
    expect([...start].sort((a, b) => a.x - b.x)).toEqual(
      [...rocksOf(drawn({ kept: 3 }))].sort((a, b) => a.x - b.x),
    );
    const left = middle.map(({ y }) => 336 - y);
    expect(left).toEqual([...left].sort((a, b) => a - b));
    expect(left[0]).toBeLessThan(left[2] ?? NaN);
  });

  test("荷台を突き抜けないように、先に横へ動かす", () => {
    const [slot] = slots.slice(1);
    const moving = (progress: number) => ({ moving: { progress, slots: slots.slice(1, 2) } });
    const [[start], [now]] = [rocksOf(drawn(moving(0))), rocksOf(drawn(moving(0.4)))];
    const ratio = (from = NaN, to = NaN, at = NaN) => (at - from) / (to - from);
    expect(ratio(start?.x, slot?.x, now?.x)).toBeGreaterThan(
      ratio(start?.y, slot?.y, now?.y) + 0.1,
    );
  });

  test("移り終えたものは、保管の列に任せて描かない", () => {
    const at = (progress: number) => rocksOf(drawn({ moving: { progress, slots } })).length;
    expect([0, 0.7, 1].map(at)).toEqual([3, 2, 0]);
  });

  test("下ろせない分は、移している間も、去るときも、同じ場所に残す", () => {
    const moving = { progress: 0.5, slots: slots.slice(0, 1) };
    const unloading = rocksOf(drawn({ kept: 2, moving }));
    const leaving = rocksOf(drawn({ kept: 2 }));
    expect(leaving).toHaveLength(2);
    expect(unloading).toEqual(expect.arrayContaining(leaving));
  });

  test("「視差効果を減らす」の間は、着く場所に描き、下ろす分は荷台から除く", () => {
    expect(still({ away: 0.9, kept: 3 })).toEqual(still({ kept: 3 }));
    const moving = { progress: 0.2, slots: slots.slice(0, 1) };
    expect(still({ kept: 2, moving })).toEqual(still({ kept: 2 }));
  });

  test("保管の列には、移り終えたものだけを描き、動かさない間はすべて描く", () => {
    const stock = slots.map((at) => ({ ...at, kind: "raw" as const }));
    const node = nodeShape({ stock });
    const landed = (count: number) => ({ nodes: [{ ...node, landed: count }] });
    expect(draw(landed(1))).toEqual(draw({ nodes: [{ ...node, stock: stock.slice(0, 1) }] }));
    expect(drawStill(landed(1))).toEqual(drawStill(landed(3)));
  });
});

describe("重ね方", () => {
  const scene: Scene = {
    lines: [
      {
        from: { x: 0, y: 0 },
        to: { x: 9, y: 9 },
        color: "#2f80ed",
        draining: true,
        hovered: false,
      },
    ],
    arrows: [{ x: 1, y: 1, angle: 0, color: "#2f80ed", emphasized: true }],
    items: [{ x: 5, y: 5, kind: "processed" }],
    nodes: [
      nodeShape({
        overflow: 0.5,
        warned: true,
        noExit: { x: 3, y: 4 },
        stock: [{ x: 1, y: 2, kind: "packed" }],
      }),
    ],
    upcoming: { x: 4, y: 4, kind: "PROCESS", label: "次は生産" },
    targets: [{ x: 7, y: 7, hovered: true }],
    preview: undefined,
    floats: [{ x: 8, y: 8, text: "+1", progress: 0.5 }],
    pulses: [{ x: 6, y: 6, progress: 0.5 }],
    trucks: [
      {
        node: "t1",
        side: "right",
        x: 9,
        y: 9,
        away: 0,
        cargo: "packed",
        kept: 2,
        moving: undefined,
      },
    ],
  };

  test("強調、ライン、矢印、物資、次に出るノード、輪、ノード、トラック、浮かぶ文の順に重ねる", () => {
    const order = [
      draw({ targets: scene.targets }),
      draw({ lines: scene.lines }),
      draw({ arrows: scene.arrows }),
      draw({ items: scene.items }),
      draw({ upcoming: scene.upcoming }),
      draw({ pulses: scene.pulses }),
      draw({ nodes: scene.nodes }),
      draw({ trucks: scene.trucks }),
      draw({ floats: scene.floats }),
    ];
    for (const layer of order) expect(layer.length).toBeGreaterThan(0);
    expect(shapeOf(draw(scene))).toBe(shapeOf(order.flat()));
  });

  test("設定を残さず、続けて描いても同じ結果になる", () => {
    const { context, calls } = fakeContext();
    const dragging: Scene = { ...scene, preview: { ...preview, allowed: true, note: "5" } };
    drawScene(context, pixels, fit, dragging, still);
    const first = calls.splice(0);
    drawScene(context, pixels, fit, dragging, still);
    expect(first.length).toBeGreaterThan(0);
    expect(calls).toEqual(first);
  });
});
