/** 盤面を Canvas に描く。何をどこに描くかは `scene.ts` が決める。 */
import type { NodeKind } from "../generated/NodeKind";
import { type BoardFit, NODE_RADIUS, type Point, type Size } from "./board";
import { drawFlatbed, drawItemIcon, drawNodeIcon } from "./icons";
import { circle, type Dot, polygon } from "./path";
import type {
  ArrowShape,
  FloatShape,
  ItemShape,
  LineShape,
  MovingShape,
  NodeShape,
  PreviewShape,
  PulseShape,
  Scene,
  Segment,
  TargetShape,
  TruckShape,
  UpcomingShape,
} from "./scene";
import { carriedRatio } from "./scene";

type Context = CanvasRenderingContext2D;

const PAPER = "#f3f3ef";
const GRID = "rgba(34, 38, 42, 0.05)";
const INK = "#22262a";
const WHITE = "#ffffff";
// 白い文字を重ねても読める濃さにする
const ALERT = "#c93636";
const LABEL = "#5f666d";
const GO = "#1b7a43";
const BELT = "#3a4046";
const SLAT = "#626a72";

const FONT = "system-ui, sans-serif";

/** 背景の格子の間隔（盤面の px）。 */
const GRID_STEP = 60;

/** ベルトの幅。両脇の枠を含む。指しているラインは `BELT_HOVER` だけ太くする。 */
const BELT_WIDTH = 15;
const BELT_HOVER = 6;
/** ベルトの片側の、枠の太さ。 */
const BELT_FRAME = 2.25;

/** 途切れるラインを切り抜く、中心から片側の幅。指しているベルトと、物資の縁取りまで含める。 */
const VISIBLE_REACH = 20;

/** ベルトを横切る桟の、太さと間。撤去中は、ベルトを `DRAINING_DASH` で途切れさせる。 */
const SLAT_DASH = [1.5, 9] as const;
const DRAINING_DASH = [7.5, 6] as const;
/** 撤去中のラインの濃さ。 */
const DRAINING_ALPHA = 0.35;
/** 次に出るノードの、輪郭の破線と、中の絵の濃さ。 */
const UPCOMING_DASH = [5, 4] as const;
const UPCOMING_ALPHA = 0.4;
/** ノードの下を通る区間の、両ふちの点線。 */
const UNDER_DASH = [2, 3] as const;

/** 物資の大きさ。中心から縁までの長さ。 */
const MOVING_SIZE = 11.25;
const STOCK_SIZE = 4.5;

/** 過密ゲージの半径。ノードの形の外側に置く。 */
const GAUGE_RADIUS = NODE_RADIUS + 7;

const LABEL_FONT = `700 11px ${FONT}`;
/** 名札の右端と、文字の下端。真上は警告、右は送り出しの矢印が使うため、左上に置く。 */
const LABEL_AT: Point = { x: -19, y: -28 };

/** つなげる相手を囲む輪の半径。過密ゲージの外側に置く。 */
const TARGET_RADIUS = GAUGE_RADIUS + 6;

/** ゲームオーバーの原因のまわりを塗る半径。保管中の物資まで含める。 */
const CAUSE_RADIUS = NODE_RADIUS + 27;

/** 線の効果の輪の、広がり始めの半径と、広がる長さ。 */
const PULSE_RADIUS = GAUGE_RADIUS;
const PULSE_SPREAD = 18;

/** 手応えの文が、浮かび上がる高さ。 */
const FLOAT_RISE = 18;

/** トラックの、中心から縁までの長さと、消えるまでに走る長さ。 */
const TRUCK_SIZE = 22;
const TRUCK_DRIVE = 80;
/** 荷台の荷の並べ方。右向きのとき、左下の荷の、トラックの中心からのずれと、荷の間隔と、1段の数。 */
const CARGO_AT: Point = { x: -18, y: -1 };
const CARGO_GAP = 8.5;
const CARGO_COLUMNS = 3;

/** 強調した矢印が点滅する速さ（ラジアン／秒）。 */
const BLINK_SPEED = 8;

/** 飾りの動きの進み具合。 */
export interface Motion {
  /** 点滅に使う時刻（秒）。 */
  readonly seconds: number;
  /** ベルトが進んだ距離（盤面の px）。 */
  readonly travel: number;
}

/**
 * 盤面を描く。
 *
 * `pixels` は Canvas の画素数、`fit` は盤面を画素に直す倍率と余白。
 * 飾りを動かさないときは、`motion` を `undefined` にする。
 */
