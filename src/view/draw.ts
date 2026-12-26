/** 盤面を Canvas に描く。何をどこに描くかは `scene.ts` が決める。 */
import type { ItemKind } from "../generated/ItemKind";
import type { NodeKind } from "../generated/NodeKind";
import { type BoardFit, NODE_RADIUS, type Point, type Size } from "./board";
import type {
  ArrowShape,
  ItemShape,
  LineShape,
  NodeShape,
  PreviewShape,
  Scene,
  TargetShape,
} from "./scene";

type Context = CanvasRenderingContext2D;

const PAPER = "#f3f3ef";
const GRID = "rgba(34, 38, 42, 0.05)";
const INK = "#22262a";
const WHITE = "#ffffff";
const BOX = "#e5c89e";
// 白い文字を重ねても読める濃さにする
const ALERT = "#c93636";
const LABEL = "#5f666d";
const GO = "#1b7a43";

const FONT = "system-ui, sans-serif";

/** 背景の格子の間隔（盤面の px）。 */
const GRID_STEP = 60;

/** 物資の大きさ。中心から縁までの長さ。 */
const MOVING_SIZE = 6.5;
const STOCK_SIZE = 3.6;

/** 過密ゲージの半径。ノードの形の外側に置く。 */
const GAUGE_RADIUS = NODE_RADIUS + 9;

/** つなげる相手を囲む輪の半径。過密ゲージの外側に置く。 */
const TARGET_RADIUS = GAUGE_RADIUS + 6;

/** ゲームオーバーの原因のまわりを塗る半径。保管中の物資まで含める。 */
const CAUSE_RADIUS = NODE_RADIUS + 32;

/** 強調した矢印が点滅する速さ（ラジアン／秒）。 */
const BLINK_SPEED = 8;

/**
 * 盤面を描く。
 *
 * `pixels` は Canvas の画素数、`fit` は盤面を画素に直す倍率と余白、`seconds` は点滅に使う時刻。
 * 点滅させないときは `undefined` にする。
 */
export function drawScene(
  context: Context,
  pixels: Size,
  fit: BoardFit,
  scene: Scene,
  seconds: number | undefined,
): void {
  drawBackground(context, pixels, fit);
  context.setTransform(fit.scale, 0, 0, fit.scale, fit.offsetX, fit.offsetY);
  const causes = scene.nodes.filter((node) => node.cause);
  for (const target of scene.targets) drawTarget(context, target);
  for (const node of causes) drawCause(context, node);
  for (const line of scene.lines) drawLine(context, line);
  if (scene.preview) drawPreview(context, scene.preview);
  // 強調した矢印が、ほかの矢印に隠れないようにする
  const arrows = [...scene.arrows].sort((a, b) => Number(a.emphasized) - Number(b.emphasized));
  for (const arrow of arrows) drawArrow(context, arrow, seconds);
  for (const item of scene.items) drawItem(context, item, MOVING_SIZE);
  for (const node of scene.nodes) drawNode(context, node);
  if (scene.preview?.note !== undefined) {
    const { to, note } = scene.preview;
    drawTag(context, { x: to.x, y: to.y - TARGET_RADIUS - 24 }, note, previewColor(scene.preview));
  }
  for (const { x, y } of causes) drawTag(context, { x, y: y + CAUSE_RADIUS + 8 }, "パンク", ALERT);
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
  context.lineWidth = line.hovered ? 13 : 8;
  context.lineCap = "round";
  context.globalAlpha = line.draining ? 0.3 : 0.85;
  if (line.draining) context.setLineDash([4, 14]);
  context.beginPath();
  context.moveTo(line.from.x, line.from.y);
  context.lineTo(line.to.x, line.to.y);
  context.stroke();
  context.restore();
}

/** つなげる相手を、ノードの外側の輪で示す。 */
function drawTarget(context: Context, target: TargetShape): void {
  context.save();
  circle(context, target.x, target.y, TARGET_RADIUS);
  context.fillStyle = GO;
  context.globalAlpha = target.hovered ? 0.25 : 0.1;
  context.fill();
  context.strokeStyle = GO;
  context.globalAlpha = 1;
  context.lineWidth = target.hovered ? 4 : 2;
  context.stroke();
  context.restore();
}

/** ゲームオーバーの原因になったノードの、まわりを塗る。名札を横切るため、線では囲まない。 */
function drawCause(context: Context, node: NodeShape): void {
  context.save();
  circle(context, node.x, node.y, CAUSE_RADIUS);
  context.fillStyle = ALERT;
  context.globalAlpha = 0.2;
  context.fill();
  context.restore();
}

function previewColor({ allowed }: PreviewShape): string {
  if (allowed === undefined) return LABEL;
  return allowed ? GO : ALERT;
}

function drawPreview(context: Context, preview: PreviewShape): void {
  context.save();
  context.strokeStyle = previewColor(preview);
  context.lineWidth = 6;
  context.setLineDash([10, 8]);
  context.beginPath();
  context.moveTo(preview.from.x, preview.from.y);
  context.lineTo(preview.to.x, preview.to.y);
  context.stroke();
  context.restore();
}

/** 色を付けた札に、短い文を書く。 */
function drawTag(context: Context, { x, y }: Point, text: string, color: string): void {
  context.save();
  context.font = `700 13px ${FONT}`;
  context.textAlign = "center";
  const width = context.measureText(text).width + 20;
  context.beginPath();
  context.roundRect(x - width / 2, y - 13, width, 26, 6);
  context.fillStyle = color;
  context.fill();
  context.fillStyle = WHITE;
  context.fillText(text, x, y + 5);
  context.restore();
}

function drawArrow(context: Context, arrow: ArrowShape, seconds: number | undefined): void {
  context.save();
  context.translate(arrow.x, arrow.y);
  context.rotate(arrow.angle);
  if (arrow.emphasized) {
    const wave = seconds === undefined ? 1 : (1 + Math.sin(seconds * BLINK_SPEED)) / 2;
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
  // 赤は黒より明るいため、色が分からないと薄く見える。その分を太さで補う
  context.strokeStyle = node.overflow > 0 ? ALERT : INK;
  context.lineWidth = node.overflow > 0 ? 6 : 4;
  context.lineJoin = "round";
  context.fillStyle = WHITE;
  outline(context, node.kind);
  context.fill();
  context.stroke();
  drawIcon(context, node.kind);

  drawLabel(context, node);
  if (node.overflow > 0) drawGauge(context, node.overflow);
  context.restore();

  for (const item of node.stock) drawItem(context, item, STOCK_SIZE);
}

/** 名札を書く。満杯なら塗った札にして、色が分からなくても見分けられるようにする。 */
function drawLabel(context: Context, { label, full }: NodeShape): void {
  // 真上は警告、右は送り出しの矢印が使うため、左上に置く
  const [right, baseline] = [-20, -36];
  context.font = `700 11px ${FONT}`;
  context.textAlign = "right";
  context.strokeStyle = PAPER;
  if (full) {
    const width = context.measureText(label).width + 10;
    context.beginPath();
    context.roundRect(right + 5 - width, baseline - 12, width, 16, 4);
    context.fillStyle = ALERT;
    context.stroke();
    context.fill();
    context.fillStyle = WHITE;
  } else {
    context.strokeText(label, right, baseline);
    context.fillStyle = LABEL;
  }
  context.fillText(label, right, baseline);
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
