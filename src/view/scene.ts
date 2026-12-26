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
const ARROW_DISTANCE = NODE_RADIUS + 20;

/** 保管中の物資を並べる間隔と、ノードの中心からの下がり、並べる数の上限。 */
const STOCK_GAP = 13;
const STOCK_OFFSET = NODE_RADIUS + 18;
const STOCK_SHOWN = 10;

/** 「出口なし」の札の大きさと、ノードの中心から見た置き場所。自分のノードとは重ならない。 */
const NO_EXIT_SIZE = { width: 56, height: 16 };
const NO_EXIT_PLACES = [
  // 出口がなければ矢印も出ないため、まず矢印の出る右側に置く
  { x: 74, y: 0 },
  // 保管中の物資の下と、警告アイコンの上
  { x: 0, y: 66 },
  { x: 0, y: -66 },
] as const;
/** ほかのノードと重ならないとみなす、中心からの距離。外形の太さを含む。 */
const NODE_CLEARANCE = NODE_RADIUS + 6;

/** ラインを見分けるための色。工程や物資の意味は持たない。 */
const LINE_COLORS = ["#2f80ed", "#f2994a", "#27ae60", "#9b51e0", "#eb5757", "#16a085"] as const;

/** 工程の名前。 */
export const NODE_NAMES: Record<NodeKind, string> = {
  SUPPLY: "仕入れ",
  PROCESS: "生産",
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
  /** ゲームオーバーの原因になったか。 */
  readonly cause: boolean;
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

/** 手応えとして、短い間だけ見せるもの。 */
export interface EffectShapes {
  readonly floats: readonly FloatShape[];
  readonly pulses: readonly PulseShape[];
}

/** 盤面に描くもの。位置は盤面の座標で表す。 */
export interface Scene extends EffectShapes {
  readonly lines: readonly LineShape[];
  readonly arrows: readonly ArrowShape[];
  readonly items: readonly ItemShape[];
  readonly nodes: readonly NodeShape[];
  readonly targets: readonly TargetShape[];
  readonly preview: PreviewShape | undefined;
}

/** スナップショット、操作の途中の様子、手応えから、盤面に描くものを決める。 */
export function sceneOf(
  snapshot: Snapshot,
  overlay: Overlay = {},
  effects: EffectShapes = { floats: [], pulses: [] },
): Scene {
  const nodes = new Map(snapshot.nodes.map((node) => [node.id, node]));
  const hovered = hoveredLine(snapshot, overlay);
  const branches = snapshot.lines.filter((line) => !line.draining);
  const [lines, arrows, items]: [LineShape[], ArrowShape[], ItemShape[]] = [[], [], []];
  for (const line of snapshot.lines) {
    const [from, to] = [nodes.get(line.from), nodes.get(line.to)];
    if (!from || !to) continue;
    const color = colorOf(line.id);
    lines.push({
      from: { x: from.x, y: from.y },
      to: { x: to.x, y: to.y },
      color,
      draining: line.draining,
      hovered: line.id === hovered,
    });
    for (const item of line.items) {
      items.push({ ...pointBetween(from, to, item.progress), kind: item.kind });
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
    nodes: snapshot.nodes.map((node) => nodeShape(node, snapshot)),
    ...dragShapes(snapshot, overlay),
    ...effects,
  };
}

/** 撤去できるラインを指していれば、その ID を返す。 */
function hoveredLine(snapshot: Snapshot, { pointer, drag }: Overlay): LineId | undefined {
  if (!pointer || drag || snapshot.phase !== "PLAYING") return undefined;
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

/** 「出口なし」の札の中心を、ほかのノードと重ならないように決める。どこも空いていなければ、右に置く。 */
function noExitAt(node: Point, nodes: readonly Point[]): Point {
  const at = ({ x, y }: Point): Point => ({ x: node.x + x, y: node.y + y });
  const free = NO_EXIT_PLACES.find((place) => !nodes.some((other) => covers(at(place), other)));
  return at(free ?? NO_EXIT_PLACES[0]);
}

/** `place` を中心に置いた「出口なし」の札が、ノードと重なるか。 */
function covers(place: Point, node: Point): boolean {
  const dx = Math.max(Math.abs(node.x - place.x) - NO_EXIT_SIZE.width / 2, 0);
  const dy = Math.max(Math.abs(node.y - place.y) - NO_EXIT_SIZE.height / 2, 0);
  return Math.hypot(dx, dy) < NODE_CLEARANCE;
}

function nodeShape(node: NodeView, { nodes, overflowedNode }: Snapshot): NodeShape {
  const { x, y, kind, items, maxCap, overflow, warned, stranded } = node;
  const shown = items.slice(0, STOCK_SHOWN);
  const left = x - ((shown.length - 1) * STOCK_GAP) / 2;
  return {
    x,
    y,
    kind,
    label: `${NODE_NAMES[kind]} ${items.length.toString()}/${maxCap.toString()}`,
    full: items.length >= maxCap,
    overflow,
    warned,
    noExit: stranded ? noExitAt(node, nodes) : undefined,
    stock: shown.map((item, i) => ({ x: left + i * STOCK_GAP, y: y + STOCK_OFFSET, kind: item })),
    cause: node.id === overflowedNode,
  };
}
