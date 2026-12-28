/** 物資と工程の絵。どれも中心を原点として描き、どこに置くかは `draw.ts` が決める。 */
import type { ItemKind } from "../generated/ItemKind";
import type { NodeKind } from "../generated/NodeKind";
import { circle, type Dot, polygon, polyline } from "./path";

type Context = CanvasRenderingContext2D;

const INK = "#22262a";
const WHITE = "#ffffff";
const STONE = { top: "#9aa4ad", front: "#59626b", side: "#3c444b" };
const PAINT = { body: "#5b9bd5", window: "#e3f0fb" };
const CARDBOARD = { top: "#f4dcb4", front: "#e5c08a", side: "#c99a5b" };

/** 物資の絵を描いた枠の、中心から縁までの長さ。 */
const ITEM_FRAME = 12;

/** トラックの絵を描いた枠の、中心から縁までの長さ。 */
const TRUCK_FRAME = 18;

/** 工程の絵を描いた枠の、中心から縁までの長さ。 */
const NODE_FRAME = 28;

/** 原材料は、角ばった岩。 */
const ROCK: readonly Dot[] = [
  [-11, 4],
  [-8, -6],
  [-1, -10.5],
  [7, -8],
  [11, 1],
  [7, 9.5],
  [-6, 9.5],
];

/** 加工品は、8枚歯の歯車。 */
const GEAR: readonly Dot[] = gear(8, 11.5, 8.4);

/** 製品は、横から見た車。輪郭だけで分かるように、車輪の張り出しも含める。 */
const CAR: readonly Dot[] = [
  [-11, 5.5],
  [-11, -1.5],
  [-6.5, -3],
  [-3.5, -9],
  [4.5, -9],
  [7.5, -3],
  [11, -1.5],
  [11, 5.5],
  [9, 5.5],
  [8, 8],
  [5.7, 9],
  [3.4, 8],
  [2.4, 5.5],
  [-2.4, 5.5],
  [-3.4, 8],
  [-5.7, 9],
  [-8, 8],
  [-9, 5.5],
];

/** 箱は、斜め上から見た段ボール箱。 */
const CARTON: readonly Dot[] = [
  [0, -11.5],
  [10, -6],
  [10, 5.5],
  [0, 11],
  [-10, 5.5],
  [-10, -6],
];

/** 物資の絵を描く。`size` は中心から縁までの長さ。 */
export function drawItemIcon(context: Context, kind: ItemKind, size: number): void {
  context.save();
  context.scale(size / ITEM_FRAME, size / ITEM_FRAME);
  context.lineJoin = "round";
  switch (kind) {
    case "raw":
      drawBody(context, ROCK, STONE.front);
      face(context, STONE.top, [
        [-8, -6],
        [-1, -10.5],
        [7, -8],
        [3, -2],
        [-4, -1],
      ]);
      face(context, STONE.side, [
        [3, -2],
        [7, -8],
        [11, 1],
        [7, 9.5],
      ]);
      drawEdge(context, ROCK);
      break;
    case "processed":
      drawBody(context, GEAR, WHITE);
      drawEdge(context, GEAR);
      circle(context, 0, 0, 3.4);
      context.stroke();
      break;
    case "assembled":
      drawBody(context, CAR, PAINT.body);
      face(context, PAINT.window, [
        [-4, -3],
        [-2.3, -6.8],
        [3.3, -6.8],
        [5, -3],
      ]);
      drawEdge(context, CAR);
      for (const x of [-5.7, 5.7]) {
        circle(context, x, 5.7, 3.2);
        context.fillStyle = INK;
        context.fill();
      }
      break;
    case "packed":
      drawBody(context, CARTON, CARDBOARD.front);
      face(context, CARDBOARD.top, [
        [0, -11.5],
        [10, -6],
        [0, -0.5],
        [-10, -6],
      ]);
      face(context, CARDBOARD.side, [
        [0, -0.5],
        [10, -6],
        [10, 5.5],
        [0, 11],
      ]);
      drawEdge(context, CARTON);
      // 箱の角
      stroke(context, 1.4, [
        [-10, -6],
        [0, -0.5],
        [10, -6],
      ]);
      stroke(context, 1.4, [
        [0, -0.5],
        [0, 11],
      ]);
      // ふたをとめるテープ
      stroke(context, 2, [
        [-5, -8.7],
        [5, -3.2],
        [5, 1],
      ]);
      break;
  }
  context.restore();
}

/** 輪郭を白く縁取ってから塗る。どの色のラインの上でも埋もれない。 */
function drawBody(context: Context, outline: readonly Dot[], fill: string): void {
  polygon(context, outline);
  context.strokeStyle = WHITE;
  context.lineWidth = 5;
  context.stroke();
  context.fillStyle = fill;
  context.fill();
}

function drawEdge(context: Context, outline: readonly Dot[]): void {
  polygon(context, outline);
  context.strokeStyle = INK;
  context.lineWidth = 1.8;
  context.stroke();
}

function face(context: Context, fill: string, dots: readonly Dot[]): void {
  polygon(context, dots);
  context.fillStyle = fill;
  context.fill();
}

function stroke(context: Context, width: number, dots: readonly Dot[]): void {
  polyline(context, dots);
  context.lineWidth = width;
  context.stroke();
}

