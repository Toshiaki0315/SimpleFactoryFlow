// 起動の確認（verify-launch.sh）が、起動できないアプリを見つけられるかを確かめる。
// 画面を使わずに済むように、本物の代わりに小さなスクリプトを入れた .app を使う。
import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { describe, test } from "node:test";
import { fileURLToPath, URL } from "node:url";

const SCRIPT = fileURLToPath(new URL("verify-launch.sh", import.meta.url));

/** 起動の確認をする。tools があれば、その中のコマンドを、本物より先に使わせる。 */
function run(app, tools = "") {
  // ウィンドウを待つ時間は、既定では CI の遅さに合わせて長い
  const env = {
    ...process.env,
    LAUNCH_TIMEOUT: "2",
    PATH: [tools, process.env.PATH].filter(Boolean).join(":"),
  };
  return new Promise((resolve) => {
    execFile(SCRIPT, [app], { env }, (error, stdout, stderr) => {
      resolve({ status: error ? error.code : 0, output: stdout + stderr });
    });
  });
}

function writeCommand(path, body) {
  writeFileSync(path, `#!/bin/bash\n${body}\n`);
  chmodSync(path, 0o755);
}

/**
 * 中身が body のスクリプトである .app を作り、起動の確認をする。
 * hasWindow を渡すと、画面を調べる代わりに、そのスクリプトの出力（true か false）を使う。
 */
async function verify(t, body, hasWindow) {
  const folder = mkdtempSync(join(tmpdir(), "verify-launch-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const app = join(folder, "Fake.app");
  const binary = join(app, "Contents/MacOS/simple-factory-flow");
  mkdirSync(join(app, "Contents/MacOS"), { recursive: true });
  writeCommand(binary, body);
  const tools = join(folder, "tools");
  mkdirSync(tools);
  if (hasWindow) writeCommand(join(tools, "osascript"), hasWindow);
  const read = (name) => readFileSync(join(folder, name), "utf8").trim();
  return { ...(await run(app, tools)), read };
}

function isRunning(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

/** ウィンドウの有無を答える代わりのコマンドの、置き場所。 */
const NOTE_TOOL = 'here="$(cd "$(dirname "$0")" && pwd)"';

/** アプリの代わりが、.app の隣に控えを残す。 */
const NOTE = 'here="$(cd "$(dirname "$0")/../../.." && pwd)"';

// 待ち時間が重ならないように、同時に動かす
describe("起動の確認", { concurrency: true }, () => {
  test("すぐに終わるアプリは失敗にし、アプリの出力を見せる", async (t) => {
    const { status, output } = await verify(t, "echo 設定を読めません >&2; exit 3");
    assert.equal(status, 1);
    assert.match(output, /NG .*終了/);
    assert.match(output, /設定を読めません/);
  });

  test("正常終了でも、動き続けないアプリは失敗にする", async (t) => {
    assert.equal((await verify(t, "exit 0")).status, 1);
  });

  test("動いていてもウィンドウを出さないアプリは失敗にし、終わらせる", async (t) => {
    const { status, output, read } = await verify(
      t,
      `${NOTE}; echo $$ > "$here/pid"; exec sleep 60`,
    );
    assert.equal(status, 1);
    assert.match(output, /NG .*ウィンドウ/);
    assert.equal(isRunning(Number(read("pid"))), false);
  });

  test("ウィンドウを出して動き続けるアプリは成功にし、終わらせる", async (t) => {
    const app = `${NOTE}; echo $$ > "$here/pid"; exec sleep 60`;
    const { status, output, read } = await verify(t, app, "echo true");
    assert.equal(status, 0, output);
    assert.equal(isRunning(Number(read("pid"))), false);
  });

  test("ウィンドウを出したあとに終わるアプリは失敗にする", async (t) => {
    const { status, output } = await verify(t, "sleep 2; exit 7", "echo true");
    assert.equal(status, 1);
    assert.match(output, /NG .*終了コード 7/);
  });

  test("動いていても、ウィンドウがなくなったアプリは失敗にする", async (t) => {
    // 1回目だけ、ウィンドウがあると答える
    const once = `${NOTE_TOOL}; [ -e "$here/asked" ] && echo false || echo true; touch "$here/asked"`;
    const { status, output } = await verify(t, "exec sleep 60", once);
    assert.equal(status, 1);
    assert.match(output, /NG .*なくなった/);
  });

  test("終了の合図を無視するアプリも終わらせる", async (t) => {
    const { read } = await verify(
      t,
      `${NOTE}; echo $$ > "$here/pid"; trap "" TERM; while :; do sleep 0.2; done`,
    );
    assert.equal(isRunning(Number(read("pid"))), false);
  });

  test("同じ名前で動いている、ほかのアプリは終わらせない", async (t) => {
    const folder = mkdtempSync(join(tmpdir(), "verify-launch-test-"));
    const binary = join(folder, "simple-factory-flow");
    symlinkSync(process.execPath, binary);
    const other = spawn(binary, ["-e", "setTimeout(() => {}, 60_000)"]);
    t.after(() => {
      other.kill();
      rmSync(folder, { recursive: true, force: true });
    });
    await verify(t, "exec sleep 60");
    assert.equal(isRunning(other.pid), true);
  });

  test("本物の記録に触れないように、一時的なホームで動かし、あとで消す", async (t) => {
    const { read } = await verify(
      t,
      `${NOTE}; echo "$HOME" > "$here/home"; echo "$CFFIXED_USER_HOME" > "$here/cf"`,
    );
    const home = read("home");
    assert.notEqual(home, "");
    assert.notEqual(home, homedir());
    assert.equal(read("cf"), home);
    assert.equal(existsSync(home), false);
  });

  test("アプリがなければ、作り方を示して失敗する", async () => {
    const { status, output } = await run("/存在しない.app");
    assert.equal(status, 1);
    assert.match(output, /make app/);
  });
});