export function drawScene(
  context: Context,
  pixels: Size,
  fit: BoardFit,
  scene: Scene,
  motion: Motion | undefined,
): void {
  drawBackground(context, pixels, fit);
  context.setTransform(fit.scale, 0, 0, fit.scale, fit.offsetX, fit.offsetY);
  const causes = scene.nodes.filter((node) => node.cause);
  for (const target of scene.targets) drawTarget(context, target);
  for (const node of causes) drawCause(context, node);
  for (const line of scene.lines) drawLine(context, line, motion?.travel ?? 0);
  if (scene.preview) drawPreview(context, scene.preview);
  // 強調した矢印が、ほかの矢印に隠れないようにする
  const arrows = [...scene.arrows].sort((a, b) => Number(a.emphasized) - Number(b.emphasized));
  for (const arrow of arrows) drawArrow(context, arrow, motion?.seconds);
  for (const item of scene.items) drawMoving(context, item);
  if (scene.upcoming) drawUpcoming(context, scene.upcoming);
  const moving = motion !== undefined;
  for (const pulse of scene.pulses) drawPulse(context, pulse, moving);
  for (const node of scene.nodes) drawNode(context, node, moving);
  // 近くのノードに隠れないようにする
  for (const { noExit } of scene.nodes) if (noExit) drawNoExit(context, noExit);
  for (const truck of scene.trucks) drawTruck(context, truck, moving);
  for (const float of scene.floats) drawFloat(context, float, moving);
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

/** ラインを、ラインの色の枠が付いたベルトコンベアとして描く。`travel` はベルトが進んだ距離。 */
function drawLine(context: Context, line: LineShape, travel: number): void {
  const width = BELT_WIDTH + (line.hovered ? BELT_HOVER : 0);
  context.save();
  if (line.passing) {
    for (const part of line.passing.hidden) drawUnder(context, part, line);
    clipTo(context, line.passing.visible);
  }
  context.beginPath();
  context.moveTo(line.from.x, line.from.y);
  context.lineTo(line.to.x, line.to.y);
  if (line.draining) {
    context.globalAlpha = DRAINING_ALPHA;
    context.setLineDash([...DRAINING_DASH]);
  }
  context.strokeStyle = line.color;
  context.lineWidth = width;
  context.stroke();
  context.strokeStyle = BELT;
  context.lineWidth = width - BELT_FRAME * 2;
  context.stroke();
  if (!line.draining) {
    context.setLineDash([...SLAT_DASH]);
    context.lineDashOffset = -travel % (SLAT_DASH[0] + SLAT_DASH[1]);
    context.strokeStyle = SLAT;
    context.stroke();
  }
  context.restore();
}

/** 下を通っている区間を、ベルトの薄い影と、両ふちの細い点線で示す。 */
function drawUnder(context: Context, { from, to }: Segment, line: LineShape): void {
  context.save();
  context.beginPath();
  context.moveTo(from.x, from.y);
  context.lineTo(to.x, to.y);
  context.strokeStyle = BELT;
  context.lineWidth = BELT_WIDTH;
  context.globalAlpha = 0.12;
  context.stroke();

  // 点線は、ベルトの枠の中央に重ねる
  const { x, y } = across(from, to, (BELT_WIDTH - BELT_FRAME) / 2);
  context.beginPath();
  for (const side of [1, -1]) {
    context.moveTo(from.x + x * side, from.y + y * side);
    context.lineTo(to.x + x * side, to.y + y * side);
  }
  context.setLineDash([...UNDER_DASH]);
  context.strokeStyle = line.color;
  context.lineWidth = 1.5;
  context.globalAlpha = line.draining ? DRAINING_ALPHA : 1;
  context.stroke();
  context.restore();
}

/** 区間を横切る向きの、長さ `reach` のずれ。 */
function across(from: Point, to: Point, reach: number): Point {
  const ratio = reach / Math.hypot(to.x - from.x, to.y - from.y);
  return { x: (from.y - to.y) * ratio, y: (to.x - from.x) * ratio };
}

/** このあとに描くものを、ラインの見せる区間だけに切り抜く。 */
function clipTo(context: Context, parts: readonly Segment[]): void {
  context.beginPath();
  for (const { from, to } of parts) {
    const { x, y } = across(from, to, VISIBLE_REACH);
    context.moveTo(from.x + x, from.y + y);
    context.lineTo(to.x + x, to.y + y);
    context.lineTo(to.x - x, to.y - y);
    context.lineTo(from.x - x, from.y - y);
    context.closePath();
  }
  context.clip();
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

/** 線が効いたノードから、輪を1回広げる。動かさないときは、広がる途中の大きさで示す。 */
function drawPulse(context: Context, { x, y, progress }: PulseShape, moving: boolean): void {
  context.save();
  circle(context, x, y, PULSE_RADIUS + PULSE_SPREAD * (moving ? progress : 0.5));
  context.globalAlpha = moving ? 1 - progress : 1;
  context.strokeStyle = GO;
  context.lineWidth = 5;
  context.stroke();
  context.restore();
}

/** トラックと荷を描く。動かさないときは、着く場所に描き、移す途中の荷も、移し終えたものとして扱う。 */
function drawTruck(context: Context, truck: TruckShape, moving: boolean): void {
  const { side, cargo, kept } = truck;
  const slots = truck.moving?.slots ?? [];
  const progress = moving ? (truck.moving?.progress ?? 1) : 1;
  const away = moving ? truck.away : 0;
  const unloading = side === "left";
  // 後ろ向きに着くので、来た側を向いている
  const facing = unloading ? -1 : 1;
  const x = truck.x + facing * TRUCK_DRIVE * away;
  /** 荷台の `index` 番目の位置。積むときは後ろから詰め、下ろすときは後ろから減らす。 */
  const bed = (index: number): Point => {
    const place = index % CARGO_COLUMNS;
    const column = unloading ? CARGO_COLUMNS - 1 - place : place;
    const row = Math.floor(index / CARGO_COLUMNS);
    return {
      x: x + facing * (CARGO_AT.x + column * CARGO_GAP),
      y: truck.y + CARGO_AT.y - row * CARGO_GAP,
    };
  };
  const put = (at: Point) => {
    drawItem(context, { ...at, kind: cargo }, STOCK_SIZE);
  };

  context.save();
  // 前半は、はっきり見せる
  context.globalAlpha = Math.min(1, 2 * (1 - away));
  context.save();
  context.translate(x, truck.y);
  context.scale(facing, 1);
  drawFlatbed(context, TRUCK_SIZE);
  context.restore();
  for (let i = 0; i < kept; i += 1) put(bed(i));
  for (const [i, slot] of slots.entries()) {
    const carried = carriedRatio(i, slots.length, progress);
    // 下ろし終えた荷は、保管の列に描いてある
    if (unloading && carried === 1) continue;
    const aboard = unloading ? 1 - carried : carried;
    const from = bed(kept + (unloading ? slots.length - 1 - i : i));
    put({
      x: between(slot.x, from.x, aboard),
      // 荷台を突き抜けないように、積むときは先に高さを合わせ、下ろすときは先に横へ動かす
      y: between(slot.y, from.y, 1 - (1 - aboard) ** 2),
    });
  }
  context.restore();
}

function between(from: number, to: number, ratio: number): number {
  return from + (to - from) * ratio;
}

/** 手応えの文を、浮かび上がらせながら消す。 */
function drawFloat(context: Context, float: FloatShape, moving: boolean): void {
  const { x, y, text, progress } = float;
  const top = moving ? y - FLOAT_RISE * progress : y;
  context.save();
  // 前半は、はっきり読ませる
  context.globalAlpha = moving ? Math.min(1, 2 * (1 - progress)) : 1;
  context.font = `700 16px ${FONT}`;
  context.textAlign = "center";
  context.lineJoin = "round";
  // ほかのラインと重なっても読めるように、文字の間まで埋める
  context.lineWidth = 10;
  context.strokeStyle = PAPER;
  context.strokeText(text, x, top);
  context.fillStyle = GO;
  context.fillText(text, x, top);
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
    [6.75, 0],
    [-5.25, -6],
    [-5.25, 6],
  ]);
  // 強調しない矢印も、同じ色のラインに埋もれないように縁取る
  context.fillStyle = arrow.emphasized ? WHITE : arrow.color;
  context.strokeStyle = arrow.emphasized ? arrow.color : PAPER;
  context.lineWidth = 1.5;
  context.fill();
  context.stroke();
  context.restore();
}

