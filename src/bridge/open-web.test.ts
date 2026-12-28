import { afterEach, expect, test, vi } from "vitest";

import load from "../../tests/factory-web";
import { host } from "./open-web";

afterEach(() => {
  vi.unstubAllGlobals();
});

test("使うときに WebAssembly を読み込み、記録は、ほかのタブと重ならないように保存先に置く", async () => {
  const setItem = vi.fn();
  const request = vi.fn((_name: string, work: () => void) => Promise.resolve().then(work));
  vi.stubGlobal("localStorage", { getItem: () => null, setItem });
  vi.stubGlobal("navigator", { locks: { request } });
  expect(load).not.toHaveBeenCalled();
  await expect(host.invoke("load_records")).resolves.toBe("記録");
  expect(load).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith("simple-factory-flow.records", expect.any(Function));
  expect(setItem).toHaveBeenCalledWith("simple-factory-flow.records", "新しい記録");
});
