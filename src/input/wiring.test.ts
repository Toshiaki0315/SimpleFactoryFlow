import { beforeEach, describe, expect, test, vi } from "vitest";

import { itemOf, lineOf, nodeOf, snapshotOf } from "../../tests/snapshot";
import type { Candidate } from "../generated/Candidate";
import type { Phase } from "../generated/Phase";
import type { Snapshot } from "../generated/Snapshot";
import { Wiring, type WiringCommands } from "./wiring";

const supply = nodeOf({ id: "s1", kind: "SUPPLY", x: 100, y: 100 });
const process = nodeOf({ id: "p1", kind: "PROCESS", x: 500, y: 100 });
const nodes = [supply, process];
const empty = { x: 300, y: 400 };
const onLine = { x: 300, y: 104 };

const commands = {
  connectionCandidates: vi.fn<WiringCommands["connectionCandidates"]>(),
  connectNodes: vi.fn<WiringCommands["connectNodes"]>(),
  removeLine: vi.fn<WiringCommands["removeLine"]>(),
};
const notify = vi.fn<(message: string) => void>();

/** 盤面を受け取った状態で始める。 */
function wiringOn(changes: Partial<Snapshot> = {}): Wiring {
  const wiring = new Wiring(commands, notify);
  wiring.update(snapshotOf({ nodes, ...changes }));
  return wiring;
}

/** 答えを好きな時に返せる問い合わせ。 */
function deferred(): { answer: (candidates: Candidate[]) => Promise<void> } {
  let resolve: (candidates: Candidate[]) => void = () => undefined;
  commands.connectionCandidates.mockReturnValueOnce(
    new Promise((done) => {
      resolve = done;
    }),
  );
  return {
    answer: async (candidates) => {
      resolve(candidates);
      await settled();
    },
  };
}

/** 届いた答えが行き渡るのを待つ。 */
async function settled(): Promise<void> {
  for (let i = 0; i < 5; i += 1) await Promise.resolve();
}

beforeEach(() => {
  vi.resetAllMocks();
  commands.connectionCandidates.mockResolvedValue([{ to: "p1", cost: 12 }]);
  commands.connectNodes.mockResolvedValue(1);
  commands.removeLine.mockResolvedValue("completed");
});

describe("ドラッグの開始", () => {
  test("ノードを押すと始まり、つなげる相手を Rust に問い合わせる", async () => {
    const wiring = wiringOn();
    expect(wiring.press(supply)).toBe(true);
    expect(commands.connectionCandidates.mock.calls).toEqual([["s1"]]);
    expect(wiring.overlay.drag).toEqual({ from: "s1", candidates: undefined });
    await settled();
    expect(wiring.overlay.drag).toEqual({ from: "s1", candidates: [{ to: "p1", cost: 12 }] });
  });

  test("何もない所を押しても始まらない", () => {
    const wiring = wiringOn();
    expect(wiring.press(empty)).toBe(false);
    expect(wiring.overlay.drag).toBeUndefined();
    expect(commands.connectionCandidates).not.toHaveBeenCalled();
  });

  test.each<[Phase]>([["UPGRADE"], ["CLEAR"], ["GAMEOVER"]])("%s では始まらない", (phase) => {
    const wiring = wiringOn({ phase });
    expect(wiring.press(supply)).toBe(false);
    expect(wiring.overlay.drag).toBeUndefined();
  });

  test("盤面が届く前は始まらない", () => {
    expect(new Wiring(commands, notify).press(supply)).toBe(false);
  });

  test("ドラッグ中かどうかを伝える", () => {
    const wiring = wiringOn();
    expect(wiring.dragging).toBe(false);
    wiring.press(supply);
    expect(wiring.dragging).toBe(true);
    wiring.cancel();
    expect(wiring.dragging).toBe(false);
  });

  test("ポインタの位置を伝える", () => {
    const wiring = wiringOn();
    wiring.press(supply);
    expect(wiring.overlay.pointer).toMatchObject({ x: 100, y: 100 });
    wiring.move(empty);
    expect(wiring.overlay.pointer).toEqual(empty);
    wiring.leave();
    expect(wiring.overlay.pointer).toBeUndefined();
  });
});

describe("接続", () => {
  test("別のノードで離すと、接続を指示してドラッグを終える", () => {
    const wiring = wiringOn();
    wiring.press(supply);
    wiring.release(process);
    expect(commands.connectNodes.mock.calls).toEqual([["s1", "p1"]]);
    expect(wiring.overlay.drag).toBeUndefined();
  });

  test("何もない所や、押したノードの上で離したら、接続しない", () => {
    const wiring = wiringOn();
    for (const point of [empty, supply]) {
      wiring.press(supply);
      wiring.release(point);
      expect(wiring.overlay.drag).toBeUndefined();
    }
    expect(commands.connectNodes).not.toHaveBeenCalled();
  });

  test("押さずに離しても、接続しない", () => {
    wiringOn().release(process);
    expect(commands.connectNodes).not.toHaveBeenCalled();
  });

  test("断られたら、理由を日本語で知らせる", async () => {
    commands.connectNodes.mockRejectedValue({ kind: "not_enough_stock", required: 12 });
    const wiring = wiringOn();
    wiring.press(supply);
    wiring.release(process);
    await settled();
    expect(notify.mock.calls).toEqual([["コンベアの残量が足りません（必要 12）"]]);
  });
});

