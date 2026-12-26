import { describe, expect, it } from "vitest";
import { fitBoard } from "./board";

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
