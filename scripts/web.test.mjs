/**
 * WebAssembly に変換したルールを、画面なしで動かして確かめる。`npm run test:web` で実行する。
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

import { Host, initSync } from "../target/web/factory_web.js";

const FOLDER = join(import.meta.dirname, "../target/web");
const WASM = readFileSync(join(FOLDER, "factory_web_bg.wasm"));

initSync({ module: WASM });

const call = (host, command, args = {}) =>
  JSON.parse(host.call(JSON.stringify({ command, ...args })));
const advance = (host, milliseconds) => JSON.parse(host.advance(milliseconds));

test("ビルドした人のホームのパスを含まない", () => {
  assert.equal(WASM.includes("/Users/"), false);
  assert.equal(WASM.includes("/home/"), false);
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
