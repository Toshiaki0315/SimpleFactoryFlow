/** 盤面を Canvas に描く。何をどこに描くかは `scene.ts` が決める。 */
import type { ItemKind } from "../generated/ItemKind";
import type { NodeKind } from "../generated/NodeKind";
import type { BoardFit, Point, Size } from "./board";
import {
  type ArrowShape,
  type ItemShape,
  type LineShape,
  NODE_RADIUS,
  type NodeShape,
  type Scene,
} from "./scene";

type Context = CanvasRenderingContext2D;

const PAPER = "#f3f3ef";
const GRID = "rgba(34, 38, 42, 0.05)";
const INK = "#22262a";
const WHITE = "#ffffff";
const BOX = "#e5c89e";
const ALERT = "#d94343";
const LABEL = "#5f666d";

const FONT = "system-ui, sans-serif";

/** 背景の格子の間隔（盤面の px）。 */
const GRID_STEP = 60;

/** 物資の大きさ。中心から縁までの長さ。 */
const MOVING_SIZE = 6.5;
const STOCK_SIZE = 3.6;

/** 過密ゲージの半径。ノードの形の外側に置く。 */
const GAUGE_RADIUS = NODE_RADIUS + 9;

/** 強調した矢印が点滅する速さ（ラジアン／秒）。 */
const BLINK_SPEED = 8;

/**
 * 盤面を描く。
 *
 * `pixels` は Canvas の画素数、`fit` は盤面を画素に直す倍率と余白、`seconds` は点滅に使う時刻。
 */
export function drawScene(
  context: Context,
  pixels: Size,
  fit: BoardFit,
  scene: Scene,
  seconds: number,
): void {
  drawBackground(context, pixels, fit);
  context.setTransform(fit.scale, 0, 0, fit.scale, fit.offsetX, fit.offsetY);
  for (const line of scene.lines) drawLine(context, line);
  // 強調した矢印が、ほかの矢印に隠れないようにする
  const arrows = [...scene.arrows].sort((a, b) => Number(a.emphasized) - Number(b.emphasized));
  for (const arrow of arrows) drawArrow(context, arrow, seconds);
  for (const item of scene.items) drawItem(context, item, MOVING_SIZE);
  for (const node of scene.nodes) drawNode(context, node);
}

/** 背景と格子を描く。格子線がにじまないように、画素の境目にそろえる。 */
function drawBackground(context: Context, pixels: Size, fit: BoardFit): void {
  context.save();
  context.setTransform(1, 0, 0, 1, 0, 0);
  context.fillStyle = PAPER;
  context.fillRect(0, 0, pixels.width, pixels.height);
  context.fillStyle = GRID;
  const step = GRID_STEP * fit.scale;
  const thickness = Math.max(1, Math.round(fit.scale));
  for (let x = fit.offsetX % step; x < pixels.width; x += step) {
    context.fillRect(Math.round(x), 0, thickness, pixels.height);
  }
  for (let y = fit.offsetY % step; y < pixels.height; y += step) {
    context.fillRect(0, Math.round(y), pixels.width, thickness);
  }
  context.restore();
}

function drawLine(context: Context, line: LineShape): void {
  context.save();
  context.strokeStyle = line.color;
  context.lineWidth = 8;
  context.lineCap = "round";
  context.globalAlpha = line.draining ? 0.3 : 0.85;
  if (line.draining) context.setLineDash([4, 14]);
  context.beginPath();
  context.moveTo(line.from.x, line.from.y);
  context.lineTo(line.to.x, line.to.y);
  context.stroke();
  context.restore();
}

function drawArrow(context: Context, arrow: ArrowShape, seconds: number): void {
  context.save();
  context.translate(arrow.x, arrow.y);
  context.rotate(arrow.angle);
  if (arrow.emphasized) {
    const wave = (1 + Math.sin(seconds * BLINK_SPEED)) / 2;
    const scale = 1.3 + 0.3 * wave;
    context.scale(scale, scale);
    context.globalAlpha = 0.8 + 0.2 * wave;
  }
  polygon(context, [
    { x: 9, y: 0 },
    { x: -7, y: -8 },
    { x: -7, y: 8 },
  ]);
  // 強調しない矢印も、同じ色のラインに埋もれないように縁取る
  context.fillStyle = arrow.emphasized ? WHITE : arrow.color;
  context.strokeStyle = arrow.emphasized ? arrow.color : PAPER;
  context.lineWidth = 2;
  context.fill();
  context.stroke();
  context.restore();
}