describe("ドラッグの取り消し", () => {
  test("取り消したあとに離しても、接続しない", () => {
    const wiring = wiringOn();
    wiring.press(supply);
    wiring.cancel();
    expect(wiring.overlay.drag).toBeUndefined();
    wiring.release(process);
    expect(commands.connectNodes).not.toHaveBeenCalled();
  });

  test.each<[Phase]>([["UPGRADE"], ["CLEAR"], ["GAMEOVER"]])(
    "%s に変わった瞬間に取り消し、プレイ中に戻っても続けない",
    (phase) => {
      const wiring = wiringOn();
      wiring.press(supply);
      wiring.update(snapshotOf({ nodes, phase }));
      expect(wiring.overlay.drag).toBeUndefined();
      wiring.update(snapshotOf({ nodes }));
      wiring.release(process);
      expect(commands.connectNodes).not.toHaveBeenCalled();
    },
  );
});

describe("つなげる相手の問い直し", () => {
  test.each<[string, Partial<Snapshot>]>([
    ["ノード数", { nodes: [...nodes, nodeOf({ id: "p2", x: 500, y: 300 })] }],
    ["残量", { conveyorStock: 80 }],
    ["接続数", { lines: [lineOf(), lineOf({ id: 2 })] }],
    ["接続数の上限", { maxConnections: 16 }],
    ["ラインの撤去の状態", { lines: [lineOf({ draining: true })] }],
    ["ラインの組み合わせ", { lines: [lineOf({ id: 2, to: "n3" })] }],
  ])("ドラッグ中に%sが変わったら、問い直す", async (_, changes) => {
    const lines = [lineOf()];
    const wiring = wiringOn({ lines });
    wiring.press(supply);
    await settled();
    commands.connectionCandidates.mockResolvedValue([]);
    wiring.update(snapshotOf({ nodes, lines, ...changes }));
    expect(commands.connectionCandidates).toHaveBeenCalledTimes(2);
    // 答えが届くまで、強調がちらつかないようにする
    expect(wiring.overlay.drag?.candidates).toHaveLength(1);
    await settled();
    expect(wiring.overlay.drag?.candidates).toEqual([]);
  });

  test("変わらなければ、問い直さない", () => {
    const wiring = wiringOn({ lines: [lineOf()] });
    wiring.press(supply);
    // 物資の移動と次の矢印は、つなげる相手に関わらない
    const lines = [lineOf({ next: true, items: [itemOf({ progress: 0.5 })] })];
    wiring.update(snapshotOf({ nodes, lines, elapsedSeconds: 1, shippedCount: 3 }));
    wiring.update(snapshotOf({ nodes, lines, elapsedSeconds: 2 }));
    expect(commands.connectionCandidates).toHaveBeenCalledTimes(1);
  });

  test("ドラッグしていなければ、問い合わせない", () => {
    wiringOn().update(snapshotOf({ nodes, conveyorStock: 80 }));
    expect(commands.connectionCandidates).not.toHaveBeenCalled();
  });

  test("先の問い合わせの答えがあとから届いても、新しい答えを保つ", async () => {
    const [first, second] = [deferred(), deferred()];
    const wiring = wiringOn();
    wiring.press(supply);
    wiring.update(snapshotOf({ nodes, conveyorStock: 3 }));
    await second.answer([]);
    await first.answer([{ to: "p1", cost: 12 }]);
    expect(wiring.overlay.drag?.candidates).toEqual([]);
  });

  test("前のドラッグの答えは、次のドラッグに使わない", async () => {
    const [first] = [deferred(), deferred()];
    const wiring = wiringOn();
    wiring.press(supply);
    wiring.cancel();
    wiring.press(process);
    await first.answer([{ to: "p1", cost: 12 }]);
    expect(wiring.overlay.drag).toEqual({ from: "p1", candidates: undefined });
  });

  test("問い合わせに失敗したら、理由を知らせる", async () => {
    commands.connectionCandidates.mockRejectedValue({ kind: "not_playing" });
    wiringOn().press(supply);
    await settled();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  test("終わったドラッグや、先の問い合わせの失敗は、あとから知らせない", async () => {
    const wiring = wiringOn();
    commands.connectionCandidates.mockRejectedValueOnce({ kind: "not_playing" });
    wiring.press(supply);
    // 新しい問い合わせが成功すれば、相手は分かる
    wiring.update(snapshotOf({ nodes, conveyorStock: 3 }));
    await settled();
    expect(wiring.overlay.drag?.candidates).toHaveLength(1);

    commands.connectionCandidates.mockRejectedValueOnce({ kind: "not_playing" });
    wiring.press(supply);
    wiring.cancel();
    await settled();
    expect(notify).not.toHaveBeenCalled();
  });
});

describe("撤去", () => {
  const lines = [lineOf({ id: 7, from: "s1", to: "p1" })];

  test("ラインの上なら、撤去を指示する", () => {
    wiringOn({ lines }).remove(onLine);
    expect(commands.removeLine.mock.calls).toEqual([[7]]);
  });

  test("ラインのない所では、何もしない", () => {
    wiringOn({ lines }).remove(empty);
    expect(commands.removeLine).not.toHaveBeenCalled();
  });

  test("プレイ中以外、ドラッグ中、盤面が届く前は、何もしない", () => {
    wiringOn({ lines, phase: "UPGRADE" }).remove(onLine);
    const dragging = wiringOn({ lines });
    dragging.press(supply);
    dragging.remove(onLine);
    new Wiring(commands, notify).remove(onLine);
    expect(commands.removeLine).not.toHaveBeenCalled();
  });

  test("断られたら、理由を日本語で知らせる", async () => {
    commands.removeLine.mockRejectedValue({ kind: "already_removing" });
    wiringOn({ lines }).remove(onLine);
    await settled();
    expect(notify.mock.calls).toEqual([["すでに撤去中です"]]);
  });
});

describe("タッチでのラインの選択", () => {
  const line = lineOf({ id: 7, from: "s1", to: "p1", refund: 9 });
  const near = { x: 300, y: 130 };

  test("届く範囲のラインを選び、触れた位置と一緒に示す", () => {
    const wiring = wiringOn({ lines: [line] });
    wiring.select(near, 14);
    expect(wiring.selection).toBeUndefined();
    wiring.select(near, 40);
    expect(wiring.selection).toEqual({ line, at: near });
    expect(wiring.overlay.selected).toBe(7);
    expect(commands.removeLine).not.toHaveBeenCalled();
  });

  test("何もない所に触れると、選択を外す", () => {
    const wiring = wiringOn({ lines: [line] });
    wiring.select(onLine, 14);
    wiring.select(empty, 14);
    expect(wiring.selection).toBeUndefined();
  });

  test("選んだラインの撤去を指示し、選択を外す。続けて押しても1回だけ", () => {
    const wiring = wiringOn({ lines: [line] });
    wiring.select(onLine, 14);
    wiring.removeSelected();
    wiring.removeSelected();
    expect(commands.removeLine.mock.calls).toEqual([[7]]);
    expect(wiring.selection).toBeUndefined();
  });

  test("撤去中のラインなら、引き直して撤去を取り消す", () => {
    const wiring = wiringOn({ lines: [{ ...line, draining: true }] });
    wiring.select(onLine, 14);
    wiring.removeSelected();
    expect(commands.connectNodes.mock.calls).toEqual([["s1", "p1"]]);
    expect(commands.removeLine).not.toHaveBeenCalled();
  });

  test.each([{ draining: false }, { draining: true }])(
    "断られたら、理由を知らせる（$draining）",
    async ({ draining }) => {
      commands.removeLine.mockRejectedValue({ kind: "unknown_line" });
      commands.connectNodes.mockRejectedValue({ kind: "unknown_line" });
      const wiring = wiringOn({ lines: [{ ...line, draining }] });
      wiring.select(onLine, 14);
      wiring.removeSelected();
      await settled();
      expect(notify.mock.calls).toEqual([["ラインはもうありません"]]);
    },
  );

  test("届いた盤面に合わせ、ラインがなくなるか、プレイ中でなくなると外す", () => {
    const wiring = wiringOn({ lines: [line] });
    wiring.select(onLine, 14);
    const drained = { ...line, draining: true };
    wiring.update(snapshotOf({ nodes, lines: [drained] }));
    expect(wiring.selection?.line).toBe(drained);
    wiring.update(snapshotOf({ nodes, lines: [] }));
    expect(wiring.selection).toBeUndefined();

    wiring.update(snapshotOf({ nodes, lines: [line] }));
    expect(wiring.selection).toBeUndefined();
    wiring.select(onLine, 14);
    wiring.update(snapshotOf({ nodes, lines: [line], phase: "UPGRADE" }));
    expect(wiring.selection).toBeUndefined();
    wiring.select(onLine, 14);
    expect(wiring.selection).toBeUndefined();
  });

  test("ドラッグを始めるか、取り消すと外す。何もない所を押して離しただけでは外さない", () => {
    const wiring = wiringOn({ lines: [line] });
    wiring.select(onLine, 14);
    wiring.press(empty);
    wiring.release(empty);
    expect(wiring.selection).toBeDefined();
    wiring.press(supply);
    expect(wiring.selection).toBeUndefined();
    wiring.select(onLine, 14);
    expect(wiring.selection).toBeUndefined();
    wiring.cancel();

    wiring.select(onLine, 14);
    wiring.cancel();
    expect(wiring.selection).toBeUndefined();
  });
});
