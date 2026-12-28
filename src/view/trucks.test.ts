import { describe, expect, test } from "vitest";

import balance from "../../data/balance.json";
import { nodeOf, snapshotOf } from "../../tests/snapshot";
import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import type { TruckView } from "../generated/TruckView";
import { NODE_RADIUS } from "./board";
import type { TruckShape } from "./scene";
import { Trucks } from "./trucks";

/** 次のトラックが、まだ来ない時間（秒）。 */
const FAR = 5;

/** 出荷ノード1つの盤面。 */
function station(truck: Partial<TruckView>): Snapshot {
  return snapshotOf({
    nodes: [
      nodeOf({ id: "t1", kind: "SHIPPING", truck: { wait: FAR, pickups: 0, loaded: 0, ...truck } }),
    ],
  });
}

/** 今見せているトラック。1台だけのはず。 */
function only(trucks: Trucks): TruckShape {
  const [truck, ...others] = trucks.shapes;
  expect(others).toEqual([]);
  if (!truck) throw new Error("トラックがいません");
  return truck;
}

/** 集荷の時刻まで `from` 秒から `to` 秒のところまで、実時間どおりに少しずつ進める。 */
function wait(trucks: Trucks, from: number, to: number, truck: Partial<TruckView> = {}): void {
  const steps = Math.round((from - to) * 60);
  for (let i = 1; i <= steps; i += 1) {
    trucks.push(station({ ...truck, wait: from + ((to - from) * i) / steps }));
    trucks.advance((from - to) / steps);
  }
}

/** 着いて、集荷の時刻を待っているところ。 */
function docked(): Trucks {
  const trucks = new Trucks();
  wait(trucks, 1, 0.05);
  return trucks;
}

/** `count` 個を積んだ直後。 */
function picked(count: number): Trucks {
  const trucks = docked();
  trucks.push(station({ pickups: 1, loaded: count }));
  return trucks;
}

describe("来るところ", () => {
  test("集荷の時刻が遠ければ、いない", () => {
    const trucks = new Trucks();
    wait(trucks, FAR, FAR - 1);
    expect(trucks.shapes).toEqual([]);
  });

  test("時刻が近づくと、空のまま右から来て、時刻の前にノードの右に着く", () => {
    const trucks = new Trucks();
    const aways: number[] = [];
    for (let left = 1; left > 0.1; left -= 0.1) {
      wait(trucks, left, left - 0.1);
      aways.push(...trucks.shapes.map(({ away }) => away));
      expect(trucks.shapes.some(({ loaded }) => loaded > 0)).toBe(false);
    }
    expect(aways.length).toBeGreaterThanOrEqual(5);
    expect(aways).toEqual([...aways].sort((a, b) => b - a));
    expect(aways.at(-1)).toBe(0);
    const { x, y } = only(trucks);
    expect(x).toBeGreaterThan(200 + NODE_RADIUS);
    expect(Math.abs(y - 300)).toBeLessThan(NODE_RADIUS);
  });

  test("ゲームが止まっている間は、途中で止まる", () => {
    const trucks = new Trucks();
    wait(trucks, 1, 0.5);
    const { away } = only(trucks);
    expect(away).toBeGreaterThan(0);
    expect(away).toBeLessThan(1);
    trucks.push(station({ wait: 0.5 }));
    trucks.advance(5);
    expect(only(trucks).away).toBeCloseTo(away);
  });

  test("ゲームの進む速さに合わせて、同じ実時間をかけて近づく", () => {
    const at = (normalSpeed: number, wait: number) => {
      const trucks = new Trucks();
      trucks.push({ ...station({ wait }), normalSpeed });
      trucks.advance(1);
      return only(trucks).away;
    };
    expect(at(2, 1)).toBe(at(1, 0.5));
  });

  test("出荷ごとに来る。ほかの工程には来ない", () => {
    const truck = { wait: 0, pickups: 0, loaded: 0 };
    const trucks = new Trucks();
    trucks.push(
      snapshotOf({
        nodes: [
          nodeOf({ id: "t1", truck }),
          nodeOf({ id: "t2", x: 900, truck }),
          nodeOf({ id: "k", x: 600 }),
        ],
      }),
    );
    trucks.advance(1);
    expect(trucks.shapes.map(({ from }) => from.x)).toEqual([200, 900]);
  });
});

