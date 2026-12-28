import type { NodeId } from "../generated/NodeId";
import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { NODE_RADIUS, type Point } from "./board";
import { STOCK_OFFSET, type TruckShape } from "./scene";

/** トラックが着く場所の、ノードの中心からのずれ。下の端を、ノードとおおよそそろえる。 */
const DOCK: Point = { x: NODE_RADIUS + 29, y: 6 };

/** 最後の1個の作業のうち、近づき始めるとき、着くとき、積み始めるときの進み具合。 */
const COME = 0.2;
const ARRIVE = 0.6;
const LOAD = 0.7;

/** 近づくのにかける長さの下限（1倍速での実時間の秒）。出遅れても、これより急がせない。 */
const COME_SECONDS = 0.2;
/** 去るのにかける長さ（1倍速での実時間の秒）。続けて出荷しても、次のトラックが間に合うようにする。 */
const LEAVE_SECONDS = 0.5;

type Place = Pick<TruckShape, "node" | "x" | "y" | "from">;

/** 近づいているか、着いて待っているトラック。 */
interface Coming {
  readonly place: Place;
  /** 来ると決めたときの、出荷した数。 */
  readonly shipped: number;
  /** 待っている間に出荷した箱を、積んでいるか。 */
  loaded: boolean;
  /** 近づいた割合と、そこまで近づいてよい割合。1 で着く。 */
  near: number;
  allowed: number;
  /** 最後の1個の作業の進み具合。途中で次の物資が届いたら 0 にする。 */
  work: number;
}

/** 箱を積んで去るトラック。 */
interface Leaving {
  readonly place: Place;
  /** 去り始めてからの時間（秒）。 */
  age: number;
}

/**
 * 出荷のノードが空になるときの、集荷のトラック。
 *
 * いつ空になるかは Rust 側が決めていて、ここでは、作業の進み具合に合わせて見せるだけにする。
 */
export class Trucks {
  readonly #coming = new Map<NodeId, Coming>();
  readonly #leaving = new Map<NodeId, Leaving>();
  /** 前に見た、空になった回数。 */
  readonly #emptied = new Map<NodeId, number>();

  /** 今見せているもの。 */
  get shapes(): readonly TruckShape[] {
    const coming = [...this.#coming.values()]
      .filter(({ near }) => near > 0)
      .map(({ place, loaded, near, work }) => ({
        ...place,
        // 着くところは、ゆっくりにする
        away: (1 - near) ** 2,
        loaded,
        loading: near === 1 && work >= LOAD ? (work - LOAD) / (1 - LOAD) : undefined,
      }));
    const leaving = [...this.#leaving.values()].map(({ place, age }) => ({
      ...place,
      // 走り出すところは、ゆっくりにする
      away: (age / LEAVE_SECONDS) ** 2,
      loaded: true,
      loading: undefined,
    }));
    return [...coming, ...leaving];
  }

  /** 今の状態に合わせて、来るトラックと去るトラックを決める。 */
  push(snapshot: Snapshot): void {
    for (const { id, x, y, shipped, emptied, lastShipment } of snapshot.nodes) {
      const place: Place = {
        node: id,
        x: x + DOCK.x,
        y: y + DOCK.y,
        from: { x, y: y + STOCK_OFFSET },
      };
      if (emptied > (this.#emptied.get(id) ?? emptied)) {
        this.#coming.delete(id);
        this.#leaving.set(id, { place, age: 0 });
      }
      this.#emptied.set(id, emptied);

      const truck = this.#coming.get(id);
      if (truck) {
        truck.work = lastShipment ?? 0;
        truck.loaded = shipped > truck.shipped;
        // 途中で次の物資が届いたら、着くところまでは進める
        truck.allowed = Math.max(truck.allowed, lastShipment === null ? 1 : nearAt(lastShipment));
      } else if (lastShipment !== null && lastShipment > COME) {
        const allowed = nearAt(lastShipment);
        const work = lastShipment;
        this.#coming.set(id, { place, shipped, loaded: false, near: 0, allowed, work });
      }
    }
  }

  /**
   * 表示を実時間で `seconds` 秒だけ進め、去り終えたものを消す。
   *
   * 作業に遅れないように、再生速度に合わせて速める。停止中も1倍速で進め、去り切ってから止まる。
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
      if (truck.age >= LEAVE_SECONDS) this.#leaving.delete(id);
    }
  }
}

/** 作業の進み具合から、近づいてよい割合を求める。 */
function nearAt(work: number): number {
  return Math.min(Math.max((work - COME) / (ARRIVE - COME), 0), 1);
}
