import { beforeEach, expect, test, vi } from "vitest";

import { FakeElement } from "../../tests/dom";
import { MAX_ZOOM, MIN_ZOOM } from "../view/camera";
import { ZoomControl, type ZoomParts } from "./zoom";

const view = { step: vi.fn<(direction: 1 | -1) => void>(), showAll: vi.fn<() => void>() };
let parts = { out: new FakeElement(), whole: new FakeElement(), in: new FakeElement() };
let control: ZoomControl;

const disabled = () => [parts.out, parts.whole, parts.in].map((part) => part.disabled);

beforeEach(() => {
  vi.resetAllMocks();
  parts = { out: new FakeElement(), whole: new FakeElement(), in: new FakeElement() };
  control = new ZoomControl(parts as unknown as ZoomParts, view);
});

test("ボタンで、縮小、拡大、100% に戻すことを伝える", () => {
  parts.in.click();
  parts.out.click();
  expect(view.step.mock.calls).toEqual([[1], [-1]]);
  expect(view.showAll).not.toHaveBeenCalled();
  parts.whole.click();
  expect(view.showAll).toHaveBeenCalledTimes(1);
});

test("今の倍率を示し、それ以上変えられない向きのボタンを止める", () => {
  expect(parts.whole.textContent).toBe("100%");
  expect(disabled()).toEqual([false, true, false]);
  control.show(1.504);
  expect(parts.whole.textContent).toBe("150%");
  expect(disabled()).toEqual([false, false, false]);
  control.show(MAX_ZOOM);
  expect(parts.whole.textContent).toBe("200%");
  expect(disabled()).toEqual([false, false, true]);
  control.show(MIN_ZOOM);
  expect(parts.whole.textContent).toBe("50%");
  expect(disabled()).toEqual([true, false, false]);
});

test("盤面を動かしただけなら、書き直さない", () => {
  control.show(2);
  const { writes } = parts.whole;
  control.show(2);
  expect(parts.whole.writes).toBe(writes);
});
