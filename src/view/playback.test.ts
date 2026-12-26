import { describe, expect, test } from "vitest";

import { itemOf, lineOf, nodeOf, snapshotOf } from "../../tests/snapshot";
import type { ItemView } from "../generated/ItemView";
import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { Playback } from "./playback";

/** ライン1本だけの盤面の、ある時点の状態。 */
function at(elapsedSeconds: number, ...items: ItemView[]): Snapshot {
  return snapshotOf({ elapsedSeconds, lines: [lineOf({ items })] });
}

/** 今の表示で、最初のラインに載っている物資。 */
function shownItems(playback: Playback): ItemView[] | undefined {
  return playback.frame()?.lines[0]?.items;
}

describe("スナップショットの表示", () => {
  test("届くまでは、何も返さない", () => {
    const playback = new Playback();
    playback.advance(1, 1);
    expect(playback.frame()).toBeUndefined();
  });

  test("最初の1件は、そのまま返す", () => {
    const playback = new Playback();
    const first = at(5, itemOf({ progress: 0.3 }));
    playback.push(first);
    playback.advance(1, 1);
    expect(playback.frame()).toEqual(first);
  });
});

describe("物資の位置の補間", () => {
  test("2件の間では、経過した時間の割合で補う", () => {
    const playback = new Playback();
    playback.push(at(1, itemOf({ progress: 0.2 })));
    playback.push(at(1.1, itemOf({ progress: 0.6 })));
    playback.advance(0.025, 1);
    expect(shownItems(playback)?.[0]?.progress).toBeCloseTo(0.3);
    playback.advance(0.05, 1);
    expect(shownItems(playback)?.[0]?.progress).toBeCloseTo(0.5);
  });

  test("間に送り出された物資は送り元から、着いた物資は送り先まで動かす", () => {
    const playback = new Playback();
    playback.push(at(1, itemOf({ id: 1, progress: 0.8 }), itemOf({ id: 2, progress: 0.4 })));
    playback.push(
      at(1.1, itemOf({ id: 2, progress: 0.6 }), itemOf({ id: 3, kind: "packed", progress: 0.1 })),
    );
    playback.advance(0.05, 1);
    expect(shownItems(playback)).toEqual([
      { id: 1, kind: "raw", progress: expect.closeTo(0.9) as number },
      { id: 2, kind: "raw", progress: expect.closeTo(0.5) as number },
      { id: 3, kind: "packed", progress: expect.closeTo(0.05) as number },
    ]);
  });

  // 最後の数は、届き方のばらつきに慣れるまで待つ秒数。間隔と刻みの組み合わせが、ひと回りする長さで変わる
  test.each<[Speed, number, number]>([
    [1, 1, 2],
    [2, 1, 2],
    [1, 1.5, 6],
    [2, 1.5, 2],
  ])(
    "届く間隔がばらついても、%s倍速（1倍は実時間の%s倍）で一定の速さで動く",
    (speed, normal, settled) => {
      const playback = new Playback();
      const [tick, frame, perSecond] = [1 / 30, 1 / 60, 0.05];
      const gaps = [0.034, 0.048, 0.037, 0.045, 0.041];
      const moved: number[] = [];
      let [arrival, count, last] = [0, 0, 0];
      for (let now = 0; now < 8; now += frame) {
        while (arrival <= now) {
          // Rust 側は、過ぎた時間を 1/30 秒の刻みに切り捨てて進める
          const elapsed = Math.floor((arrival * speed * normal) / tick) * tick;
          playback.push({
            ...at(elapsed, itemOf({ progress: elapsed * perSecond })),
            normalSpeed: normal,
          });
          arrival += gaps[count++ % gaps.length] ?? tick;
        }
        playback.advance(frame, speed);
        const progress = shownItems(playback)?.[0]?.progress ?? Number.NaN;
        if (now > settled) moved.push(progress - last);
        last = progress;
      }
      const expected = frame * speed * normal * perSecond;
      expect(Math.min(...moved)).toBeCloseTo(expected, 8);
      expect(Math.max(...moved)).toBeCloseTo(expected, 8);
      // 滑らかさのために遅れて見せるのは、実時間で 0.15 秒まで
      expect(8 * speed * normal * perSecond - last).toBeLessThan(
        0.15 * speed * normal * perSecond + expected * 2,
      );
    },
  );
});

