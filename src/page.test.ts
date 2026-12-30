import { describe, expect, test } from "vitest";

import page from "../index.html?raw";
import style from "./style.css?raw";

/** `id` のある部品の、開始タグ。 */
function tagOf(id: string): string {
  return new RegExp(`<[^>]*\\bid="${id}"[^>]*>`).exec(page)?.[0] ?? "";
}

test("時計の上に「今日」と見出しを付ける", () => {
  expect(page).toMatch(/<span>今日<\/span>\s*<div id="clock">/);
});

describe("読み上げ", () => {
  test("盤面に、読み上げる名前がある", () => {
    expect(tagOf("board")).toContain('role="img"');
    expect(tagOf("board")).toMatch(/aria-label="[^"]+"/);
  });

  test("カレンダーと時計は、まとめて1つの絵として読み上げる", () => {
    expect(tagOf("date")).toContain('role="img"');
  });

  test("コンベア残量のゲージは、名前の付いた量として読み上げる", () => {
    const belt = tagOf("belt");
    expect(belt).toContain('role="meter"');
    expect(belt).toContain('aria-label="コンベア残量"');
    expect(belt).toContain('aria-valuemin="0"');
  });

  test("盤面の拡大縮小のボタンは、記号ではなく働きを読み上げる", () => {
    expect(tagOf("zoom")).toContain('aria-label="盤面の大きさ"');
    expect(tagOf("zoom-out")).toContain('aria-label="縮小"');
    expect(tagOf("zoom-in")).toContain('aria-label="拡大"');
    expect(tagOf("zoom-all")).toContain('title="100% に戻す（0）"');
  });

  test("すべてのボタンに文字があり、ステージのボタンは画面を開くと伝える", () => {
    const buttons = [...page.matchAll(/<button[^>]*>([^<]*)<\/button>/g)];
    expect(buttons).toHaveLength(page.split("<button").length - 1);
    for (const [, text] of buttons) expect(text?.trim()).not.toBe("");
    expect(tagOf("menu")).toContain('aria-haspopup="dialog"');
  });

  test("撤去のボタンは、ラインを選ぶまで隠し、指で押せる大きさにする", () => {
    expect(tagOf("remove")).toContain("hidden");
    expect(/#remove\s*{([^}]*)}/.exec(style)?.[1]).toContain("height: 44px");
  });

  test("お知らせは、空の間も読み上げの対象から外さない", () => {
    expect(tagOf("notice")).toContain('role="status"');
    const rule = /#notice:empty\s*{([^}]*)}/.exec(style)?.[1];
    expect(rule).toBeDefined();
    expect(rule).not.toMatch(/display|visibility/);
  });

  test("画面を開いたとき、出ているお知らせも読み上げる", () => {
    expect(tagOf("panel")).toContain('aria-describedby="notice"');
  });
});
