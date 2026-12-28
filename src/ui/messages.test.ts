import { describe, expect, test } from "vitest";

import type { GameError } from "../generated/GameError";
import type { StorageError } from "../generated/StorageError";
import { messageOf } from "./messages";

describe("断られた理由の文", () => {
  test.each<[GameError | StorageError, string]>([
    [{ kind: "not_enough_stock", required: 12 }, "コンベアの残量が足りません（必要 12）"],
    [{ kind: "too_many_lines" }, "接続数が上限に達しています"],
    [{ kind: "wrong_order" }, "つなげるのは次の工程だけです（仕入れ → 生産 → 梱包 → 出荷）"],
    [{ kind: "already_connected" }, "すでにつながっています"],
    [{ kind: "already_removing" }, "すでに撤去中です"],
    [{ kind: "save_failed" }, "記録を保存できませんでした"],
    [{ kind: "read_failed" }, "記録を読めませんでした。遊べますが、今回の記録は残りません"],
  ])("%o は「%s」", (error, message) => {
    expect(messageOf(error)).toBe(message);
  });

  test("どの種類にも、違う日本語の文がある", () => {
    const kinds: (GameError | StorageError)["kind"][] = [
      "unknown_stage",
      "not_playing",
      "not_upgrading",
      "not_cleared",
      "not_offered",
      "unknown_node",
      "unknown_line",
      "already_removing",
      "same_node",
      "wrong_order",
      "already_connected",
      "too_many_lines",
      "not_enough_stock",
      "save_failed",
      "read_failed",
    ];
    const messages = kinds.map((kind) => messageOf({ kind, required: 1 }));
    expect(new Set(messages).size).toBe(kinds.length);
    for (const message of messages) expect(message).toMatch(/[ぁ-ん]/);
  });

  test.each([["通信の失敗"], [undefined], [null], [{ kind: "toString" }], [new Error("x")]])(
    "決めていない失敗 %o でも、日本語で伝える",
    (error) => {
      expect(messageOf(error)).toBe("操作できませんでした");
    },
  );
});
