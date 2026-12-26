import { describe, expect, test } from "vitest";

import type { Speed } from "../generated/Speed";
import { SpeedControl } from "./speed";

/** 伝えた速度を順に記録する。`refuse` に入れた速度は、断られたことにする。 */
function recorded() {
  const [applied, shown, refused, refuse]: [Speed[], Speed[], unknown[], Set<Speed>] = [
    [],
    [],
    [],
    new Set(),
  ];
  const control = new SpeedControl({
    send: (speed) => {
      applied.push(speed);
      return refuse.has(speed) ? Promise.reject(new Error(speed.toString())) : Promise.resolve();
    },
    show: (speed) => shown.push(speed),
    refused: (error) => refused.push(error),
  });
  return { control, applied, shown, refused, refuse };
}

/** 伝えた結果が届くまで待つ。 */
async function settled(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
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

describe("速度の変更を断られたとき", () => {
  test("実際の速度の表示に戻し、理由を伝える", async () => {
    const { control, shown, refused, refuse } = recorded();
    control.set(2);
    await settled();
    refuse.add(0);
    control.toggle();
    expect(shown).toEqual([2, 0]);
    await settled();
    expect(shown).toEqual([2, 0, 2]);
    expect(control.current).toBe(2);
    expect(refused).toEqual([new Error("0")]);
    // 表示と同じく、動いているものとして次の操作を受ける
    refuse.clear();
    control.toggle();
    expect(control.current).toBe(0);
  });

  test("速くできなければ、一時停止から戻すときも前の速度にする", async () => {
    const { control, applied, refuse } = recorded();
    refuse.add(2);
    control.set(2);
    await settled();
    control.toggle();
    control.toggle();
    expect(applied).toEqual([2, 0, 1]);
  });

  test("再開できなければ、止まったままと示し、選んだ速度でやり直せる", async () => {
    const { control, applied, shown, refuse } = recorded();
    control.set(2);
    control.suspend();
    await settled();
    refuse.add(2);
    control.restore();
    await settled();
    expect(shown.at(-1)).toBe(0);
    refuse.clear();
    control.toggle();
    expect(applied).toEqual([2, 0, 2, 2]);
  });

  test("画面を開くために止められなければ、止めていない扱いにする", async () => {
    const { control, applied, refuse } = recorded();
    refuse.add(0);
    control.suspend();
    await settled();
    expect(control.current).toBe(1);
    control.restore();
    expect(applied).toEqual([0]);
  });

  test("あとから別の速度を伝えていれば、その結果に任せる", async () => {
    const { control, shown, refused, refuse } = recorded();
    refuse.add(2);
    control.set(2);
    control.set(0);
    await settled();
    expect(shown).toEqual([2, 0]);
    expect(control.current).toBe(0);
    expect(refused).toEqual([]);
  });

  test("やり直したあとに届いた、前のゲームの結果では変えない", async () => {
    const { control, shown, refused, refuse } = recorded();
    refuse.add(0);
    control.toggle();
    const undo = control.reset();
    await settled();
    expect(control.current).toBe(1);
    expect(shown).toEqual([0]);
    expect(refused).toEqual([]);
    // 前のゲームに戻れば、その結果を反映している
    undo();
    expect(control.current).toBe(1);
  });
});