/** 搬送中の物資を、ベルトと同じ区間だけに描く。 */
function drawMoving(context: Context, item: MovingShape): void {
  context.save();
  if (item.visible) clipTo(context, item.visible);
  drawItem(context, item, MOVING_SIZE);
  context.restore();
}

function drawItem(context: Context, { x, y, kind }: ItemShape, size: number): void {
  context.save();
  context.translate(x, y);
  drawItemIcon(context, kind, size);
  context.restore();
}

function drawNode(context: Context, node: NodeShape, moving: boolean): void {
  context.save();
  context.translate(node.x, node.y);
  // 赤は黒より明るいため、色が分からないと薄く見える。その分を太さで補う
  context.strokeStyle = node.warned ? ALERT : INK;
  context.lineWidth = node.warned ? 4.5 : 3;
  context.lineJoin = "round";
  context.fillStyle = WHITE;
  outline(context, node.kind);
  context.fill();
  context.stroke();
  drawNodeIcon(context, node.kind, NODE_RADIUS);

  drawLabel(context, node);
  if (node.overflow > 0) drawGauge(context, node);
  if (node.warned) drawWarning(context);
  context.restore();

  const stock = moving ? node.stock.slice(0, node.landed) : node.stock;
  for (const item of stock) drawItem(context, item, STOCK_SIZE);
}

