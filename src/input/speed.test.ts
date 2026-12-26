import { describe, expect, test } from "vitest";

import type { Speed } from "../generated/Speed";
import { SpeedControl } from "./speed";

/** 伝えた速度を順に記録する。 */
function recorded(): { control: SpeedControl; applied: Speed[] } {
  const applied: Speed[] = [];
  return { control: new SpeedControl((speed) => applied.push(speed)), applied };
}

describe("再生速度", () => {
  test("一時停止し、もう一度で1倍速に戻す", () => {
    const { control, applied } = recorded();
    control.toggle();
    control.toggle();
    expect(applied).toEqual([0, 1]);
  });

  test("2倍速から一時停止したら、2倍速で再開する", () => {
    const { control, applied } = recorded();
    control.set(2);
    control.toggle();
    control.toggle();
    expect(applied).toEqual([2, 0, 2]);
  });

  test("停止中に速度を選ぶと、その速度で再開する", () => {
    const { control, applied } = recorded();
    control.toggle();
    control.set(2);
    control.toggle();
    expect(applied).toEqual([0, 2, 0]);
  });

  test("0 を選ぶのは、一時停止と同じにする", () => {
    const { control, applied } = recorded();
    control.set(2);
    control.set(0);
    control.toggle();
    expect(applied).toEqual([2, 0, 2]);
  });

  test("やり直したら、伝えずに1倍速へ戻す", () => {
    const { control, applied } = recorded();
    control.set(2);
    control.toggle();
    control.reset();
    // 始めた直後の速度は、Rust 側が1倍速にしている
    expect(applied).toEqual([2, 0]);
    control.toggle();
    control.toggle();
    expect(applied).toEqual([2, 0, 0, 1]);
  });
});
