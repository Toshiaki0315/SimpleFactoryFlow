import type { Snapshot } from "../generated/Snapshot";
import type { StorageError } from "../generated/StorageError";
import type { Host, StartArgs } from "./host";

/** 記録を置くキー。同じ場所で公開するほかのページと、重ならない名前にする。 */
const RECORDS_KEY = "simple-factory-flow.records";
/** 壊れていた記録の控えを置くキー。 */
const BACKUP_KEY = "simple-factory-flow.records.bak";
/** ゲームを進める間隔（ミリ秒）。Rust 側の1刻みと同じ長さにする。 */
const INTERVAL = 1000 / 30;

/** WebAssembly にした Rust 側（`crates/web` の `Host`）。値は JSON の文字列でやり取りする。 */
export interface Core {
  call(request: string): string;
  advance(milliseconds: number): string;
  mergeRecords(stored?: string): string;
  recordsWritten(): void;
}

/** ブラウザの保存先のうち、使うところ。 */
type RecordsStorage = Pick<Storage, "getItem" | "setItem">;

/** 時間を進めた結果。 */
interface Advanced {
  readonly snapshot: Snapshot | null;
  readonly recorded: boolean;
}

/** 記録の保存先に対してすること。 */
interface Merge {
  readonly backup: boolean;
  readonly write: string | null;
}

/** ブラウザの中の Rust 側につなぐ。タイマーと保存先は、ここで受け持つ。 */
export class WebHost implements Host {
  readonly #open: () => Promise<Core>;
  readonly #storage: () => RecordsStorage;
  #core: Promise<Core> | undefined;
  #onSnapshot: ((snapshot: Snapshot) => void) | undefined;
  /** 最後に進めた時刻（ミリ秒）。まだ始めていなければ `undefined`。 */
  #last: number | undefined;

  /** `open` で WebAssembly を読み込む。`storage` は、使えないブラウザでは失敗してよい。 */
  constructor(open: () => Promise<Core>, storage: () => RecordsStorage) {
    this.#open = open;
    this.#storage = storage;
  }

  async invoke<T>(command: string, args: Record<string, unknown> = {}): Promise<T> {
    const core = await this.#ready();
    if (command === "load_records") this.#syncRecords(core);
    const result = call(core, command, args) as T;
    if (command === "mark_tutorial_seen") {
      try {
        this.#syncRecords(core);
      } catch {
        throw storageError("save_failed");
      }
    }
    return result;
  }

  async start(
    { stageId, seed = randomSeed() }: StartArgs,
    onSnapshot: (snapshot: Snapshot) => void,
  ): Promise<void> {
    const core = await this.#ready();
    call(core, "start_game", { stageId, seed });
    this.#onSnapshot = onSnapshot;
    const running = this.#last !== undefined;
    this.#last = performance.now();
    if (running) return;
    setInterval(() => {
      this.#advance(core);
    }, INTERVAL);
  }

  /** Rust 側を1回だけ読み込む。失敗したら、次に読み直す。 */
  #ready(): Promise<Core> {
    this.#core ??= this.#open().catch((error: unknown) => {
      this.#core = undefined;
      throw error;
    });
    return this.#core;
  }

  /** 前に進めてから過ぎた実時間の分を進め、変わっていれば画面に伝える。 */
  #advance(core: Core): void {
    const now = performance.now();
    const elapsed = now - (this.#last ?? now);
    this.#last = now;
    const { snapshot, recorded } = JSON.parse(core.advance(elapsed)) as Advanced;
    if (recorded) {
      try {
        this.#syncRecords(core);
      } catch {
        // 書けなかった分は Rust 側が覚えている。失敗は、画面が記録を読むときに伝わる
      }
    }
    if (snapshot) this.#onSnapshot?.(snapshot);
  }

  /**
   * 保存先を読み、書いていない変更があれば足して書く。壊れていれば、控えに移して書き直す。
   *
   * 読んでから書くまでを続けて行い、同じページを開いた別のタブの記録を消さない。
   */
  #syncRecords(core: Core): void {
    let storage: RecordsStorage;
    let stored: string | null;
    try {
      storage = this.#storage();
      stored = storage.getItem(RECORDS_KEY);
    } catch {
      throw storageError("read_failed");
    }
    const { backup, write } = JSON.parse(core.mergeRecords(stored ?? undefined)) as Merge;
    if (write === null) return;
    try {
      // 控えを残せなければ、元の中身を上書きしない
      if (backup && stored !== null) storage.setItem(BACKUP_KEY, stored);
      storage.setItem(RECORDS_KEY, write);
    } catch {
      throw storageError("save_failed");
    }
    core.recordsWritten();
  }
}

/** コマンドを呼ぶ。Rust 側は、断った理由を JSON の文字列で投げる。 */
function call(core: Core, command: string, args: Record<string, unknown>): unknown {
  try {
    return JSON.parse(core.call(JSON.stringify({ command, ...args })));
  } catch (error) {
    if (typeof error !== "string") throw error;
    const reason: unknown = JSON.parse(error);
    if (typeof reason === "string") throw new Error(reason, { cause: error });
    throw Object.assign(new Error("操作を断られました"), reason);
  }
}

function storageError(kind: StorageError["kind"]): Error & StorageError {
  return Object.assign(new Error("記録を扱えませんでした"), { kind });
}

/** JavaScript の数で正確に表せる範囲の、毎回違う数。 */
function randomSeed(): number {
  return Math.floor(Math.random() * Number.MAX_SAFE_INTEGER);
}
