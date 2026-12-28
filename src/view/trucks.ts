import type { NodeId } from "../generated/NodeId";
import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { NODE_RADIUS, type Point } from "./board";
import { STOCK_OFFSET, type TruckShape } from "./scene";

/** トラックが着く場所の、ノードの中心からのずれ。下の端を、ノードとおおよそそろえる。 */
const DOCK: Point = { x: NODE_RADIUS + 34, y: 6 };

// 長さは、どれも1倍速での実時間の秒

/** 集荷の時刻から数えて、近づき始めるときと、着くとき。 */
const COME = 0.8;
const ARRIVE = 0.2;
/** 近づくのにかける長さの下限。出遅れても、これより急がせない。 */
const COME_SECONDS = 0.2;
/** 箱を荷台へ移す長さと、去るのにかける長さ。 */
const LOAD_SECONDS = 0.45;
const LEAVE_SECONDS = 0.5;

type Place = Pick<TruckShape, "x" | "y" | "from">;

/** 近づいているか、着いて集荷の時刻を待っているトラック。 */
interface Coming {
  readonly place: Place;
  /** 近づいた割合と、そこまで近づいてよい割合。1 で着く。 */
  near: number;
  allowed: number;
}

/** 箱を積んで去るトラック。 */
interface Leaving {
  readonly place: Place;
  readonly loaded: number;
  /** 集荷してからの時間。 */
  age: number;
}

/**
 * 出荷のノードに来る、集荷のトラック。
 *
 * いつ来て何個積むかは Rust 側が決めていて、ここでは、その前後の動きを見せるだけにする。
 */
export class Trucks {
  readonly #coming = new Map<NodeId, Coming>();
  readonly #leaving = new Map<NodeId, Leaving>();
  /** 前に見た、来た回数。 */
  readonly #pickups = new Map<NodeId, number>();

  /** 今見せているもの。 */
  get shapes(): readonly TruckShape[] {
    const coming = [...this.#coming.values()]
      .filter(({ near }) => near > 0)
      .map(({ place, near }) => ({
        ...place,
        // 着くところは、ゆっくりにする
        away: (1 - near) ** 2,
        loaded: 0,
        loading: undefined,
      }));
    const leaving = [...this.#leaving.values()].map(({ place, loaded, age }) => {
      const driven = age - loadSeconds(loaded);
      return {
        ...place,
        // 走り出すところは、ゆっくりにする
        away: (Math.max(driven, 0) / LEAVE_SECONDS) ** 2,
        loaded,
        loading: driven < 0 ? age / LOAD_SECONDS : undefined,
      };
    });
    return [...coming, ...leaving];
  }

  /** 今の状態に合わせて、来るトラックと去るトラックを決める。 */
  push(snapshot: Snapshot): void {
    for (const { id, x, y, truck } of snapshot.nodes) {
      if (!truck) continue;
      const { wait, pickups, loaded } = truck;
      const place: Place = {
        x: x + DOCK.x,
        y: y + DOCK.y,
        from: { x, y: y + STOCK_OFFSET },
      };
      if (pickups > (this.#pickups.get(id) ?? pickups)) {
        this.#coming.delete(id);
        this.#leaving.set(id, { place, loaded, age: 0 });
      }
      this.#pickups.set(id, pickups);

      const allowed = nearAt(wait / snapshot.normalSpeed);
      const coming = this.#coming.get(id);
      if (coming) coming.allowed = allowed;
      else if (allowed > 0) this.#coming.set(id, { place, near: 0, allowed });
    }
  }

  /**
   * 表示を実時間で `seconds` 秒だけ進め、去り終えたものを消す。
   *
   * 集荷の時刻に遅れないように、再生速度に合わせて速める。停止中も1倍速で進め、去り切ってから止まる。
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
      if (truck.age >= loadSeconds(truck.loaded) + LEAVE_SECONDS) this.#leaving.delete(id);
    }
  }
}

/** 集荷までの時間から、近づいてよい割合を求める。 */
function nearAt(wait: number): number {
  return Math.min(Math.max((COME - wait) / (COME - ARRIVE), 0), 1);
}

/** `loaded` 個を荷台へ移す長さ。箱がなければ、すぐに去る。 */
function loadSeconds(loaded: number): number {
  return loaded > 0 ? LOAD_SECONDS : 0;
}
