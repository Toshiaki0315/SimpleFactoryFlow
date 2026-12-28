/**
 * Web 版の公開用のファイル（dist-web/）を、画面なしで確かめる。`npm run test:web` で、作ってから実行する。
 */
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import process from "node:process";
import { describe, test } from "node:test";

import { Host, initSync } from "../target/web/factory_web.js";

const FOLDER = join(import.meta.dirname, "../target/web");
const WASM = readFileSync(join(FOLDER, "factory_web_bg.wasm"));

initSync({ module: WASM });

const call = (host, command, args = {}) =>
  JSON.parse(host.call(JSON.stringify({ command, ...args })));
const advance = (host, milliseconds) => JSON.parse(host.advance(milliseconds));

describe("公開するファイル", () => {
  const SITE = join(import.meta.dirname, "../dist-web");
  const PAGE = readFileSync(join(SITE, "index.html"), "utf8");
  const files = readdirSync(SITE, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name));
  const linksIn = (html) =>
    [...html.matchAll(/\b(?:src|href)="([^"]*)"/g)].map((found) => found[1]);

  test("変換したルールが入っている", () => {
    const [wasm, ...others] = files.filter((path) => path.endsWith(".wasm"));
    assert.deepEqual(others, []);
    assert.ok(readFileSync(wasm).equals(WASM));
  });

  test("ビルドした人のホームのパスを含まない", () => {
    for (const path of files) {
      const content = readFileSync(path);
      for (const home of ["/Users/", "/home/runner"]) assert.ok(!content.includes(home), path);
    }
  });

  test("アプリ用の部品を含まない", () => {
    for (const path of files) assert.ok(!readFileSync(path).includes("__TAURI"), path);
  });

  test("ページから読むものは、相対の場所にすべてそろっている", () => {
    const links = linksIn(PAGE);
    assert.ok(links.length >= 4);
    for (const link of links) {
      assert.match(link, /^\.\//);
      assert.ok(existsSync(join(SITE, link)), link);
    }
  });

  test("ほかの場所と通信しない指定が、何かを読むより前にある", () => {
    const tag = /<meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(PAGE);
    assert.ok(tag);
    assert.ok(tag.index < PAGE.search(/<(?:script|link)\b/));
    const policy = new Map(
      // 属性の中の引用符は、&#39; と書かれている
      tag[1]
        .replaceAll("&#39;", "'")
        .split("; ")
        .map((rule) => [rule.split(" ")[0], rule.split(" ").slice(1)]),
    );
    assert.deepEqual(policy.get("default-src"), ["'self'"]);
    // WebAssembly を動かす分だけを足す。文字列を JavaScript として動かすことは許さない
    assert.deepEqual(policy.get("script-src"), ["'self'", "'wasm-unsafe-eval'"]);
    for (const name of ["object-src", "base-uri", "form-action"]) {
      assert.deepEqual(policy.get(name), ["'none'"], name);
    }
    assert.equal(policy.size, 5);
  });

  test("使っている部品のライセンスを、ページからたどれる", () => {
    const index = linksIn(PAGE).find((link) => link.includes("licenses"));
    const folder = dirname(join(SITE, index));
    const links = linksIn(readFileSync(join(SITE, index), "utf8"));
    assert.deepEqual(links, [
      "LICENSE.txt",
      "THIRD_PARTY_LICENSES.txt",
      "RUST_LIBRARY_LICENSES.html",
    ]);
    for (const link of links) assert.ok(existsSync(join(folder, link)), link);

    const script = join(import.meta.dirname, "licenses.mjs");
    const list = execFileSync(process.execPath, [script, "--web", "--list"], { encoding: "utf8" });
    const lines = list.trim().split("\n");
    const text = readFileSync(join(folder, "THIRD_PARTY_LICENSES.txt"), "utf8").split("\n");
    for (const line of lines) assert.ok(text.includes(line), line);
    assert.ok(lines.some((line) => line.startsWith("wasm-bindgen 0.2.")));
    // Vite の本文のうち、Vite が中に持つ部品の分は、配るものに入らない
    assert.ok(text.some((line) => line.includes("VoidZero Inc. and Vite contributors")));
    assert.ok(!text.some((line) => line.includes("Licenses of bundled dependencies")));
  });
});

test("6つのステージを選べる", () => {
  const stages = call(new Host(), "list_stages");
  assert.equal(stages.length, 6);
});

test("放置すると、どのステージでも、記録を残さずにパンクする", () => {
  const host = new Host();
  for (const { id } of call(host, "list_stages")) {
    call(host, "start_game", { stageId: id, seed: 1 });
    let latest;
    for (let i = 0; i < 20_000 && latest?.phase !== "GAMEOVER"; i += 1) {
      const { snapshot, recorded } = advance(host, 200);
      latest = snapshot ?? latest;
      assert.equal(recorded, false);
      if (latest.phase === "UPGRADE") {
        call(host, "choose_upgrade", { upgradeId: "conveyor_stock" });
      }
    }
    assert.equal(latest.phase, "GAMEOVER", id);
    assert.ok(latest.shippedCount > 0, "最初のラインで出荷はできる");
  }
});

test("配線を変えられ、断られたら、理由の JSON が投げられる", () => {
  const host = new Host();
  call(host, "start_game", { stageId: "stage-1", seed: 1 });
  const [{ id, from, to }] = advance(host, 0).snapshot.lines;
  assert.equal(call(host, "remove_line", { lineId: id }), "completed");
  assert.equal(typeof call(host, "connect_nodes", { fromId: from, toId: to }), "number");
  assert.throws(
    () => call(host, "connect_nodes", { fromId: from, toId: to }),
    (error) => JSON.parse(error).kind === "already_connected",
  );
});

test("記録を、保存する形にして渡す", () => {
  const host = new Host();
  assert.deepEqual(JSON.parse(host.mergeRecords(undefined)), { backup: false, write: null });
  call(host, "mark_tutorial_seen");
  const { write } = JSON.parse(host.mergeRecords(undefined));
  host.recordsWritten();
  assert.equal(JSON.parse(write).version, 1);
  assert.equal(call(host, "load_records").tutorialSeen, true);
  assert.deepEqual(JSON.parse(new Host().mergeRecords(write)), { backup: false, write: null });
});