describe("ベルトの動き", () => {
  test.each<[Speed]>([[1], [2]])("%d倍速で、物資と同じ距離だけ進む", (speed) => {
    const playback = new Playback();
    // 長さ 400px のラインを、毎秒 100px で進む
    const moving = (seconds: number) => at(seconds, itemOf({ progress: seconds / 4 }));
    for (const seconds of [0, 0.1, 0.2]) playback.push(moving(seconds));
    expect(playback.travel).toBe(0);
    for (let i = 0; i < 3; i += 1) {
      playback.advance(0.01, speed);
      const progress = shownItems(playback)?.[0]?.progress ?? NaN;
      expect(playback.travel).toBeGreaterThan(0);
      expect(playback.travel).toBeCloseTo(progress * 400);
    }
  });

  test("ゲームが止まっている間は、進まない", () => {
    const playback = new Playback();
    playback.push(at(1));
    playback.push(at(1.1));
    for (let i = 0; i < 12; i += 1) playback.advance(1 / 60, 0);
    const stopped = playback.travel;
    expect(stopped).toBeCloseTo(10);
    playback.advance(1, 0);
    expect(playback.travel).toBe(stopped);
  });

  test("速さが変わっても、進んだ距離は飛ばない", () => {
    const playback = new Playback();
    playback.push(at(100));
    playback.push(at(100.1));
    playback.advance(0.05, 1);
    const before = playback.travel;
    playback.push({ ...at(100.2), beltSpeed: 200 });
    expect(playback.travel).toBe(before);
    playback.advance(0.05, 1);
    expect(playback.travel).toBeCloseTo(before + 10);
  });
});

describe("最新の状態への追従", () => {
  test("止めたら、最新の位置まで動いて止まる", () => {
    const playback = new Playback();
    playback.push(at(1, itemOf({ progress: 0.2 })));
    const latest = at(1.1, itemOf({ progress: 0.6 }));
    playback.push(latest);
    for (let i = 0; i < 12; i += 1) playback.advance(1 / 60, 0);
    expect(playback.frame()).toEqual(latest);
  });

  test("停止中に引いたラインは、時間が進まなくても現れる", () => {
    const playback = new Playback();
    playback.push(snapshotOf({ elapsedSeconds: 1 }));
    playback.push(snapshotOf({ elapsedSeconds: 1, lines: [lineOf()] }));
    expect(playback.frame()?.lines).toEqual([lineOf()]);
  });

  test("ラインとノードは、物資の位置を補っている間も最新の状態にする", () => {
    const playback = new Playback();
    playback.push(snapshotOf({ elapsedSeconds: 1, nodes: [nodeOf()], lines: [lineOf({ id: 1 })] }));
    const nodes = [nodeOf({ items: ["raw"], overflow: 0.4 }), nodeOf({ id: "n2" })];
    const lines = [lineOf({ id: 2, next: true, draining: true })];
    playback.push(snapshotOf({ elapsedSeconds: 1.1, phase: "UPGRADE", nodes, lines }));
    playback.advance(0.02, 1);
    expect(playback.frame()).toMatchObject({ phase: "UPGRADE", nodes, lines });
  });

  test("一度大きく遅れても、少し速く進めて遅れを取り戻す", () => {
    const playback = new Playback();
    const lags: number[] = [];
    playback.push(at(0, itemOf()));
    for (let i = 9; i < 60; i += 1) {
      const elapsed = i / 30;
      playback.push(at(elapsed, itemOf({ progress: elapsed / 10 })));
      playback.advance(1 / 30, 1);
      lags.push(elapsed - (shownItems(playback)?.[0]?.progress ?? 0) * 10);
    }
    expect(lags[0]).toBeGreaterThan(0.2);
    expect(lags.at(-1)).toBeLessThan(0.16);
    // 飛ばさずに、少しずつ取り戻す
    expect(lags).toEqual([...lags].sort((a, b) => b - a));
  });

  test("描画が止まっている間に届いた分は、直近だけを残して追いつく", () => {
    const playback = new Playback();
    for (let i = 0; i <= 3000; i += 1) {
      playback.push(at(i / 30, itemOf({ progress: i / 3000 })));
    }
    playback.advance(1 / 60, 1);
    expect(shownItems(playback)?.[0]?.progress).toBeGreaterThan(0.99);
  });
});