/** ノードの中に置く、工程の絵を描く。`size` はノードの中心から縁までの長さ。 */
export function drawNodeIcon(context: Context, kind: NodeKind, size: number): void {
  context.save();
  context.scale(size / NODE_FRAME, size / NODE_FRAME);
  context.fillStyle = INK;
  context.strokeStyle = INK;
  context.lineJoin = "round";
  context.lineCap = "round";
  switch (kind) {
    case "SUPPLY":
      drawCart(context);
      break;
    case "PROCESS":
      drawFactory(context);
      break;
    case "ASSEMBLY":
      drawWrench(context);
      break;
    case "PACKING":
      drawPacking(context);
      break;
    case "SHIPPING":
      drawTruck(context);
      break;
  }
  context.restore();
}

/** 買い付けのカート。 */
function drawCart(context: Context): void {
  stroke(context, 3, [
    [-17, -11],
    [-12, -11],
    [-7, 6],
    [11, 6],
  ]);
  solid(context, [
    [-10.5, -7],
    [15, -7],
    [11.5, 2.5],
    [-7.8, 2.5],
  ]);
  for (const x of [-4.5, 9]) {
    circle(context, x, 12, 2.8);
    context.fill();
  }
}

/** 煙突と、のこぎり屋根の工場。 */
function drawFactory(context: Context): void {
  solid(context, [
    [-13, 11],
    [-12, -11],
    [-7.5, -11],
    [-7, 0],
    [0, -5],
    [0, 0],
    [6.5, -5],
    [6.5, 0],
    [13, -5],
    [13, 11],
  ]);
  context.fillStyle = WHITE;
  for (const x of [-8, -1.7, 4.6]) context.fillRect(x, 3.5, 3.6, 3.6);
}

/** 右上を向いたレンチ。 */
function drawWrench(context: Context): void {
  context.save();
  context.rotate(Math.PI / 4);
  solid(context, [
    [2.6, -16],
    [6.4, -13.5],
    [7.6, -9],
    [6, -4.8],
    [3, -2.4],
    [3, 13],
    [1.6, 15],
    [-1.6, 15],
    [-3, 13],
    [-3, -2.4],
    [-6, -4.8],
    [-7.6, -9],
    [-6.4, -13.5],
    [-2.6, -16],
    [-2.6, -9.5],
    [2.6, -9.5],
  ]);
  context.restore();
}

/** ふたの開いた箱と、中へ入れる矢印。 */
function drawPacking(context: Context): void {
  context.lineWidth = 2.4;
  context.strokeRect(-8.5, 5, 17, 11);
  for (const side of [-1, 1]) {
    stroke(context, 2.4, [
      [8.5 * side, 5],
      [12.5 * side, 1.5],
    ]);
  }
  face(context, INK, [
    [-2, -14],
    [2, -14],
    [2, -4],
    [6, -4],
    [0, 3],
    [-6, -4],
    [-2, -4],
  ]);
}

/** 平らな荷台の外形。輪郭だけで、何も載っていないと分かるようにする。 */
const FLATBED: readonly Dot[] = [
  [-18, 3],
  [2, 3],
  [2, -6],
  [11, -6],
  [18, 0.5],
  [18, 8],
  [-18, 8],
];

/** 右を向いた、平らな荷台のトラックを描く。`size` は中心から縁までの長さ。 */
export function drawFlatbed(context: Context, size: number): void {
  context.save();
  context.scale(size / TRUCK_FRAME, size / TRUCK_FRAME);
  context.lineJoin = "round";
  drawBody(context, FLATBED, INK);
  drawCab(context);
  context.restore();
}

/** 右を向いたトラック。 */
function drawTruck(context: Context): void {
  solid(context, [
    [-18, -12],
    [3, -12],
    [3, 7],
    [-18, 7],
  ]);
  solid(context, [
    [5.5, -6],
    [12, -6],
    [18, 0.5],
    [18, 7],
    [5.5, 7],
  ]);
  drawCab(context);
}

/** トラックの窓と車輪。 */
function drawCab(context: Context): void {
  face(context, WHITE, [
    [8, -3.8],
    [11.2, -3.8],
    [14.8, 0.2],
    [8, 0.2],
  ]);
  for (const x of [-10, 11]) {
    // 車体から白く切り離して、車輪に見せる
    for (const [radius, fill] of [
      [4.6, WHITE],
      [3.2, INK],
    ] as const) {
      circle(context, x, 8, radius);
      context.fillStyle = fill;
      context.fill();
    }
  }
}

/** 角を少し丸めて塗る。 */
function solid(context: Context, dots: readonly Dot[]): void {
  polygon(context, dots);
  context.lineWidth = 1.5;
  context.fill();
  context.stroke();
}

/** 歯車の頂点を、真上の歯から右回りに求める。 */
function gear(teeth: number, tip: number, root: number): Dot[] {
  // 歯1枚の、付け根・先・先・付け根の向きと、中心からの長さ
  const tooth: Dot[] = [
    [-0.3, root],
    [-0.19, tip],
    [0.19, tip],
    [0.3, root],
  ];
  return Array.from({ length: teeth }, (_, i) =>
    tooth.map(([turn, radius]): Dot => {
      const angle = ((i + turn) / teeth) * Math.PI * 2 - Math.PI / 2;
      return [Math.cos(angle) * radius, Math.sin(angle) * radius];
    }),
  ).flat();
}
