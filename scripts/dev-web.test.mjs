// Web 版を開くスクリプト（dev-web.sh）が、もう動いているときに、2つ目を起動せずに開くかを確かめる。
// 本物のサーバーやブラウザを使わないように、呼ぶコマンドをすべて代わりのものにする。
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import process from "node:process";
import { test } from "node:test";

const SCRIPT = join(import.meta.dirname, "dev-web.sh");
const PAGE = "http://localhost:1421/";

/** curl が response のとおりに振る舞うとき、呼んだコマンドを順に返す。 */
function run(t, response, prepare = "") {
  const folder = mkdtempSync(join(tmpdir(), "dev-web-test-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const log = join(folder, "log");
  writeFileSync(log, "");
  for (const [name, body] of Object.entries({ npm: prepare, npx: "", open: "", curl: response })) {
    const path = join(folder, name);
    const record = name === "curl" ? "" : `echo "${name} $*" >> "${log}"`;
    writeFileSync(path, `#!/bin/bash\n${record}\n${body}\n`);
    chmodSync(path, 0o755);
  }
  const env = { ...process.env, PATH: `${folder}:${process.env.PATH}` };
  const { status } = spawnSync(SCRIPT, { env, encoding: "utf8" });
  return { status, commands: readFileSync(log, "utf8").trim().split("\n") };
}

test("動いていなければ、変換してから起動して開く", (t) => {
  assert.deepEqual(run(t, "exit 7"), {
    status: 0,
    commands: ["npm run prepare:web", "npx vite --mode web --open"],
  });
});

test("もう動いていれば、変換し直して、同じページを開く", (t) => {
  assert.deepEqual(run(t, 'echo "<title>Simple Factory Flow</title>"'), {
    status: 0,
    commands: ["npm run prepare:web", `open ${PAGE}`],
  });
});

test("同じ番号を別のものが使っていれば、それは開かない", (t) => {
  const { commands } = run(t, 'echo "<title>ほかのページ</title>"');
  assert.deepEqual(commands.slice(1), ["npx vite --mode web --open"]);
});

test("変換に失敗したら、開かずに失敗する", (t) => {
  assert.deepEqual(run(t, "exit 7", "exit 1"), { status: 1, commands: ["npm run prepare:web"] });
});
