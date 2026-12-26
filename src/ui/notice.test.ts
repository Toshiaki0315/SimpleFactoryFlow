import { afterEach, beforeEach, expect, test, vi } from "vitest";

import { Notice } from "./notice";

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  vi.useRealTimers();
});

function setup(): { notice: Notice; element: { textContent: string } } {
  const element = { textContent: "" };
  return { notice: new Notice(element as HTMLElement), element };
}

test("お知らせを出し、しばらくしたら消す", () => {
  const { notice, element } = setup();
  notice.show("すでに撤去中です");
  expect(element.textContent).toBe("すでに撤去中です");
  vi.advanceTimersByTime(2000);
  expect(element.textContent).toBe("すでに撤去中です");
  vi.advanceTimersByTime(3000);
  expect(element.textContent).toBe("");
});

test("続けて出したら、あとのお知らせを最後まで見せる", () => {
  const { notice, element } = setup();
  notice.show("1つ目");
  vi.advanceTimersByTime(2000);
  notice.show("2つ目");
  vi.advanceTimersByTime(2000);
  expect(element.textContent).toBe("2つ目");
});
