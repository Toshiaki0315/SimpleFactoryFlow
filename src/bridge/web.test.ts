import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { snapshotOf } from "../../tests/snapshot";
import type { Snapshot } from "../generated/Snapshot";
import { messageOf } from "../ui/messages";
import { type Core, WebHost } from "./web";

const KEY = "simple-factory-flow.records";
const BACKUP_KEY = "simple-factory-flow.records.bak";

/** ブラウザの保存先の代わり。 */
class FakeStorage {
  readonly items = new Map<string, string>();
  /** 書けないキー。 */
  full: string | undefined;
  getItem = (key: string) => this.items.get(key) ?? null;
  setItem = (key: string, value: string) => {
    if (key === this.full) throw new DOMException("いっぱい", "QuotaExceededError");
    this.items.set(key, value);
  };
}

/** WebAssembly の代わり。呼ばれた内容を記録し、用意した値を返す。 */
class FakeCore implements Core {
  readonly requests: unknown[] = [];
  readonly advanced: number[] = [];
  readonly merged: (string | undefined)[] = [];
  written = 0;
  reply: () => unknown = () => null;
  next: { snapshot: Snapshot | null; recorded: boolean } = { snapshot: null, recorded: false };
  merge: { backup: boolean; write: string | null } = { backup: false, write: null };
  call = (request: string) => {
    this.requests.push(JSON.parse(request));
    return JSON.stringify(this.reply());
  };
  advance = (milliseconds: number) => {
    this.advanced.push(milliseconds);
    return JSON.stringify(this.next);
  };
  mergeRecords = (stored?: string) => {
    this.merged.push(stored);
    return JSON.stringify(this.merge);
  };
  recordsWritten = () => {
    this.written += 1;
  };
}

/** Rust が断るときの失敗。JSON の文字列が投げられる。 */
function refuse(reason: unknown): () => never {
  return () => {
    // eslint-disable-next-line @typescript-eslint/only-throw-error -- wasm-bindgen と同じ形にする
    throw JSON.stringify(reason);
  };
}

/** ブラウザの排他の仕組みの代わり。`hold` で、別のタブが使っていることにする。 */
class FakeLock {
  #free = Promise.resolve();
  hold(): () => void {
    let release = () => {};
    this.#free = new Promise((resolve) => {
      release = resolve;
    });
    return () => {
      release();
    };
  }
  run = async (work: () => void) => {
    await this.#free;
    work();
  };
}

function setup() {
  const [core, storage, lock] = [new FakeCore(), new FakeStorage(), new FakeLock()];
  const open = vi.fn(() => Promise.resolve<Core>(core));
  const host = new WebHost(open, () => storage, lock.run);
  return { core, storage, lock, open, host };
}

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("コマンドの呼び出し", () => {
  test("名前と引数を1つにまとめて渡し、戻り値を返す", async () => {
    const { core, host, open } = setup();
    core.reply = () => ({ id: 3 });
    await expect(host.invoke("list_stages")).resolves.toEqual({ id: 3 });
    await host.invoke("connect_nodes", { fromId: "n1", toId: "n4" });
    expect(core.requests).toEqual([
      { command: "list_stages" },
      { command: "connect_nodes", fromId: "n1", toId: "n4" },
    ]);
    expect(open, "読み込むのは1回だけ").toHaveBeenCalledTimes(1);
  });

  test("断られたら、アプリと同じ文言にできる理由で失敗する", async () => {
    const { core, host } = setup();
    core.reply = refuse({ kind: "not_enough_stock", required: 5 });
    const error: unknown = await host.invoke("connect_nodes").catch((reason: unknown) => reason);
    expect(error).toMatchObject({ kind: "not_enough_stock", required: 5 });
    expect(messageOf(error)).toBe("コンベアの残量が足りません（必要 5）");
  });

  test("引数の誤りや、思わぬ失敗も、失敗として伝える", async () => {
    const { core, host } = setup();
    core.reply = refuse("速度は 0 / 1 / 2 のどれか");
    await expect(host.invoke("set_speed", { speed: 3 })).rejects.toThrow("速度は");
    core.reply = () => {
      throw new Error("壊れた");
    };
    await expect(host.invoke("set_speed")).rejects.toThrow("壊れた");
  });

  test("読み込めなければ失敗し、次に呼んだときに読み直す", async () => {
    const { host, open } = setup();
    open.mockRejectedValueOnce(new Error("つながらない"));
    await expect(host.invoke("list_stages")).rejects.toThrow("つながらない");
    await expect(host.invoke("list_stages")).resolves.toBeNull();
    expect(open).toHaveBeenCalledTimes(2);
  });
});

