import type { InvokeArgs } from "@tauri-apps/api/core";
import { clearMocks, mockIPC } from "@tauri-apps/api/mocks";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import type { Snapshot } from "../generated/Snapshot";
import * as game from "./game";

interface Call {
  readonly command: string;
  readonly args: InvokeArgs | undefined;
}

/** Rust 側の代わり。呼ばれた内容を記録し、用意した値を返す。 */
function mockRust(respond: () => unknown = () => null): Call[] {
  const calls: Call[] = [];
  mockIPC((command, args) => {
    calls.push({ command, args });
    return respond();
  });
  return calls;
}

/** `start_game` に渡された Channel へ、Rust 側から送ったことにする。 */
function send(call: Call | undefined, index: number, message: Snapshot): void {
  const { onSnapshot } = call?.args as { onSnapshot: { id: number } };
  const internals = Reflect.get(window, "__TAURI_INTERNALS__") as {
    runCallback: (id: number, data: unknown) => void;
  };
  internals.runCallback(onSnapshot.id, { index, message });
}

function snapshotAt(elapsedSeconds: number): Snapshot {
  return {
    stage: { id: "stage-1", name: "町工場", targetShipped: 100 },
    board: { width: 1200, height: 680 },
    phase: "PLAYING",
    elapsedSeconds,
    week: 1,
    day: 1,
    shippedCount: 0,
    conveyorStock: 65,
    normalSpeed: 1.5,
    beltSpeed: 155,
    maxConnections: 12,
    nodes: [],
    lines: [],
    offers: [],
    overflowedNode: null,
  };
}

beforeEach(() => {
  vi.stubGlobal("window", globalThis);
});

afterEach(() => {
  clearMocks();
  vi.unstubAllGlobals();
});

describe("コマンドの呼び出し", () => {
  test.each([
    ["ステージの一覧", () => game.listStages(), "list_stages", {}],
    ["速度の変更", () => game.setSpeed(2), "set_speed", { speed: 2 }],
    [
      "接続の候補",
      () => game.connectionCandidates("n1"),
      "connection_candidates",
      { fromId: "n1" },
    ],
    ["接続", () => game.connectNodes("n1", "n4"), "connect_nodes", { fromId: "n1", toId: "n4" }],
    ["記録", () => game.loadRecords(), "load_records", {}],
    ["案内を見た記録", () => game.markTutorialSeen(), "mark_tutorial_seen", {}],
    ["撤去", () => game.removeLine(3), "remove_line", { lineId: 3 }],
    [
      "カイゼンの選択",
      () => game.chooseUpgrade("express_belt"),
      "choose_upgrade",
      { upgradeId: "express_belt" },
    ],
  ])("%sは、決まった名前と引数で呼び、戻り値を渡す", async (_, run, command, args) => {
    const calls = mockRust(() => "戻り値");
    await expect(run()).resolves.toBe("戻り値");
    expect(calls).toEqual([{ command, args }]);
  });

  test("断られたら、Rust が返した理由で失敗する", async () => {
    const reason = { kind: "not_enough_stock", required: 5 };
    mockIPC(() => Promise.reject(reason as unknown as Error));
    await expect(game.connectNodes("n1", "n4")).rejects.toEqual(reason);
  });
});

describe("ゲームの開始", () => {
  test("ステージとシードを渡し、届いたスナップショットを順に伝える", async () => {
    const calls = mockRust();
    const onSnapshot = vi.fn();
    await game.startGame("stage-1", onSnapshot, 42);
    expect(calls).toMatchObject([
      { command: "start_game", args: { stageId: "stage-1", seed: 42 } },
    ]);

    send(calls[0], 0, snapshotAt(0));
    send(calls[0], 1, snapshotAt(1));
    expect(onSnapshot.mock.calls).toEqual([[snapshotAt(0)], [snapshotAt(1)]]);
  });

  test("やり直したら、前のゲームのスナップショットは伝えない", async () => {
    const calls = mockRust();
    const [previous, current] = [vi.fn(), vi.fn()];
    await game.startGame("stage-1", previous);
    await game.startGame("stage-1", current);

    // 送信済みだった前のゲームの分が、あとから届くことがある
    send(calls[0], 0, snapshotAt(9));
    send(calls[1], 0, snapshotAt(0));
    expect(previous).not.toHaveBeenCalled();
    expect(current.mock.calls).toEqual([[snapshotAt(0)]]);
  });

  test("始められなければ、終わっていない前のゲームのスナップショットを伝え続ける", async () => {
    const reason = { kind: "unknown_stage" };
    const responses = [null, Promise.reject(reason as unknown as Error)];
    const calls = mockRust(() => responses.shift());
    const [previous, current] = [vi.fn(), vi.fn()];
    await game.startGame("stage-1", previous);
    await expect(game.startGame("stage-9", current)).rejects.toEqual(reason);

    send(calls[0], 0, snapshotAt(9));
    expect(previous.mock.calls).toEqual([[snapshotAt(9)]]);
    expect(current).not.toHaveBeenCalled();
  });

  test("始めるのを待つ間に届いた前のゲームの状態は、始められなかったら、最後の1つを伝え直せる", async () => {
    const responses = [null, Promise.reject(new Error("断る"))];
    const calls = mockRust(() => responses.shift());
    const [previous, current] = [vi.fn(), vi.fn()];
    await game.startGame("stage-1", previous);
    const starting = game.startGame("stage-9", current);
    send(calls[0], 0, snapshotAt(8));
    send(calls[0], 1, snapshotAt(9));
    expect(previous).not.toHaveBeenCalled();
    await expect(starting).rejects.toThrow("断る");

    game.catchUp();
    expect(previous.mock.calls).toEqual([[snapshotAt(9)]]);
    // 伝え直すのは1回だけ。そのあとに届いた分より、前へ戻さない
    game.catchUp();
    send(calls[0], 2, snapshotAt(10));
    game.catchUp();
    expect(previous.mock.calls).toEqual([[snapshotAt(9)], [snapshotAt(10)]]);
    expect(current).not.toHaveBeenCalled();
  });

  test("始められたら、待つ間に届いた前のゲームの状態は捨てる", async () => {
    const calls = mockRust();
    const [previous, current] = [vi.fn(), vi.fn()];
    await game.startGame("stage-1", previous);
    const starting = game.startGame("stage-1", current);
    send(calls[0], 0, snapshotAt(9));
    await starting;
    game.catchUp();
    expect(previous).not.toHaveBeenCalled();
    expect(current).not.toHaveBeenCalled();
  });
});
