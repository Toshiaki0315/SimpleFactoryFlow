import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { FakeDocument, FakeElement, focusedElement } from "../../tests/dom";
import type { Action, PanelContent } from "./contents";
import { Panel } from "./panel";

const act = vi.fn<(action: Action) => void>();
let dialog = new FakeElement("dialog");
let notice = new FakeElement("p");
let panel: Panel;

const content: PanelContent = {
  tone: "good",
  kicker: "ステージ1 町工場",
  title: "目標を達成しました",
  facts: [{ label: "出荷数", value: "100 / 100" }],
  cards: [
    { label: "高速コンベア", detail: "×1.4", action: { type: "upgrade", id: "express_belt" } },
  ],
  buttons: [
    { label: "もう一度", action: { type: "start", stageId: "stage-1" } },
    { label: "ステージを選ぶ", action: { type: "stages" } },
  ],
};

beforeEach(() => {
  act.mockReset();
  vi.stubGlobal("document", new FakeDocument());
  dialog = new FakeElement("dialog");
  notice = new FakeElement("p");
  panel = new Panel(dialog as unknown as HTMLDialogElement, notice as unknown as HTMLElement, act);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("内容を並べて開き、閉じる", () => {
  expect(panel.open).toBe(false);
  panel.show(content);
  expect(panel.open).toBe(true);
  for (const text of ["ステージ1 町工場", "目標を達成しました", "出荷数", "100 / 100", "×1.4"]) {
    expect(dialog.textContent).toContain(text);
  }
  expect(dialog.dataset).toMatchObject({ tone: "good", side: "center" });
  panel.hide();
  expect(panel.open).toBe(false);
});

test("開いている間は、お知らせを中に移し、外側と一緒に隠れないようにする", () => {
  notice.textContent = "記録を保存できませんでした";
  panel.show(content);
  expect(notice.parent).toBe(dialog);
  expect(dialog.textContent).toContain("記録を保存できませんでした");
  // 差し替えても残る
  panel.show({ ...content, title: "別の画面" });
  expect(notice.parent).toBe(dialog);
  expect(dialog.textContent).toContain("記録を保存できませんでした");
  panel.hide();
  expect(notice.parent).toBeUndefined();
  expect(notice.textContent).toBe("記録を保存できませんでした");
});

test("見出しを、ダイアログの名前にする", () => {
  panel.show(content);
  const [title] = dialog.all("h2");
  expect(title?.textContent).toBe("目標を達成しました");
  expect(dialog.attributes.get("aria-labelledby")).toBe(title?.id);
});

test("説明を、順番のある箇条書きにする", () => {
  panel.show({
    ...content,
    notes: [
      { label: "線をつなぐ", detail: "ドラッグします" },
      { label: "撤去する", detail: "右クリックします" },
    ],
  });
  const [list] = dialog.all("ol");
  expect(list?.all("li").map((item) => item.textContent)).toEqual([
    "線をつなぐドラッグします",
    "撤去する右クリックします",
  ]);
  // 印を消した一覧は、そのままでは一覧として読み上げられない
  expect(list?.attributes.get("role")).toBe("list");
});

test("説明のあるボタンは、名前と説明を区切って読み上げる", () => {
  panel.show(content);
  const [card, ...others] = dialog.all("button");
  expect(card?.attributes.get("aria-label")).toBe("高速コンベア、×1.4");
  // 説明がなければ、書いてある文字をそのまま読み上げる
  expect(others).toHaveLength(2);
  for (const button of others) expect(button.attributes.has("aria-label")).toBe(false);
});

test("行を分けた説明は、行ごとに区切って読み上げる", () => {
  const [card] = content.cards;
  if (!card) throw new Error("選択肢がない");
  panel.show({ ...content, cards: [{ ...card, label: "1 町工場", detail: "目標 100個\n近い" }] });
  const [button] = dialog.all("button");
  expect(button?.attributes.get("aria-label")).toBe("1 町工場、目標 100個、近い");
  expect(button?.textContent).toBe("1 町工場目標 100個\n近い");
});

test("説明がなければ、箇条書きを置かない", () => {
  panel.show(content);
  expect(dialog.all("ol")).toEqual([]);
});

test("押したボタンの動作を伝える", () => {
  panel.show(content);
  dialog.press("高速コンベア");
  dialog.press("ステージを選ぶ");
  expect(act.mock.calls).toEqual([[{ type: "upgrade", id: "express_belt" }], [{ type: "stages" }]]);
});

describe("切り替えるボタン", () => {
  /** `selected` を選んでいる画面。 */
  const switched = (selected: "EASY" | "HARD"): PanelContent => ({
    ...content,
    toggle: {
      label: "難易度",
      detail: `${selected}の説明`,
      options: (["EASY", "HARD"] as const).map((difficulty) => ({
        label: difficulty === "EASY" ? "易" : "難",
        reading: difficulty === "EASY" ? "易しい" : "難しい",
        pressed: difficulty === selected,
        action: { type: "difficulty", difficulty },
      })),
    },
  });

  test("まとまりの名前と、選んでいるボタンを読み上げ、説明を添える", () => {
    panel.show(switched("EASY"));
    const group = dialog.all("div").find((each) => each.attributes.get("role") === "group");
    expect(group?.attributes.get("aria-label")).toBe("難易度");
    expect(
      group
        ?.all("button")
        .map((button) => [
          button.textContent,
          button.attributes.get("aria-label"),
          button.attributes.get("aria-pressed"),
        ]),
    ).toEqual([
      ["易", "易しい", "true"],
      ["難", "難しい", "false"],
    ]);
    expect(dialog.textContent).toContain("EASYの説明");
  });

  test("切り替えたら、選んだボタンに焦点を戻し、続けて操作できる", () => {
    act.mockImplementation((action) => {
      if (action.type === "difficulty") panel.show(switched(action.difficulty));
    });
    panel.show(switched("EASY"));
    expect(focusedElement()?.tagName).toBe("h2");
    dialog.press("難");
    expect(act.mock.calls).toEqual([[{ type: "difficulty", difficulty: "HARD" }]]);
    expect(dialog.textContent).toContain("HARDの説明");
    expect(focusedElement()?.textContent).toBe("難");
    expect(dialog.all("button")).toContain(focusedElement());
  });

  test("なければ、置かない", () => {
    panel.show(content);
    expect(dialog.all("div").some((each) => each.attributes.has("role"))).toBe(false);
  });
});

test("開いたまま、内容を差し替える", () => {
  panel.show(content);
  panel.show({ ...content, title: "パンクしました", side: "left", facts: [], cards: [] });
  expect(dialog.shown).toBe(1);
  expect(dialog.textContent).toContain("パンクしました");
  expect(dialog.textContent).not.toContain("目標を達成しました");
  expect(dialog.dataset.side).toBe("left");
});

test("開いた直後の焦点は見出しに置き、Space を押しても何も選ばない", () => {
  panel.show(content);
  expect(focusedElement()?.tagName).toBe("h2");
  expect(focusedElement()?.tabIndex).toBe(-1);
});

describe("Esc", () => {
  /** Esc を押して、ブラウザが閉じようとした。 */
  function escape(): Event {
    const event = new Event("cancel", { cancelable: true });
    dialog.dispatchEvent(event);
    return event;
  }

  test("選ぶまでは閉じない", () => {
    panel.show(content);
    expect(escape().defaultPrevented).toBe(true);
    expect(act).not.toHaveBeenCalled();
  });

  test("ゲームに戻れるときは、戻る", () => {
    const resume = { label: "ゲームに戻る", action: { type: "resume" } } as const;
    panel.show({ ...content, buttons: [resume] });
    expect(escape().defaultPrevented).toBe(true);
    expect(act.mock.calls).toEqual([[{ type: "resume" }]]);
  });
});
