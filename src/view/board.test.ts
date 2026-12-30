import { describe, expect, it } from "vitest";
import { fitBoard, pixelSize, toBoard, toScreen } from "./board";

describe("盤面の拡大縮小", () => {
  const board = { width: 1200, height: 600 };

  it("横に余る画面では高さに合わせ、左右の中央に置く", () => {
    expect(fitBoard({ width: 1000, height: 300 }, board)).toEqual({
      scale: 0.5,
      offsetX: 200,
      offsetY: 0,
    });
  });

  it("縦に余る画面では幅に合わせ、上下の中央に置く", () => {
    expect(fitBoard({ width: 2400, height: 1600 }, board)).toEqual({
      scale: 2,
      offsetX: 0,
      offsetY: 200,
    });
  });
});

describe("画面と盤面の座標", () => {
  it("画面の位置を、余白と倍率を除いて盤面の座標に直す", () => {
    const fit = { scale: 0.5, offsetX: 200, offsetY: 30 };
    expect(toBoard(fit, { x: 200, y: 30 })).toEqual({ x: 0, y: 0 });
    expect(toBoard(fit, { x: 700, y: 180 })).toEqual({ x: 1000, y: 300 });
  });

  it("Canvas の画素数は、表示の大きさに画素の密度を掛けた値にする", () => {
    expect(pixelSize({ width: 1200, height: 772 }, 2)).toEqual({ width: 2400, height: 1544 });
    // Canvas の画素数は整数しか持てない
    expect(pixelSize({ width: 101, height: 33 }, 1.5)).toEqual({ width: 152, height: 50 });
  });
});

it("盤面の座標を画面の位置に直し、逆に直すと元に戻る", () => {
  const fit = { scale: 0.5, offsetX: 10, offsetY: 20 };
  expect(toScreen(fit, { x: 100, y: 200 })).toEqual({ x: 60, y: 120 });
  expect(toBoard(fit, toScreen(fit, { x: 7, y: 9 }))).toEqual({ x: 7, y: 9 });
});
