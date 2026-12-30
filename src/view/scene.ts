import type { Candidate } from "../generated/Candidate";
import type { ItemKind } from "../generated/ItemKind";
import type { LineId } from "../generated/LineId";
import type { NodeId } from "../generated/NodeId";
import type { NodeKind } from "../generated/NodeKind";
import type { NodeView } from "../generated/NodeView";
import type { Snapshot } from "../generated/Snapshot";
import { NODE_RADIUS, type Point } from "./board";
import { lineAt, nodeAt } from "./hit";

/** ノードの中心から、根元の矢印までの長さ。 */
const ARROW_DISTANCE = NODE_RADIUS + 15;

/** 保管中の物資を並べる間隔と、ノードの中心からの下がり、並べる数の上限。 */
const STOCK_GAP = 10;
export const STOCK_OFFSET = NODE_RADIUS + 15;
const STOCK_SHOWN = 10;

/** 「出口なし」の札の大きさと、ノードの中心から見た置き場所。自分のノードとは重ならない。 */
const NO_EXIT_SIZE = { width: 56, height: 16 };
const NO_EXIT_PLACES = [
  // 出口がなければ矢印も出ないため、まず矢印の出る右側に置く
  { x: 65, y: 0 },
  // 保管中の物資の下と、警告アイコンの上
  { x: 0, y: 58 },
  { x: 0, y: -58 },
] as const;
/** ほかのノードと重ならないとみなす、中心からの距離。外形の太さを含む。 */
const NODE_CLEARANCE = NODE_RADIUS + 6;

/**
 * つながっていないノードのそばを通るラインを、途切れさせる距離。
 *
 * ベルトの中心が `PASS_DISTANCE` より近ければ過密ゲージに重なるため、半径 `GAP_RADIUS` の中を見せない。
 */
const PASS_DISTANCE = NODE_RADIUS + 17;
const GAP_RADIUS = NODE_RADIUS + 23;
/** これより短い区間は、切れ端に見えるので見せない。 */
const MIN_VISIBLE = 20;

/** ラインを見分けるための色。工程や物資の意味は持たない。 */
const LINE_COLORS = ["#2f80ed", "#f2994a", "#27ae60", "#9b51e0", "#eb5757", "#16a085"] as const;

/** 工程の名前。 */
export const NODE_NAMES: Record<NodeKind, string> = {
  SUPPLY: "仕入れ",
  PROCESS: "生産",
  ASSEMBLY: "組立",
  PACKING: "梱包",
  SHIPPING: "出荷",
};

/** 送り元と送り先を結ぶ帯。 */
export interface LineShape {
  readonly from: Point;
  readonly to: Point;
  readonly color: string;
  readonly draining: boolean;
  /** ポインタが指しているか。 */
  readonly hovered: boolean;
  /** つながっていないノードの下を通るときの分け方。通らなければ `undefined`。 */
  readonly passing?: Passing | undefined;
}

/** つながっていないノードの下を通るラインの、見せる区間と、隠れる区間。 */
export interface Passing {
  readonly visible: readonly Segment[];
  readonly hidden: readonly Segment[];
}

/** 2つの点を結ぶ区間。 */
export interface Segment {
  readonly from: Point;
  readonly to: Point;
}

/** ラインの根元に置く矢印。 */
export interface ArrowShape extends Point {
  /** 送り先の向き（ラジアン）。 */
  readonly angle: number;
  readonly color: string;
  /** 分岐のうち、次に流れるラインとして強調するか。 */
  readonly emphasized: boolean;
}

export interface ItemShape extends Point {
  readonly kind: ItemKind;
}

/** 搬送中の物資。 */
export interface MovingShape extends ItemShape {
  /** 載っているラインの、見せる区間。途切れなければ `undefined`。 */
  readonly visible?: readonly Segment[] | undefined;
}

export interface NodeShape extends Point {
  readonly kind: NodeKind;
  /** 工程名と、保管数／上限。 */
  readonly label: string;
  /** 保管数が上限に達しているか。 */
  readonly full: boolean;
  /** 過密ゲージ。1 で満了する。 */
  readonly overflow: number;
  /** 過密を警告しているか。 */
  readonly warned: boolean;
  /** 出口のラインがないことを知らせる札の中心。出口があれば `undefined`。 */
  readonly noExit: Point | undefined;
  /** 保管中の物資。 */
  readonly stock: readonly ItemShape[];
  /** 保管中の物資のうち、列に並んでいる数。納品のトラックから移っている途中のものを除く。 */
  readonly landed: number;
  /** ゲームオーバーの原因になったか。 */
  readonly cause: boolean;
}