describe("積んで去るところ", () => {
  test("時刻になったら、積んだ数の箱を荷台へ移す", () => {
    const trucks = picked(4);
    expect(only(trucks)).toMatchObject({ away: 0, loaded: 4, loading: 0 });
    trucks.advance(0.2);
    trucks.push(station({ pickups: 1, loaded: 4 }));
    const { away, loading } = only(trucks);
    expect(away).toBe(0);
    expect(loading).toBeGreaterThan(0.2);
    expect(loading).toBeLessThan(0.8);
  });

  test("積み終えたら右へ去り、消える", () => {
    const trucks = picked(4);
    trucks.advance(0.5);
    const start = only(trucks);
    expect(start).toMatchObject({ loaded: 4, loading: undefined });
    trucks.advance(0.2);
    expect(only(trucks).away).toBeGreaterThan(start.away);
    trucks.advance(0.5);
    expect(trucks.shapes).toEqual([]);
  });

  test("箱がなければ、空のまま、すぐに去る", () => {
    const trucks = picked(0);
    trucks.advance(0.2);
    expect(only(trucks)).toMatchObject({ loaded: 0, loading: undefined });
    expect(only(trucks).away).toBeGreaterThan(0);
    trucks.advance(0.4);
    expect(trucks.shapes).toEqual([]);
  });

  test("箱が残っていても、届き続けても、待たずに去る", () => {
    const trucks = picked(6);
    const full = nodeOf({
      id: "t1",
      items: Array.from({ length: 10 }, () => "packed" as const),
      truck: { wait: FAR, pickups: 1, loaded: 6 },
    });
    for (let i = 0; i < 70; i += 1) {
      trucks.push(snapshotOf({ nodes: [full] }));
      trucks.advance(1 / 60);
    }
    expect(trucks.shapes).toEqual([]);
  });

  test("来るところを見せる前に集荷があっても、積んで去る", () => {
    const trucks = new Trucks();
    trucks.push(station({}));
    trucks.push(station({ pickups: 1, loaded: 2 }));
    expect(only(trucks)).toMatchObject({ away: 0, loaded: 2 });
  });

  test("次のトラックは、前のトラックが消えてから来る", () => {
    const trucks = picked(2);
    const next = station({ pickups: 1, loaded: 2, wait: 0.1 });
    trucks.push(next);
    trucks.advance(0.6);
    expect(only(trucks).loaded).toBe(2);
    trucks.advance(0.5);
    trucks.push(next);
    trucks.advance(0.1);
    expect(only(trucks)).toMatchObject({ loaded: 0 });
    expect(only(trucks).away).toBeGreaterThan(0);
  });

  test("前のトラックが消える前にまた集荷があったら、積むところから見せ直す", () => {
    const trucks = picked(2);
    trucks.advance(0.7);
    expect(only(trucks).away).toBeGreaterThan(0);
    trucks.push(station({ pickups: 2, loaded: 3 }));
    expect(only(trucks)).toMatchObject({ away: 0, loaded: 3, loading: 0 });
  });

  test("最初に届いた状態と、新しく出たノードでは、去るところを見せない", () => {
    const trucks = new Trucks();
    trucks.push(snapshotOf());
    trucks.push(station({ pickups: 3, loaded: 2 }));
    expect(trucks.shapes).toEqual([]);
  });
});

describe("速さ", () => {
  test("再生速度に合わせて速く動き、停止中は1倍と同じ速さで去り終える", () => {
    const away = (speed: Speed) => {
      const trucks = picked(0);
      trucks.advance(0.2, speed);
      return only(trucks).away;
    };
    expect(away(2)).toBeGreaterThan(away(1) * 1.5);
    expect(away(0)).toBe(away(1));
  });

  test("カイゼンで3台になっても、来て、積んで、去るところをすべて見せられる", () => {
    const interval = balance.truckInterval / 3;
    for (const speed of [1, 2] as const) {
      const trucks = new Trucks();
      const seen = { empty: false, docked: false, loading: false, leaving: false };
      const step = (balance.normalSpeed * speed) / 60;
      let pickups = 0;
      for (let left = interval; pickups < 3; left -= step) {
        if (left <= 0) {
          pickups += 1;
          left += interval;
          expect(only(trucks), "時刻には着いている").toMatchObject({ away: 0, loaded: 0 });
        }
        const loaded = pickups > 0 ? balance.truckCapacity : 0;
        const truck = { wait: left, pickups, loaded };
        trucks.push({ ...station(truck), normalSpeed: balance.normalSpeed });
        trucks.advance(1 / 60, speed);
        for (const { away, loaded: boxes, loading } of trucks.shapes) {
          seen.empty ||= boxes === 0 && away > 0;
          seen.docked ||= boxes === 0 && away === 0;
          seen.loading ||= loading !== undefined && loading > 0.5;
          seen.leaving ||= boxes > 0 && away > 0.5;
        }
      }
      expect(seen).toEqual({ empty: true, docked: true, loading: true, leaving: true });
    }
  });
});