describe("ゲームの進行", () => {
  const args = { stageId: "stage-1", seed: 42 };

  test("ステージとシードを渡して始める。シードがなければ、毎回違う数にする", async () => {
    const { core, host } = setup();
    await host.start(args, vi.fn());
    expect(core.requests).toEqual([{ command: "start_game", ...args }]);
    for (let i = 0; i < 2; i += 1) await host.start({ stageId: "stage-1" }, vi.fn());
    const seeds = core.requests.slice(1).map((request) => (request as { seed: number }).seed);
    expect(seeds.every((seed) => Number.isSafeInteger(seed) && seed >= 0)).toBe(true);
    expect(seeds[0]).not.toBe(seeds[1]);
  });

  test("始める前は進めない。始めたら、過ぎた実時間ずつ進め、変わったときだけ伝える", async () => {
    const { core, host } = setup();
    await host.invoke("list_stages");
    vi.advanceTimersByTime(1000);
    expect(core.advanced).toEqual([]);

    const onSnapshot = vi.fn();
    await host.start(args, onSnapshot);
    vi.advanceTimersByTime(1000);
    expect(core.advanced.length).toBeGreaterThanOrEqual(25);
    const total = core.advanced.reduce((sum, elapsed) => sum + elapsed, 0);
    expect(total).toBeGreaterThan(900);
    expect(total).toBeLessThanOrEqual(1000);
    expect(onSnapshot).not.toHaveBeenCalled();
    core.next = { snapshot: snapshotOf({ elapsedSeconds: 3 }), recorded: false };
    vi.advanceTimersByTime(40);
    expect(onSnapshot).toHaveBeenCalledWith(snapshotOf({ elapsedSeconds: 3 }));
  });

  test("やり直したら、新しい受け口だけに伝え、進む速さは変わらない", async () => {
    const { core, host } = setup();
    const [previous, current] = [vi.fn(), vi.fn()];
    await host.start(args, previous);
    await host.start(args, current);
    core.next = { snapshot: snapshotOf(), recorded: false };
    vi.advanceTimersByTime(1000);
    expect(previous).not.toHaveBeenCalled();
    expect(current).toHaveBeenCalled();
    expect(core.advanced.length).toBeLessThanOrEqual(31);
  });

  test("始められなければ、前のゲームを続ける", async () => {
    const { core, host } = setup();
    const [previous, current] = [vi.fn(), vi.fn()];
    await host.start(args, previous);
    core.reply = refuse({ kind: "unknown_stage" });
    await expect(host.start({ stageId: "stage-9" }, current)).rejects.toMatchObject({
      kind: "unknown_stage",
    });
    core.next = { snapshot: snapshotOf(), recorded: false };
    vi.advanceTimersByTime(40);
    expect(previous).toHaveBeenCalled();
    expect(current).not.toHaveBeenCalled();
  });
});