/** 予告している、次に出るノード。 */
export interface UpcomingShape extends Point {
  readonly kind: NodeKind;
  readonly label: string;
}

/** ドラッグ中に、つなげる相手として強調するノード。 */
export interface TargetShape extends Point {
  /** ドラッグの先が重なっているか。 */
  readonly hovered: boolean;
}

/** ドラッグ中の仮の線。 */
export interface PreviewShape {
  readonly from: Point;
  readonly to: Point;
  /** 重なっている相手につなげるか。相手がいないか、まだ分からなければ `undefined`。 */
  readonly allowed: boolean | undefined;
  /** 必要な残量など、相手に添える文。 */
  readonly note: string | undefined;
}

/** 操作の途中の様子。位置は盤面の座標で表す。 */
export interface Overlay {
  readonly pointer?: Point | undefined;
  readonly drag?:
    | {
        readonly from: NodeId;
        /** つなげる相手。まだ分からなければ `undefined`。 */
        readonly candidates: readonly Candidate[] | undefined;
      }
    | undefined;
  /** タッチで選んだライン。 */
  readonly selected?: LineId | undefined;
}

/** 手応えとして、浮かべて見せる短い文。 */
export interface FloatShape extends Point {
  readonly text: string;
  /** 見せ始めを 0、消えるときを 1 とした進み具合。 */
  readonly progress: number;
}

/** 線が効いたノードから広げる輪。 */
export interface PulseShape extends Point {
  /** 見せ始めを 0、消えるときを 1 とした進み具合。 */
  readonly progress: number;
}

/** ノードに来るトラック。位置は、着いたときの中心。 */
export interface TruckShape extends Point {
  readonly node: NodeId;
  /** 来る側。納品は左から来て荷を下ろし、集荷は右から来て荷を積む。どちらも、来た側へ去る。 */
  readonly side: "left" | "right";
  /** 着く場所からの離れ具合。0 で着いていて、1 で見えなくなる。 */
  readonly away: number;
  readonly cargo: ItemKind;
  /** 荷台に載っている荷の数。移している途中のものは含めない。 */
  readonly kept: number;
  /** 荷台と保管の列の間で移している荷。移していなければ `undefined`。 */
  readonly moving: Moving | undefined;
}

/** 荷台と保管の列の間で、荷を移しているところ。 */
export interface Moving {
  /** 移し始めを 0、移し終わりを 1 とした進み具合。 */
  readonly progress: number;
  /** 移す荷ごとの、保管の列での位置。先に移すものから並ぶ。 */
  readonly slots: readonly Point[];
}

/** 手応えとして、短い間だけ見せるもの。 */
export interface EffectShapes {
  readonly floats: readonly FloatShape[];
  readonly pulses: readonly PulseShape[];
  readonly trucks: readonly TruckShape[];
}

/** 盤面に描くもの。位置は盤面の座標で表す。 */
export interface Scene extends EffectShapes {
  readonly lines: readonly LineShape[];
  readonly arrows: readonly ArrowShape[];
  readonly items: readonly MovingShape[];
  readonly nodes: readonly NodeShape[];
  readonly upcoming: UpcomingShape | undefined;
  readonly targets: readonly TargetShape[];
  readonly preview: PreviewShape | undefined;
}

