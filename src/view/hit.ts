import type { LineView } from "../generated/LineView";
import type { NodeView } from "../generated/NodeView";
import type { Snapshot } from "../generated/Snapshot";
import { NODE_RADIUS, type Point } from "./board";

/** ノードを拾う、中心からの距離（盤面の px）。押しやすいように縁より外まで広げる。 */
const NODE_REACH = NODE_RADIUS + 17;

/** ラインを拾う、帯の中心からの距離（盤面の px）。 */
export const LINE_REACH = 14;

/** その位置にあるノードを返す。 */
export function nodeAt(snapshot: Snapshot, point: Point): NodeView | undefined {
  return snapshot.nodes.find((node) => distance(node, point) <= NODE_REACH);
}

/**
 * その位置にあるラインのうち、一番近いものを返す。
 *
 * `reach` は、拾う距離（盤面の px）。ノードの上では、つながるラインがすべて重なって選べないため、何も返さない。
 */
export function lineAt(snapshot: Snapshot, point: Point, reach = LINE_REACH): LineView | undefined {
  if (snapshot.nodes.some((node) => distance(node, point) <= NODE_RADIUS)) return undefined;
  const nodes = new Map(snapshot.nodes.map((node) => [node.id, node]));
  let nearest: LineView | undefined;
  let limit = reach;
  for (const line of snapshot.lines) {
    const [from, to] = [nodes.get(line.from), nodes.get(line.to)];
    if (!from || !to) continue;
    const away = distanceToSegment(point, from, to);
    if (away > limit) continue;
    nearest = line;
    limit = away;
  }
  return nearest;
}

function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** 点から、両端のある線までの距離を求める。 */
function distanceToSegment(point: Point, from: Point, to: Point): number {
  const [dx, dy] = [to.x - from.x, to.y - from.y];
  const along = ((point.x - from.x) * dx + (point.y - from.y) * dy) / (dx * dx + dy * dy);
  const ratio = Math.min(Math.max(along, 0), 1);
  return distance(point, { x: from.x + dx * ratio, y: from.y + dy * ratio });
}
