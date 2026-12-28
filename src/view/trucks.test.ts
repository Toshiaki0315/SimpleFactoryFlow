import { describe, expect, test } from "vitest";

import balance from "../../data/balance.json";
import { nodeOf, snapshotOf } from "../../tests/snapshot";
import type { NodeView } from "../generated/NodeView";
import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { NODE_RADIUS } from "./board";
import type { TruckShape } from "./scene";
import { Trucks } from "./trucks";

/** 出荷ノード1つの盤面。 */
function station(changes: Partial<NodeView> = {}): Snapshot {
  return snapshotOf({ nodes: [nodeOf({ id: "t1", kind: "SHIPPING", ...changes })] });
}

/** 最後の1個の作業が、`progress` まで進んだ盤面。 */
function last(progress: number, changes: Partial<NodeView> = {}): Snapshot {
  return station({ items: ["packed"], lastShipment: progress, ...changes });
}

/** 1個より多く残っていて、次の出荷では空にならない盤面。 */
function busy(shipped = 0): Snapshot {
  return station({ items: ["packed", "packed"], shipped });
}

/** 出荷して空になった盤面。 */
function empty(emptied: number, shipped = emptied): Snapshot {
  return station({ emptied, shipped });
}

/** 今見せているトラック。1台だけのはず。 */
function only(trucks: Trucks): TruckShape {
  const [truck, ...others] = trucks.shapes;
  expect(others).toEqual([]);
  if (!truck) throw new Error("トラックがいません");
  return truck;
}

/** 作業を `from` から `to` まで、実時間の `seconds` 秒をかけて少しずつ進める。 */
function work(trucks: Trucks, from: number, to: number, seconds: number): void {
  const steps = 60;
  for (let i = 1; i <= steps; i += 1) {
    trucks.push(last(from + ((to - from) * i) / steps));
    trucks.advance(seconds / steps);
  }
}

/** 最後の1個の作業が、積み始める前まで進み、トラックが着いて待っているところ。 */
function docked(): Trucks {
  const trucks = new Trucks();
  trucks.push(last(0));
  work(trucks, 0, 0.65, 1);
  return trucks;
}

describe("来るところ", () => {
  test("最後の1個でなければ、来ない", () => {
    const trucks = new Trucks();
    trucks.push(busy());
    trucks.advance(1);
    trucks.push(busy(1));
    expect(trucks.shapes).toEqual([]);
  });

  test("最後の1個の作業が進むと、空のまま右から近づき、ノードの右に着く", () => {
    const trucks = new Trucks();
    trucks.push(last(0));
    expect(trucks.shapes).toEqual([]);
    const aways: number[] = [];
    for (let i = 0; i < 6; i += 1) {
      work(trucks, i / 10, (i + 1) / 10, 0.2);
      aways.push(...trucks.shapes.map(({ away }) => away));
      expect(trucks.shapes.some(({ loaded }) => loaded)).toBe(false);
    }
    expect(aways.length).toBeGreaterThanOrEqual(4);
    expect(aways).toEqual([...aways].sort((a, b) => b - a));
    expect(aways.at(-1)).toBe(0);
    const { x, y } = only(trucks);
    expect(x).toBeGreaterThan(200 + NODE_RADIUS);
    expect(Math.abs(y - 300)).toBeLessThan(NODE_RADIUS);
  });

  test("作業が止まっている間は、途中で止まる", () => {
    const trucks = new Trucks();
    trucks.push(last(0));
    work(trucks, 0, 0.35, 1);
    const { away } = only(trucks);
    expect(away).toBeGreaterThan(0);
    expect(away).toBeLessThan(1);
    trucks.advance(5);
    trucks.push(last(0.35));
    expect(only(trucks).away).toBe(away);
  });

  test("ノードごとに来る", () => {
    const both = (progress: number) =>
      snapshotOf({
        nodes: [
          nodeOf({ id: "t1", lastShipment: progress }),
          nodeOf({ id: "t2", x: 900, lastShipment: progress }),
        ],
      });
    const trucks = new Trucks();
    trucks.push(both(0.5));
    trucks.advance(1);
    expect(trucks.shapes.map(({ node }) => node)).toEqual(["t1", "t2"]);
  });
});