/** スナップショット、操作の途中の様子、手応えから、盤面に描くものを決める。 */
export function sceneOf(
  snapshot: Snapshot,
  overlay: Overlay = {},
  effects: EffectShapes = { floats: [], pulses: [], trucks: [] },
): Scene {
  const nodes = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const hovered = hoveredLine(snapshot, overlay);
  const branches = snapshot.lines.filter((line) => !line.draining);
  const [lines, arrows, items]: [LineShape[], ArrowShape[], MovingShape[]] = [[], [], []];
  for (const line of snapshot.lines) {
    const [from, to] = [nodes.get(line.from), nodes.get(line.to)];
    if (!from || !to) continue;
    const color = colorOf(line.id);
    const passing = passingUnder(from, to, snapshot.nodes);
    lines.push({
      from: { x: from.x, y: from.y },
      to: { x: to.x, y: to.y },
      color,
      draining: line.draining,
      hovered: line.id === hovered,
      passing,
    });
    for (const item of line.items) {
      items.push({
        ...pointBetween(from, to, item.progress),
        kind: item.kind,
        visible: passing?.visible,
      });
    }
    if (line.draining) continue;
    const angle = Math.atan2(to.y - from.y, to.x - from.x);
    arrows.push({
      x: from.x + Math.cos(angle) * ARROW_DISTANCE,
      y: from.y + Math.sin(angle) * ARROW_DISTANCE,
      angle,
      color,
      emphasized: line.next && branches.filter((other) => other.from === line.from).length >= 2,
    });
  }
  return {
    lines,
    arrows,
    items,
    nodes: snapshot.nodes.map((node) => nodeShape(node, snapshot, effects.trucks)),
    upcoming: upcomingShape(snapshot),
    ...dragShapes(snapshot, overlay),
    ...effects,
  };
}

/** 太く示すラインの ID を返す。タッチで選んだラインか、指している撤去できるライン。 */
function hoveredLine(snapshot: Snapshot, { pointer, drag, selected }: Overlay): LineId | undefined {
  if (drag || snapshot.phase !== "PLAYING") return undefined;
  if (selected !== undefined) return selected;
  if (!pointer) return undefined;
  const line = lineAt(snapshot, pointer);
  return line?.draining ? undefined : line?.id;
}

/** ドラッグ中の、つなげる相手の強調と仮の線を決める。 */
function dragShapes(
  snapshot: Snapshot,
  { pointer, drag }: Overlay,
): Pick<Scene, "targets" | "preview"> {
  const from = snapshot.nodes.find((node) => node.id === drag?.from);
  if (!pointer || !drag || !from) return { targets: [], preview: undefined };

  const over = nodeAt(snapshot, pointer);
  const costs = new Map(drag.candidates?.map(({ to, cost }) => [to, cost]));
  const targets = snapshot.nodes
    .filter((node) => costs.has(node.id))
    .map((node) => ({ x: node.x, y: node.y, hovered: node === over }));
  // 相手が決まるまでと、押したノードの上では、つなげるかを示さない
  const judged = over && over !== from && drag.candidates;
  const cost = over && costs.get(over.id);
  const end = over ?? pointer;
  return {
    targets,
    preview: {
      from: { x: from.x, y: from.y },
      to: { x: end.x, y: end.y },
      allowed: judged ? cost !== undefined : undefined,
      note: judged ? noteOf(cost) : undefined,
    },
  };
}

function noteOf(cost: number | undefined): string {
  if (cost === undefined) return "つなげません";
  return cost === 0 ? "撤去を取り消す" : `必要な残量 ${cost.toString()}`;
}

/** ラインの ID から色を決める。ほかのラインが増えたり減ったりしても変わらない。 */
function colorOf(id: LineId): string {
  return LINE_COLORS[id % LINE_COLORS.length] ?? LINE_COLORS[0];
}

function pointBetween(from: Point, to: Point, ratio: number): Point {
  return { x: from.x + (to.x - from.x) * ratio, y: from.y + (to.y - from.y) * ratio };
}

/** ラインを、見せる区間と、つながっていないノードの下に隠れる区間に分ける。隠れなければ `undefined`。 */
function passingUnder(
  from: NodeView,
  to: NodeView,
  nodes: readonly NodeView[],
): Passing | undefined {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const length = Math.hypot(dx, dy);
  // 区間の両端は、送り元からの長さで表す
  const gaps = nodes.flatMap((node) => {
    if (node.id === from.id || node.id === to.id) return [];
    const [x, y] = [node.x - from.x, node.y - from.y];
    const along = (x * dx + y * dy) / length;
    const away = Math.abs(x * dy - y * dx) / length;
    if (along < 0 || along > length || away >= PASS_DISTANCE) return [];
    const half = Math.sqrt(GAP_RADIUS ** 2 - away ** 2);
    return [{ start: along - half, end: along + half }];
  });
  if (gaps.length === 0) return undefined;

  const segment = (start: number, end: number): Segment => ({
    from: pointBetween(from, to, start / length),
    to: pointBetween(from, to, end / length),
  });
  const [visible, hidden]: [Segment[], Segment[]] = [[], []];
  // 次に見せる区間の始まりと、まだ渡していない隠れる区間の始まり
  let [next, covered] = [0, 0];
  const show = (end: number) => {
    if (end - next < MIN_VISIBLE) return;
    if (next > covered) hidden.push(segment(covered, next));
    visible.push(segment(next, end));
    covered = end;
  };
  for (const { start, end } of gaps.sort((a, b) => a.start - b.start)) {
    show(start);
    next = Math.max(next, end);
  }
  show(length);
  if (covered < length) hidden.push(segment(covered, length));
  return { visible, hidden };
}

