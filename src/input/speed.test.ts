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

test("止めるだけの操作は、直前の速度を覚え、停止中なら何も伝えない", () => {
  const { control, applied } = recorded();
  control.set(2);
  control.pause();
  control.pause();
  expect(applied).toEqual([2, 0]);
  control.toggle();
  expect(applied).toEqual([2, 0, 2]);
});

describe("画面を開いている間の停止", () => {
  test("止めてから戻すと、元の速度に戻る", () => {
    const { control, applied } = recorded();
    control.set(2);
    control.suspend();
    control.restore();
    expect(applied).toEqual([2, 0, 2]);
  });

  test("一時停止中に開いたら、戻しても止まったまま", () => {
    const { control, applied } = recorded();
    control.set(2);
    control.toggle();
    control.suspend();
    control.restore();
    expect(applied).toEqual([2, 0]);
    control.toggle();
    expect(applied).toEqual([2, 0, 2]);
  });

  test("止めていなければ、戻しても何も伝えない", () => {
    const { control, applied } = recorded();
    control.suspend();
    control.restore();
    control.restore();
    expect(applied).toEqual([0, 1]);
  });

  test("続けて止めても、最初の速度を覚えている", () => {
    const { control, applied } = recorded();
    control.set(2);
    control.suspend();
    control.suspend();
    control.restore();
    expect(applied).toEqual([2, 0, 2]);
  });

  test("やり直しを取り消したら、止める前の速度に戻せる", () => {
    const { control, applied } = recorded();
    control.set(2);
    control.suspend();
    const undo = control.reset();
    expect(control.current).toBe(1);
    undo();
    expect(control.current).toBe(0);
    control.restore();
    expect(applied).toEqual([2, 0, 2]);
  });

  test("止めたままやり直したら、前の速度には戻さない", () => {
    const { control, applied } = recorded();
    control.set(2);
    control.suspend();
    control.reset();
    control.restore();
    expect(applied).toEqual([2, 0]);
  });
});
