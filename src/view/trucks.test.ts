import { describe, expect, test } from "vitest";

import balance from "../../data/balance.json";
import { nodeOf, snapshotOf } from "../../tests/snapshot";
import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import type { TruckView } from "../generated/TruckView";
import { NODE_RADIUS } from "./board";
import { STOCK_OFFSET, type TruckShape } from "./scene";
import { Trucks } from "./trucks";

/** 次のトラックが、まだ来ない時間（秒）。 */
const FAR = 5;

const IDLE: TruckView = { wait: FAR, visits: 0, brought: 0, moved: 0 };

/** 出荷ノード1つの盤面。 */
function station(truck: Partial<TruckView>): Snapshot {
  return snapshotOf({
    nodes: [nodeOf({ id: "t1", kind: "SHIPPING", truck: { ...IDLE, ...truck } })],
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

/** 荷台の荷の数。移している途中のものも含める。 */
function cargoOf({ kept, moving }: TruckShape): number {
  return kept + (moving?.slots.length ?? 0);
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
  trucks.push(station({ visits: 1, moved: count }));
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
      expect(trucks.shapes.some((truck) => cargoOf(truck) > 0)).toBe(false);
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

  test("出荷ごとに来る。加工には来ない", () => {
    const truck = { ...IDLE, wait: 0 };
    const trucks = new Trucks();
    trucks.push(
      snapshotOf({
        nodes: [
          nodeOf({ id: "t1", kind: "SHIPPING", truck }),
          nodeOf({ id: "t2", kind: "SHIPPING", x: 900, truck }),
          nodeOf({ id: "k", kind: "PACKING", x: 600 }),
        ],
      }),
    );
    trucks.advance(1);
    expect(trucks.shapes.map(({ node }) => node)).toEqual(["t1", "t2"]);
  });
});

describe("積んで去るところ", () => {
  test("時刻になったら、積んだ数の箱を荷台へ移す", () => {
    const trucks = picked(4);
    expect(only(trucks)).toMatchObject({ side: "right", cargo: "packed", away: 0, kept: 0 });
    expect(only(trucks).moving?.progress).toBe(0);
    trucks.advance(0.2);
    trucks.push(station({ visits: 1, moved: 4 }));
    const { away, moving } = only(trucks);
    expect(away).toBe(0);
    expect(moving?.progress).toBeGreaterThan(0.2);
    expect(moving?.progress).toBeLessThan(0.8);
    // 箱を保管していた場所
    expect(moving?.slots).toEqual([185, 195, 205, 215].map((x) => ({ x, y: 300 + STOCK_OFFSET })));
  });

  test("積み終えたら右へ去り、消える", () => {
    const trucks = picked(4);
    trucks.advance(0.5);
    const start = only(trucks);
    expect(start).toMatchObject({ kept: 4, moving: undefined });
    trucks.advance(0.2);
    expect(only(trucks).away).toBeGreaterThan(start.away);
    trucks.advance(0.5);
    expect(trucks.shapes).toEqual([]);
  });

  test("箱がなければ、空のまま、すぐに去る", () => {
    const trucks = picked(0);
    trucks.advance(0.2);
    expect(only(trucks)).toMatchObject({ kept: 0, moving: undefined });
    expect(only(trucks).away).toBeGreaterThan(0);
    trucks.advance(0.4);
    expect(trucks.shapes).toEqual([]);
  });

  test("箱が残っていても、届き続けても、待たずに去る", () => {
    const trucks = picked(6);
    const full = nodeOf({
      id: "t1",
      kind: "SHIPPING",
      items: Array.from({ length: 10 }, () => "packed" as const),
      truck: { ...IDLE, visits: 1, moved: 6 },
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
    trucks.push(station({ visits: 1, moved: 2 }));
    expect(only(trucks).away).toBe(0);
    expect(cargoOf(only(trucks))).toBe(2);
  });

  test("次のトラックは、前のトラックが消えてから来る", () => {
    const trucks = picked(2);
    const next = station({ visits: 1, moved: 2, wait: 0.1 });
    trucks.push(next);
    trucks.advance(0.6);
    expect(cargoOf(only(trucks))).toBe(2);
    trucks.advance(0.5);
    trucks.push(next);
    trucks.advance(0.1);
    expect(cargoOf(only(trucks))).toBe(0);
    expect(only(trucks).away).toBeGreaterThan(0);
  });

  test("前のトラックが消える前にまた集荷があったら、積むところから見せ直す", () => {
    const trucks = picked(2);
    trucks.advance(0.7);
    expect(only(trucks).away).toBeGreaterThan(0);
    trucks.push(station({ visits: 2, moved: 3 }));
    expect(only(trucks)).toMatchObject({ away: 0, moving: { progress: 0 } });
    expect(cargoOf(only(trucks))).toBe(3);
  });

  test("最初に届いた状態と、新しく出たノードでは、去るところを見せない", () => {
    const trucks = new Trucks();
    trucks.push(snapshotOf());
    trucks.push(station({ visits: 3, moved: 2 }));
    expect(trucks.shapes).toEqual([]);
  });
});

describe("納品のトラック", () => {
  const LOAD = balance.supplyTruckLoad;

  /** 仕入れノード1つの盤面。`stored` 個を保管している。 */
  const depot = (truck: Partial<TruckView>, stored = 0): Snapshot =>
    snapshotOf({
      nodes: [
        nodeOf({
          id: "s1",
          items: Array.from({ length: stored }, () => "raw" as const),
          truck: { ...IDLE, brought: LOAD, ...truck },
        }),
      ],
    });

  /** `moved` 個を下ろした直後。保管数は `stored` 個になった。 */
  const delivered = (moved: number, stored: number): Trucks => {
    const trucks = new Trucks();
    trucks.push(depot({}, stored - moved));
    trucks.push(depot({ visits: 1, moved }, stored));
    return trucks;
  };

  test("原材料を積んで左から来て、時刻の前にノードの左に着く", () => {
    const trucks = new Trucks();
    trucks.push(depot({ wait: 0.5 }));
    trucks.advance(1);
    const { away, ...coming } = only(trucks);
    expect(away).toBeGreaterThan(0);
    expect(coming).toMatchObject({ node: "s1", side: "left", cargo: "raw", kept: LOAD });
    expect(coming.moving).toBeUndefined();
    trucks.push(depot({ wait: 0.1 }));
    trucks.advance(1);
    const { x, y, away: docked } = only(trucks);
    expect(docked).toBe(0);
    expect(x).toBeLessThan(200 - NODE_RADIUS);
    expect(Math.abs(y - 300)).toBeLessThan(NODE_RADIUS);
  });

  test("時刻になったら、下ろす分を、保管の列の最後へ移す", () => {
    const trucks = delivered(LOAD, 5);
    const { away, kept, moving } = only(trucks);
    expect({ away, kept, progress: moving?.progress }).toEqual({ away: 0, kept: 0, progress: 0 });
    const y = 300 + STOCK_OFFSET;
    expect(moving?.slots).toEqual([200, 210, 220].map((x) => ({ x, y })));
  });

  test("移している間に送り出されたら、ずれた列に合わせる", () => {
    const trucks = delivered(LOAD, 3);
    const slotsAt = (stored: number) => {
      trucks.push(depot({ visits: 1, moved: LOAD }, stored));
      return only(trucks).moving?.slots.map(({ x }) => x);
    };
    expect(slotsAt(3)).toEqual([190, 200, 210]);
    expect(slotsAt(2), "送り出した1個は、列の先頭とみなす").toEqual([195, 195, 205]);
    expect(slotsAt(0)).toEqual([200, 200, 200]);
  });

  test("列に並べきれない分は、列の端へ移す", () => {
    const slots = only(delivered(LOAD, 14)).moving?.slots;
    expect(slots?.map(({ x }) => x)).toEqual([245, 245, 245]);
  });

  test("下ろし終えたら、空のまま左へ去り、消える", () => {
    const trucks = delivered(LOAD, LOAD);
    trucks.advance(0.5);
    expect(only(trucks)).toMatchObject({ side: "left", kept: 0, moving: undefined });
    trucks.advance(0.2);
    expect(only(trucks).away).toBeGreaterThan(0);
    trucks.advance(0.5);
    expect(trucks.shapes).toEqual([]);
  });

  test("下ろせなかった分は、荷台に残して去る", () => {
    const trucks = delivered(1, 6);
    expect(only(trucks).kept).toBe(LOAD - 1);
    expect(only(trucks).moving?.slots).toHaveLength(1);
    trucks.advance(0.5);
    expect(only(trucks)).toMatchObject({ kept: LOAD - 1, moving: undefined });
  });

  test("満杯で1個も下ろせなければ、積んだまま、すぐに去る", () => {
    const trucks = delivered(0, 6);
    trucks.advance(0.2);
    expect(only(trucks)).toMatchObject({ kept: LOAD, moving: undefined });
    expect(only(trucks).away).toBeGreaterThan(0);
  });

  test("仕入れが最も速くなっても、来て、下ろして、去るところをすべて見せられる", () => {
    const interval = balance.supplyIntervalMin * LOAD;
    for (const speed of [1, 2] as const) {
      const trucks = new Trucks();
      const seen = { coming: false, docked: false, unloading: false, leaving: false };
      const step = (balance.normalSpeed * speed) / 60;
      let visits = 0;
      for (let left = interval; visits < 3; left -= step) {
        if (left <= 0) {
          visits += 1;
          left += interval;
          expect(only(trucks), "時刻には着いている").toMatchObject({ away: 0, kept: LOAD });
        }
        const truck = { wait: left, visits, moved: visits > 0 ? LOAD : 0 };
        trucks.push({ ...depot(truck, LOAD), normalSpeed: balance.normalSpeed });
        trucks.advance(1 / 60, speed);
        for (const { away, kept, moving } of trucks.shapes) {
          seen.coming ||= kept === LOAD && away > 0;
          seen.docked ||= kept === LOAD && away === 0;
          seen.unloading ||= moving !== undefined && moving.progress > 0.5;
          seen.leaving ||= kept === 0 && away > 0.5;
        }
      }
      expect(seen).toEqual({ coming: true, docked: true, unloading: true, leaving: true });
    }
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
      let visits = 0;
      for (let left = interval; visits < 3; left -= step) {
        if (left <= 0) {
          visits += 1;
          left += interval;
          expect(only(trucks), "時刻には着いている").toMatchObject({ away: 0, kept: 0 });
        }
        const moved = visits > 0 ? balance.truckCapacity : 0;
        const truck = { wait: left, visits, moved };
        trucks.push({ ...station(truck), normalSpeed: balance.normalSpeed });
        trucks.advance(1 / 60, speed);
        for (const { away, kept, moving } of trucks.shapes) {
          seen.empty ||= kept === 0 && !moving && away > 0;
          seen.docked ||= kept === 0 && !moving && away === 0;
          seen.loading ||= moving !== undefined && moving.progress > 0.5;
          seen.leaving ||= kept > 0 && away > 0.5;
        }
      }
      expect(seen).toEqual({ empty: true, docked: true, loading: true, leaving: true });
    }
  });
});