/** 「出口なし」の札の中心を、`others` と重ならないように決める。どこも空いていなければ、右に置く。 */
function noExitAt(node: Point, others: readonly Point[]): Point {
  const at = ({ x, y }: Point): Point => ({ x: node.x + x, y: node.y + y });
  const free = NO_EXIT_PLACES.find((place) => !others.some((other) => covers(at(place), other)));
  return at(free ?? NO_EXIT_PLACES[0]);
}

/** `place` を中心に置いた「出口なし」の札が、ノードと重なるか。 */
function covers(place: Point, node: Point): boolean {
  const dx = Math.max(Math.abs(node.x - place.x) - NO_EXIT_SIZE.width / 2, 0);
  const dy = Math.max(Math.abs(node.y - place.y) - NO_EXIT_SIZE.height / 2, 0);
  return Math.hypot(dx, dy) < NODE_CLEARANCE;
}

function upcomingShape({ upcoming }: Snapshot): UpcomingShape | undefined {
  return upcoming ? { ...upcoming, label: `次は${NODE_NAMES[upcoming.kind]}` } : undefined;
}

/** 1つの荷を移すのにかける、全体に対する割合。残りの間に、順にずらして動かし始める。 */
const CARRY_SPAN = 0.6;

/** 全体の進み具合が `progress` のとき、`count` 個のうち `index` 番目の荷が、どこまで移ったか。 */
export function carriedRatio(index: number, count: number, progress: number): number {
  const start = (index / count) * (1 - CARRY_SPAN);
  return Math.min(Math.max((progress - start) / CARRY_SPAN, 0), 1);
}

/** 保管中の物資を `count` 個並べたときの、`index` 番目の位置。左右の中央にそろえる。 */
export function stockSlot(node: Point, index: number, count: number): Point {
  return { x: node.x + (index - (count - 1) / 2) * STOCK_GAP, y: node.y + STOCK_OFFSET };
}

/**
 * 保管の列に、最後に加わった `count` 個の位置。
 *
 * もう送り出した分は列の先頭に、並べきれない分は列の端に置く。
 */
export function newestSlots(node: NodeView, count: number): Point[] {
  const stored = node.items.length;
  const shown = Math.min(Math.max(stored, 1), STOCK_SHOWN);
  return Array.from({ length: count }, (_, i) => {
    const index = Math.min(Math.max(stored - count + i, 0), shown - 1);
    return stockSlot(node, index, shown);
  });
}

/** 納品のトラックから、保管の列へ移っている途中の数。 */
function countLanding(id: NodeId, trucks: readonly TruckShape[]): number {
  const truck = trucks.find(({ node, side }) => node === id && side === "left");
  if (!truck?.moving) return 0;
  const { progress, slots } = truck.moving;
  return slots.filter((_, i) => carriedRatio(i, slots.length, progress) < 1).length;
}

function nodeShape(
  node: NodeView,
  { nodes, upcoming, overflowedNode }: Snapshot,
  trucks: readonly TruckShape[],
): NodeShape {
  const { x, y, kind, items, maxCap, overflow, warned, stranded } = node;
  const shown = items.slice(0, STOCK_SHOWN);
  return {
    x,
    y,
    kind,
    label: `${NODE_NAMES[kind]} ${items.length.toString()}/${maxCap.toString()}`,
    full: items.length >= maxCap,
    overflow,
    warned,
    noExit: stranded ? noExitAt(node, upcoming ? [...nodes, upcoming] : nodes) : undefined,
    stock: shown.map((item, i) => ({ ...stockSlot(node, i, shown.length), kind: item })),
    landed: Math.max(items.length - countLanding(node.id, trucks), 0),
    cause: node.id === overflowedNode,
  };
}