describe("積むところ", () => {
  test("着いてから、作業の終わりに合わせて、最後の箱を荷台へ移す", () => {
    const trucks = docked();
    expect(only(trucks).loading).toBeUndefined();
    work(trucks, 0.65, 0.85, 0.2);
    const half = only(trucks).loading ?? NaN;
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
    work(trucks, 0.85, 0.99, 0.2);
    expect(only(trucks).loading).toBeGreaterThan(0.9);
    expect(only(trucks)).toMatchObject({ away: 0, loaded: false });
  });

  test("着く前には、積まない", () => {
    const trucks = new Trucks();
    trucks.push(last(0.9));
    trucks.advance(0.05);
    expect(only(trucks).away).toBeGreaterThan(0);
    expect(only(trucks).loading).toBeUndefined();
  });

  test("途中で次の箱が届いたら、着いたまま待ち、空になるときに積む", () => {
    const trucks = new Trucks();
    trucks.push(last(0));
    work(trucks, 0, 0.4, 0.4);
    trucks.push(busy());
    trucks.advance(1);
    trucks.push(busy());
    expect(only(trucks)).toMatchObject({ away: 0, loaded: false, loading: undefined });
    trucks.advance(30);
    trucks.push(busy(1));
    expect(only(trucks), "待つ間に出荷した分は、荷台にある").toMatchObject({
      away: 0,
      loaded: true,
    });
    trucks.push(last(0.1, { shipped: 2 }));
    expect(only(trucks), "近づき直さない").toMatchObject({ away: 0, loading: undefined });
    trucks.push(last(0.85, { shipped: 2 }));
    expect(only(trucks).loading).toBeGreaterThan(0);
  });

  test("積む途中で次の箱が届いたら、積むのをやめて待つ", () => {
    const trucks = docked();
    work(trucks, 0.65, 0.9, 0.2);
    trucks.push(busy());
    expect(only(trucks)).toMatchObject({ away: 0, loading: undefined });
  });
});

describe("去るところ", () => {
  test("空になったら、箱を積んで右へ去り、消える", () => {
    const trucks = docked();
    trucks.push(empty(1));
    expect(only(trucks)).toMatchObject({ away: 0, loaded: true, loading: undefined });
    const aways = [0.2, 0.2].map((seconds) => {
      trucks.advance(seconds);
      trucks.push(empty(1));
      expect(only(trucks).loaded).toBe(true);
      return only(trucks).away;
    });
    expect(aways[0]).toBeGreaterThan(0);
    expect(aways[1]).toBeGreaterThan(aways[0] ?? NaN);
    trucks.advance(0.6);
    expect(trucks.shapes).toEqual([]);
  });

  test("再生速度に合わせて速く動き、停止中は1倍と同じ速さで去り終える", () => {
    const away = (speed: Speed) => {
      const trucks = docked();
      trucks.push(empty(1));
      trucks.advance(0.2, speed);
      return only(trucks).away;
    };
    expect(away(2)).toBeGreaterThan(away(1) * 1.5);
    expect(away(0)).toBe(away(1));
  });

  test("続けて届いても、2倍までなら、次のトラックが着いて積むところを見せられる", () => {
    for (const speed of [1, 2] as const) {
      // 前の出荷のすぐあとに届き、休みなく作業が進む
      const trucks = docked();
      trucks.push(empty(1));
      const seconds = balance.shippingInterval / balance.normalSpeed / speed;
      const frames = Math.floor(seconds * 60);
      for (let i = 1; i < frames; i += 1) {
        trucks.advance(1 / 60, speed);
        trucks.push(last(i / frames, { emptied: 1, shipped: 1 }));
      }
      expect(only(trucks), `${speed.toString()}倍`).toMatchObject({ away: 0, loaded: false });
      expect(only(trucks).loading).toBeGreaterThan(0.8);
    }
  });

  test("来るところを見せる前に空になっても、箱を積んで去る", () => {
    const trucks = new Trucks();
    trucks.push(empty(0));
    trucks.push(empty(1));
    expect(only(trucks)).toMatchObject({ away: 0, loaded: true });
  });

  test("次のトラックは、前のトラックが消えてから来る", () => {
    const trucks = docked();
    trucks.push(empty(1));
    trucks.push(last(0.5, { emptied: 1, shipped: 1 }));
    trucks.advance(0.3);
    trucks.push(last(0.6, { emptied: 1, shipped: 1 }));
    expect(only(trucks).loaded).toBe(true);
    trucks.advance(0.5);
    trucks.push(last(0.65, { emptied: 1, shipped: 1 }));
    trucks.advance(0.1);
    expect(only(trucks).loaded).toBe(false);
    expect(only(trucks).away).toBeGreaterThan(0);
  });

  test("前のトラックが消える前にまた空になったら、去るところを見せ直す", () => {
    const trucks = docked();
    trucks.push(empty(1));
    trucks.advance(0.4);
    trucks.push(last(0.9, { emptied: 1, shipped: 1 }));
    expect(only(trucks).away).toBeGreaterThan(0);
    trucks.push(empty(2));
    expect(only(trucks)).toMatchObject({ away: 0, loaded: true });
    trucks.advance(1);
    expect(trucks.shapes).toEqual([]);
  });

  test("最初に届いた状態と、新しく出たノードでは、去るところを見せない", () => {
    const trucks = new Trucks();
    trucks.push(snapshotOf());
    trucks.push(empty(3));
    expect(trucks.shapes).toEqual([]);
  });
});