/** 次に出るノードを、破線の輪郭と薄い絵で示す。出たときと、位置と大きさを変えない。 */
function drawUpcoming(context: Context, { x, y, kind, label }: UpcomingShape): void {
  context.save();
  context.translate(x, y);
  context.lineJoin = "round";
  context.fillStyle = WHITE;
  outline(context, kind);
  context.fill();
  context.save();
  // 暗いベルトと重なっても、破線が埋もれないようにする
  context.strokeStyle = PAPER;
  context.lineWidth = 8;
  context.stroke();
  context.strokeStyle = LABEL;
  context.lineWidth = 2.5;
  context.setLineDash([...UPCOMING_DASH]);
  context.stroke();
  context.restore();
  context.save();
  context.globalAlpha = UPCOMING_ALPHA;
  drawNodeIcon(context, kind, NODE_RADIUS);
  context.restore();
  writeLabel(context, label);
  context.restore();
}

/** 名札を書く。満杯なら塗った札にして、色が分からなくても見分けられるようにする。 */
function drawLabel(context: Context, { label, full, warned }: NodeShape): void {
  if (!full) {
    writeLabel(context, label);
    return;
  }
  context.font = LABEL_FONT;
  context.textAlign = "right";
  context.strokeStyle = PAPER;
  drawBadge(context, LABEL_AT, label, warned ? ALERT : LABEL);
}

/** 塗らない名札を書く。 */
function writeLabel(context: Context, label: string): void {
  context.font = LABEL_FONT;
  context.textAlign = "right";
  context.strokeStyle = PAPER;
  // 暗いベルトと重なっても読めるように、文字の間まで埋める
  context.lineWidth = 7;
  context.strokeText(label, LABEL_AT.x, LABEL_AT.y);
  context.fillStyle = LABEL;
  context.fillText(label, LABEL_AT.x, LABEL_AT.y);
}

/** 出口のラインがないことを知らせる札を、`at` を中心に描く。 */
function drawNoExit(context: Context, at: Point): void {
  const text = "出口なし";
  context.save();
  context.font = LABEL_FONT;
  context.textAlign = "right";
  context.strokeStyle = PAPER;
  drawBadge(context, { x: at.x + context.measureText(text).width / 2, y: at.y + 4 }, text, INK);
  context.restore();
}

/** 塗った札に白い文字を書く。`x` は文字の右端、`y` は下端。文字の設定は、名札のものを使う。 */
function drawBadge(context: Context, { x, y }: Point, text: string, color: string): void {
  const width = context.measureText(text).width + 10;
  context.beginPath();
  context.roundRect(x + 5 - width, y - 12, width, 16, 4);
  context.lineWidth = 4;
  context.stroke();
  context.fillStyle = color;
  context.fill();
  context.fillStyle = WHITE;
  context.fillText(text, x, y);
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
        [0, -r - 1.5],
        [r + 1.5, 0],
        [0, r + 1.5],
        [-r - 1.5, 0],
      ]);
      break;
    case "ASSEMBLY":
      // 真上を頂点にした五角形
      polygon(
        context,
        Array.from({ length: 5 }, (_, i): Dot => {
          const angle = (i / 5) * Math.PI * 2 - Math.PI / 2;
          return [Math.cos(angle) * (r + 2), Math.sin(angle) * (r + 2)];
        }),
      );
      break;
    case "PACKING":
      polygon(context, [
        [0, -r - 1.5],
        [r + 1.5, r - 4.5],
        [-r - 1.5, r - 4.5],
      ]);
      break;
    case "SHIPPING":
      context.beginPath();
      context.rect(-r + 2.25, -r + 2.25, (r - 2.25) * 2, (r - 2.25) * 2);
      break;
  }
}

/** 過密ゲージを、真上から右回りの円弧で描く。警告するまでは、目立たせない。 */
function drawGauge(context: Context, { overflow, warned }: NodeShape): void {
  const top = -Math.PI / 2;
  context.strokeStyle = warned ? ALERT : LABEL;
  context.lineWidth = warned ? 5 : 3;
  context.beginPath();
  context.arc(0, 0, GAUGE_RADIUS, top, top + Math.PI * 2 * overflow);
  context.stroke();
}

/** 警告アイコンを、過密ゲージの上に描く。 */
function drawWarning(context: Context): void {
  context.translate(0, -GAUGE_RADIUS - 6);
  polygon(context, [
    [0, -9],
    [9, 7],
    [-9, 7],
  ]);
  context.strokeStyle = ALERT;
  context.lineWidth = 3;
  context.fillStyle = ALERT;
  context.fill();
  context.stroke();
  context.fillStyle = WHITE;
  context.font = `800 12px ${FONT}`;
  context.textAlign = "center";
  context.fillText("!", 0, 5);
}
