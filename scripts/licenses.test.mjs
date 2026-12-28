// ライセンス表示（licenses.mjs）の一覧に、配るものに入る部品が載っているかを確かめる。
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import process from "node:process";
import { describe, test } from "node:test";

const ROOT = join(import.meta.dirname, "..");

function namesIn(...options) {
  const script = join(import.meta.dirname, "licenses.mjs");
  const list = execFileSync(process.execPath, [script, "--list", ...options], { encoding: "utf8" });
  return list
    .trim()
    .split("\n")
    .map((line) => line.split(" ").slice(0, 2).join(" "));
}

/** 名前に、入れてある版を付ける。 */
function installed(name) {
  const { version } = JSON.parse(readFileSync(join(ROOT, "node_modules", name, "package.json")));
  return `${name} ${version}`;
}

describe("ライセンスの一覧", () => {
  const [app, web] = [namesIn(), namesIn("--web")];

  test("できた JavaScript に自分のプログラムを足す道具を、アプリにも Web 版にも載せる", () => {
    for (const tool of ["vite", "rolldown"].map(installed)) {
      assert.ok(app.includes(tool), `アプリに ${tool} がない`);
      assert.ok(web.includes(tool), `Web 版に ${tool} がない`);
    }
  });

  test("Tauri は、アプリだけに載せる", () => {
    assert.ok(app.includes(installed("@tauri-apps/api")));
    assert.deepEqual(
      web.filter((name) => name.includes("tauri")),
      [],
    );
  });

  test("開発だけで使う道具は載せない", () => {
    for (const name of ["typescript", "eslint", "vitest", "prettier"].map(installed)) {
      assert.ok(!app.includes(name) && !web.includes(name), name);
    }
  });
});
