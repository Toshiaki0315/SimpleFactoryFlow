import { beforeEach, describe, expect, test } from "vitest";

import { fitBoard, type Point, toBoard } from "./board";
import { Camera, MAX_ZOOM, MIN_ZOOM } from "./camera";

const view = { width: 1200, height: 700 };
const board = { width: 1200, height: 680 };
const corner = { x: 0, y: 0 };
const middle = { x: 600, y: 350 };

let camera = new Camera();

/** 画面のその位置に写っている、盤面の位置。 */
const seen = (at: Point) => toBoard(camera.fit(view, board), at);

function expectNear(actual: Point, expected: Point): void {
  expect(actual.x).toBeCloseTo(expected.x);
  expect(actual.y).toBeCloseTo(expected.y);
}

beforeEach(() => {
  camera = new Camera();
});

describe("拡大と縮小", () => {
  test("はじめは、盤面の全体を収める", () => {
    expect(camera.zoom).toBe(1);
    expect(camera.fit(view, board)).toEqual(fitBoard(view, board));
  });

  test("指した位置を動かさずに、拡大し、縮小する", () => {
    const at = { x: 500, y: 300 };
    const point = seen(at);
    for (const zoom of [1.5, 2, 1.8]) {
      camera.zoomTo(zoom, at, view, board);
      expect(camera.zoom).toBe(zoom);
      expect(camera.fit(view, board).scale).toBeCloseTo(zoom);
      expectNear(seen(at), point);
    }
  });

  test("50% より小さく、200% より大きくはしない", () => {
    camera.zoomTo(99, middle, view, board);
    expect(camera.zoom).toBe(MAX_ZOOM);
    camera.zoomTo(0.1, middle, view, board);
    expect(camera.zoom).toBe(MIN_ZOOM);
    expect([MIN_ZOOM, MAX_ZOOM]).toEqual([0.5, 2]);
  });

  test("全体が収まる大きさより縮めたら、どこを指していても、中央に置く", () => {
    camera.zoomTo(2, corner, view, board);
    camera.zoomTo(0.5, corner, view, board);
    expect(camera.fit(view, board)).toEqual({ scale: 0.5, offsetX: 300, offsetY: 180 });
    camera.pan({ x: 80, y: -40 }, view, board);
    expect(camera.fit(view, board)).toEqual({ scale: 0.5, offsetX: 300, offsetY: 180 });
  });

  test("端を拡大してから縮めても、盤面の外を写さない", () => {
    camera.zoomTo(2, corner, view, board);
    camera.zoomTo(1.5, { x: 1200, y: 700 }, view, board);
    const { scale, offsetX, offsetY } = camera.fit(view, board);
    expect(offsetX).toBeLessThanOrEqual(0);
    expect(offsetY).toBeLessThanOrEqual(0);
    expect(offsetX + board.width * scale).toBeGreaterThanOrEqual(view.width);
    expect(offsetY + board.height * scale).toBeGreaterThanOrEqual(view.height);
  });

  test("画面より小さい向きは、中央に置く", () => {
    const wide = { width: 2400, height: 680 };
    camera.zoomTo(1.5, corner, wide, board);
    expect(camera.fit(wide, board)).toMatchObject({ scale: 1.5, offsetX: 300 });
  });
});

describe("移動", () => {
  test("拡大していれば、動かした分だけ盤面がついてくる", () => {
    camera.zoomTo(2, middle, view, board);
    const point = seen(middle);
    camera.pan({ x: 80, y: -40 }, view, board);
    expectNear(seen({ x: middle.x + 80, y: middle.y - 40 }), point);
  });

  test("全体を写しているときは、動かない", () => {
    camera.pan({ x: 80, y: -40 }, view, board);
    expect(camera.fit(view, board)).toEqual(fitBoard(view, board));
  });

  test("端で止まり、行き過ぎた分をためずに、すぐ戻れる", () => {
    camera.zoomTo(2, middle, view, board);
    camera.pan({ x: 5000, y: 5000 }, view, board);
    expectNear(seen(corner), corner);
    camera.pan({ x: -10, y: -10 }, view, board);
    expectNear(seen(corner), { x: 5, y: 5 });
  });
});

test("画面の大きさが変わっても、中央に写している位置を保つ", () => {
  camera.zoomTo(2, { x: 300, y: 200 }, view, board);
  const point = seen(middle);
  const small = { width: 960, height: 560 };
  expectNear(toBoard(camera.fit(small, board), { x: 480, y: 280 }), point);
});

test("画素の密度が違っても、同じ範囲を写す", () => {
  camera.zoomTo(2, { x: 300, y: 200 }, view, board);
  const { scale, offsetX, offsetY } = camera.fit(view, board);
  const dense = camera.fit({ width: 2400, height: 1400 }, board);
  expect(dense.scale).toBeCloseTo(2 * scale);
  expect(dense.offsetX).toBeCloseTo(2 * offsetX);
  expect(dense.offsetY).toBeCloseTo(2 * offsetY);
});

test("50%、75%、100%、150%、200% の段で変える", () => {
  const steps = (direction: 1 | -1) => {
    const zooms = [];
    for (let i = 0; i < 5; i += 1) {
      camera.step(direction, middle, view, board);
      zooms.push(camera.zoom);
    }
    return zooms;
  };
  expect(steps(-1)).toEqual([0.75, 0.5, 0.5, 0.5, 0.5]);
  expect(steps(1)).toEqual([0.75, 1, 1.5, 2, 2]);
  expect(steps(-1)).toEqual([1.5, 1, 0.75, 0.5, 0.5]);
  // ピンチで半端な倍率にしたあとは、近い段へ移る
  camera.zoomTo(1.7, middle, view, board);
  camera.step(1, middle, view, board);
  expect(camera.zoom).toBe(2);
  camera.zoomTo(1.7, middle, view, board);
  camera.step(-1, middle, view, board);
  expect(camera.zoom).toBe(1.5);
});

test("全体の表示に戻す", () => {
  camera.zoomTo(2, corner, view, board);
  camera.reset();
  expect(camera.zoom).toBe(1);
  expect(camera.fit(view, board)).toEqual(fitBoard(view, board));
});