const ITEM_FILLS: Record<ItemKind, string> = { raw: INK, processed: WHITE, packed: BOX };

function drawItem(context: Context, item: ItemShape, size: number): void {
  context.save();
  context.translate(item.x, item.y);
  context.fillStyle = ITEM_FILLS[item.kind];
  context.strokeStyle = item.kind === "raw" ? WHITE : INK;
  context.lineWidth = size / 4;
  if (item.kind === "raw") {
    circle(context, 0, 0, size);
  } else {
    // 加工品はひし形、箱は正方形
    const half = item.kind === "processed" ? size * 0.85 : size;
    if (item.kind === "processed") context.rotate(Math.PI / 4);
    context.beginPath();
    context.rect(-half, -half, half * 2, half * 2);
  }
  context.fill();
  context.stroke();
  context.restore();
}

function drawNode(context: Context, node: NodeShape): void {
  context.save();
  context.translate(node.x, node.y);
  context.strokeStyle = node.overflow > 0 ? ALERT : INK;
  context.lineWidth = 4;
  context.lineJoin = "round";
  context.fillStyle = WHITE;
  outline(context, node.kind);
  context.fill();
  context.stroke();
  drawIcon(context, node.kind);

  context.fillStyle = node.full ? ALERT : LABEL;
  context.font = `700 11px ${FONT}`;
  context.textAlign = "right";
  // 真上は警告、右は送り出しの矢印が使うため、左上に置く
  context.strokeStyle = PAPER;
  context.strokeText(node.label, -20, -36);
  context.fillText(node.label, -20, -36);
  if (node.overflow > 0) drawGauge(context, node.overflow);
  context.restore();

  for (const item of node.stock) drawItem(context, item, STOCK_SIZE);
}

/** 工程ごとの、ノードの外形をたどる。 */
function outline(context: Context, kind: NodeKind): void {
  const r = NODE_RADIUS;
  switch (kind) {
    case "SUPPLY":
      circle(context, 0, 0, r);
      break;
    case "PROCESS":
      polygon(context, [
        { x: 0, y: -r - 2 },
        { x: r + 2, y: 0 },
        { x: 0, y: r + 2 },
        { x: -r - 2, y: 0 },
      ]);
      break;
    case "PACKING":
      polygon(context, [
        { x: 0, y: -r - 2 },
        { x: r + 2, y: r - 6 },
        { x: -r - 2, y: r - 6 },
      ]);
      break;
    case "SHIPPING":
      context.beginPath();
      context.rect(-r + 3, -r + 3, (r - 3) * 2, (r - 3) * 2);
      break;
  }
}

/** ノードの中の、工程を表す絵を描く。 */
function drawIcon(context: Context, kind: NodeKind): void {
  context.lineWidth = 2.5;
  switch (kind) {
    case "SUPPLY":
      circle(context, 0, 0, NODE_RADIUS * 0.42);
      context.stroke();
      break;
    case "PROCESS":
      circle(context, 0, 0, 7);
      context.stroke();
      break;
    case "PACKING":
      context.strokeRect(-7, 0, 14, 12);
      break;
    case "SHIPPING":
      // 右を向いたトラック
      context.fillStyle = INK;
      context.fillRect(-14, -8, 17, 13);
      context.fillRect(5, -4, 8, 9);
      circle(context, -7, 8, 3);
      context.fill();
      circle(context, 7, 8, 3);
      context.fill();
      break;
  }
}

/** 過密ゲージを、真上から右回りの円弧と警告アイコンで描く。 */
function drawGauge(context: Context, overflow: number): void {
  const top = -Math.PI / 2;
  context.strokeStyle = ALERT;
  context.lineWidth = 5;
  context.beginPath();
  context.arc(0, 0, GAUGE_RADIUS, top, top + Math.PI * 2 * overflow);
  context.stroke();

  context.translate(0, -GAUGE_RADIUS - 5);
  polygon(context, [
    { x: 0, y: -9 },
    { x: 9, y: 7 },
    { x: -9, y: 7 },
  ]);
  context.lineWidth = 3;
  context.fillStyle = ALERT;
  context.fill();
  context.stroke();
  context.fillStyle = WHITE;
  context.font = `800 12px ${FONT}`;
  context.textAlign = "center";
  context.fillText("!", 0, 5);
}

function circle(context: Context, x: number, y: number, radius: number): void {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
}

function polygon(context: Context, points: readonly Point[]): void {
  context.beginPath();
  for (const { x, y } of points) context.lineTo(x, y);
  context.closePath();
}
