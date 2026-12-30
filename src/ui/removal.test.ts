import { beforeEach, expect, test, vi } from "vitest";

import { FakeElement } from "../../tests/dom";
import { lineOf } from "../../tests/snapshot";
import { RemoveButton } from "./removal";

const press = vi.fn();
let element = new FakeElement("button");
let button: RemoveButton;

beforeEach(() => {
  vi.resetAllMocks();
  element = new FakeElement("button");
  element.hidden = true;
  button = new RemoveButton(element as unknown as HTMLButtonElement, press);
});

test("選んだラインの、返る残量を示す。選択がなくなると隠す", () => {
  button.show(lineOf({ refund: 9 }), { x: 200, y: 150 });
  expect(element.hidden).toBe(false);
  expect(element.textContent).toBe("撤去 +9");
  button.show(undefined, undefined);
  expect(element.hidden).toBe(true);
});

test("撤去中のラインなら、取り消すボタンにする", () => {
  button.show(lineOf({ draining: true, refund: 9 }), { x: 200, y: 150 });
  expect(element.textContent).toBe("撤去を取り消す");
});

test("指に隠れないように上へ置き、上に空きがなければ下へ置く", () => {
  button.show(lineOf(), { x: 200, y: 150 });
  expect(element.styles.get("--x")).toBe("200px");
  expect(element.styles.get("--y")).toBe("84px");
  button.show(lineOf(), { x: 200, y: 50 });
  expect(element.styles.get("--y")).toBe("72px");
});

test("同じ内容なら、書き直さない", () => {
  button.show(lineOf(), { x: 200, y: 150 });
  button.show(lineOf(), { x: 200, y: 150 });
  expect(element.writes).toBe(1);
});

test("押したことを伝える", () => {
  element.click();
  expect(press).toHaveBeenCalledOnce();
});
