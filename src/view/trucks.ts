import type { NodeId } from "../generated/NodeId";
import type { NodeView } from "../generated/NodeView";
import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { NODE_RADIUS, type Point } from "./board";
import { newestSlots, stockSlot, type TruckShape } from "./scene";

/** トラックが着く場所の、ノードの中心からのずれ。右に着くときで表す。下の端を、ノードとおおよそそろえる。 */
const DOCK: Point = { x: NODE_RADIUS + 34, y: 6 };

// 長さは、どれも1倍速での実時間の秒

/** 来る時刻から数えて、近づき始めるときと、着くとき。 */
const COME = 0.8;
const ARRIVE = 0.2;
/** 近づくのにかける長さの下限。出遅れても、これより急がせない。 */
const COME_SECONDS = 0.2;
/** 荷を移す長さと、去るのにかける長さ。 */
const CARRY_SECONDS = 0.45;
const LEAVE_SECONDS = 0.5;

type Place = Pick<TruckShape, "node" | "side" | "x" | "y" | "cargo">;

/** 近づいているか、着いて時刻を待っているトラック。 */
interface Coming {
  readonly place: Place;
  /** 積んで来た荷の数。 */
  readonly brought: number;
  /** 近づいた割合と、そこまで近づいてよい割合。1 で着く。 */
  near: number;
  allowed: number;
}

/** 荷を移して去るトラック。 */
interface Leaving {
  readonly place: Place;
  /** 移す荷のほかに、荷台に載っている荷の数。 */
  readonly kept: number;
  /** 移す荷の、保管の列での位置。 */
  slots: readonly Point[];
  /** 時刻になってからの時間。 */
  age: number;
}

/**
 * 仕入れに来る納品のトラックと、出荷に来る集荷のトラック。
 *
 * いつ来て何個移すかは Rust 側が決めていて、ここでは、その前後の動きを見せるだけにする。
 */
export class Trucks {
  readonly #coming = new Map<NodeId, Coming>();
  readonly #leaving = new Map<NodeId, Leaving>();
  /** 前に見た、来た回数。 */
  readonly #visits = new Map<NodeId, number>();

  /** 今見せているもの。 */
  get shapes(): readonly TruckShape[] {
    const coming = [...this.#coming.values()]
      .filter(({ near }) => near > 0)
      .map(({ place, brought, near }) => ({
        ...place,
        // 着くところは、ゆっくりにする
        away: (1 - near) ** 2,
        kept: brought,
        moving: undefined,
      }));
    const leaving = [...this.#leaving.values()].map(({ place, kept, slots, age }) => {
      const driven = age - carrySeconds(slots);
      if (driven < 0) {
        return { ...place, away: 0, kept, moving: { progress: age / CARRY_SECONDS, slots } };
      }
      return {
        ...place,
        // 走り出すところは、ゆっくりにする
        away: (driven / LEAVE_SECONDS) ** 2,
        kept: place.side === "right" ? kept + slots.length : kept,
        moving: undefined,
      };
    });
    return [...coming, ...leaving];
  }

  /** 今の状態に合わせて、来るトラックと去るトラックを決める。 */
  push(snapshot: Snapshot): void {
    for (const node of snapshot.nodes) {
      const { id, truck } = node;
      if (!truck) continue;
      const { wait, visits, brought, moved } = truck;
      const place = placeOf(node);
      const unloading = place.side === "left";
      if (visits > (this.#visits.get(id) ?? visits)) {
        this.#coming.delete(id);
        const slots = Array.from({ length: moved }, (_, i) => stockSlot(node, i, moved));
        const kept = unloading ? brought - moved : 0;
        this.#leaving.set(id, { place, kept, slots, age: 0 });
      }
      this.#visits.set(id, visits);

      const leaving = this.#leaving.get(id);
      // 列は、移している間にも送り出されてずれる
      if (leaving && unloading) leaving.slots = newestSlots(node, moved);

      const allowed = nearAt(wait / snapshot.normalSpeed);
      const coming = this.#coming.get(id);
      if (coming) coming.allowed = allowed;
      else if (allowed > 0) this.#coming.set(id, { place, brought, near: 0, allowed });
    }
  }

  /**
   * 表示を実時間で `seconds` 秒だけ進め、去り終えたものを消す。
   *
   * 次の時刻に遅れないように、再生速度に合わせて速める。停止中も1倍速で進め、去り切ってから止まる。
   */
  advance(seconds: number, speed: Speed = 1): void {
    const passed = seconds * Math.max(speed, 1);
    for (const [id, truck] of this.#coming) {
      // 前のトラックとすれ違わせない
      if (this.#leaving.has(id)) continue;
      truck.near = Math.min(truck.near + passed / COME_SECONDS, truck.allowed);
    }
    for (const [id, truck] of this.#leaving) {
      truck.age += passed;
      if (truck.age >= carrySeconds(truck.slots) + LEAVE_SECONDS) this.#leaving.delete(id);
    }
  }
}

/** トラックが着く場所と、運ぶ荷。仕入れには左から原材料を届け、出荷には右から箱を取りに来る。 */
function placeOf({ id, kind, x, y }: NodeView): Place {
  return kind === "SUPPLY"
    ? { node: id, side: "left", x: x - DOCK.x, y: y + DOCK.y, cargo: "raw" }
    : { node: id, side: "right", x: x + DOCK.x, y: y + DOCK.y, cargo: "packed" };
}

/** 来るまでの時間から、近づいてよい割合を求める。 */
function nearAt(wait: number): number {
  return Math.min(Math.max((COME - wait) / (COME - ARRIVE), 0), 1);
}

/** `slots` の分の荷を移す長さ。荷がなければ、すぐに去る。 */
function carrySeconds(slots: readonly Point[]): number {
  return slots.length > 0 ? CARRY_SECONDS : 0;
}