describe("記録", () => {
  test("保存してある中身を足してから読む。書くものがなければ、書かない", async () => {
    const { core, host, storage } = setup();
    await host.invoke("load_records");
    storage.items.set(KEY, "前の記録");
    await host.invoke("load_records");
    expect(core.merged).toEqual([undefined, "前の記録"]);
    expect(core.requests).toEqual([{ command: "load_records" }, { command: "load_records" }]);
    expect([...storage.items]).toEqual([[KEY, "前の記録"]]);
    expect(core.written).toBe(0);
  });

  test("決着したら、画面に伝える前に書く", async () => {
    const { core, host, storage } = setup();
    const saved: (string | undefined)[] = [];
    await host.start({ stageId: "stage-1" }, () => saved.push(storage.items.get(KEY)));
    core.merge = { backup: false, write: "新しい記録" };
    core.next = { snapshot: snapshotOf({ phase: "CLEAR" }), recorded: true };
    await vi.advanceTimersByTimeAsync(34);
    expect(saved).toEqual(["新しい記録"]);
    expect(core.written).toBe(1);
  });

  test("決着したときに書けなくても、結果を画面に伝え、読むときに理由を伝える", async () => {
    const { core, host, storage } = setup();
    const onSnapshot = vi.fn();
    storage.full = KEY;
    await host.start({ stageId: "stage-1" }, onSnapshot);
    core.merge = { backup: false, write: "新しい記録" };
    core.next = { snapshot: snapshotOf({ phase: "CLEAR" }), recorded: true };
    await vi.advanceTimersByTimeAsync(34);
    expect(onSnapshot).toHaveBeenCalledTimes(1);
    expect(core.written).toBe(0);
    await expect(host.invoke("load_records")).rejects.toMatchObject({ kind: "save_failed" });
  });

  test("壊れた中身は控えに移してから書く。控えを残せなければ、上書きしない", async () => {
    const { core, host, storage } = setup();
    storage.items.set(KEY, "壊れた中身");
    core.merge = { backup: true, write: "新しい記録" };
    storage.full = BACKUP_KEY;
    await expect(host.invoke("load_records")).rejects.toMatchObject({ kind: "save_failed" });
    expect([...storage.items]).toEqual([[KEY, "壊れた中身"]]);

    storage.full = undefined;
    await host.invoke("load_records");
    expect(storage.items.get(BACKUP_KEY)).toBe("壊れた中身");
    expect(storage.items.get(KEY)).toBe("新しい記録");
  });

  test("保存先を使えないブラウザでも、理由を伝えて遊べる", async () => {
    const core = new FakeCore();
    const host = new WebHost(
      () => Promise.resolve(core),
      () => {
        throw new DOMException("使えない", "SecurityError");
      },
      new FakeLock().run,
    );
    await expect(host.invoke("load_records")).rejects.toMatchObject({ kind: "read_failed" });
    await expect(host.invoke("mark_tutorial_seen")).rejects.toMatchObject({ kind: "save_failed" });
    await expect(host.start({ stageId: "stage-1" }, vi.fn())).resolves.toBeUndefined();
  });

  test("別のタブが保存している間は待ち、その記録に足して書く", async () => {
    const { core, host, storage, lock } = setup();
    storage.items.set(KEY, "前の記録");
    const release = lock.hold();
    const loading = host.invoke("load_records");
    await vi.advanceTimersByTimeAsync(100);
    expect(core.merged, "待つ間は読まない").toEqual([]);

    storage.items.set(KEY, "別のタブの記録");
    core.merge = { backup: false, write: "両方の記録" };
    release();
    await loading;
    expect(core.merged).toEqual(["別のタブの記録"]);
    expect(storage.items.get(KEY)).toBe("両方の記録");
  });

  test("決着の保存を待つ間は進めず、待つ間に始めたゲームに、前の結果を伝えない", async () => {
    const { core, host, lock } = setup();
    const [previous, current] = [vi.fn(), vi.fn()];
    const clear = snapshotOf({ phase: "CLEAR" });
    await host.start({ stageId: "stage-1" }, previous);
    const release = lock.hold();
    core.next = { snapshot: clear, recorded: true };
    await vi.advanceTimersByTimeAsync(200);
    expect(core.advanced).toHaveLength(1);
    expect(previous, "保存するまで伝えない").not.toHaveBeenCalled();

    await host.start({ stageId: "stage-2" }, current);
    core.next = { snapshot: snapshotOf({ phase: "PLAYING" }), recorded: false };
    release();
    await vi.advanceTimersByTimeAsync(40);
    expect(previous.mock.calls).toEqual([[clear]]);
    expect(current).toHaveBeenCalledWith(snapshotOf({ phase: "PLAYING" }));
    expect(current).not.toHaveBeenCalledWith(clear);
  });

  test("排他の仕組みを使えなければ、記録を触らずに理由を伝える", async () => {
    const [core, storage] = [new FakeCore(), new FakeStorage()];
    const host = new WebHost(
      () => Promise.resolve(core),
      () => storage,
      () => Promise.reject(new DOMException("使えない", "SecurityError")),
    );
    await expect(host.invoke("load_records")).rejects.toMatchObject({ kind: "read_failed" });
    expect(core.merged).toEqual([]);
  });

  test("案内を見たことは、変更を加えてから書く", async () => {
    const { core, host, storage } = setup();
    core.merge = { backup: false, write: "見た" };
    await host.invoke("mark_tutorial_seen");
    expect(core.requests).toEqual([{ command: "mark_tutorial_seen" }]);
    expect(storage.items.get(KEY)).toBe("見た");
  });
});
