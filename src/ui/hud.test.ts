import { beforeEach, expect, test, vi } from "vitest";

import { FakeElement } from "../../tests/dom";
import { hardStageOf, lineOf, snapshotOf, stageOf } from "../../tests/snapshot";
import type { Speed } from "../generated/Speed";
import { Hud, type HudParts } from "./hud";

const choose = vi.fn<(speed: Speed) => void>();
let parts = fakeParts();
let hud: Hud;

function fakeParts() {
  const texts = {
    stage: new FakeElement(),
    calendar: new FakeElement(),
    shipped: new FakeElement(),
    stock: new FakeElement(),
    lines: new FakeElement(),
    paused: new FakeElement(),
  };
  const button = () => new FakeElement("button");
  return { ...texts, speeds: { 0: button(), 1: button(), 2: button() } };
}

const board = snapshotOf({
  stage: stageOf({ id: "stage-2", name: "量産ライン", targetShipped: 250 }),
  week: 2,
  day: 3,
  shippedCount: 12,
  conveyorStock: 65,
  maxConnections: 16,
  lines: [lineOf({ id: 1 }), lineOf({ id: 2, draining: true })],
});

/** 選択中と示している速度。 */
function pressed(): string[] {
  const all = Object.entries(parts.speeds);
  return all.filter(([, b]) => b.attributes.get("aria-pressed") === "true").map(([key]) => key);
}

beforeEach(() => {
  choose.mockReset();
  parts = fakeParts();
  hud = new Hud(parts as unknown as HudParts, choose);
});

test("ステージ名、週と日、出荷数、残量、接続数を示す", () => {
  hud.show(board);
  expect(parts.stage.textContent).toBe("量産ライン（易）");
  expect(parts.calendar.textContent).toBe("2週目 3日目");
  expect(parts.shipped.textContent).toBe("12 / 250");
  expect(parts.stock.textContent).toBe("65");
  // 撤去中のラインも接続数に数える
  expect(parts.lines.textContent).toBe("2 / 16");
});

test("ステージ名に、難易度を添える", () => {
  hud.show({ ...board, stage: hardStageOf() });
  expect(parts.stage.textContent).toBe("町工場（難）");
});

test("変わった項目だけを書き直す", () => {
  hud.show(board);
  hud.show({ ...board, shippedCount: 13 });
  expect(parts.shipped.textContent).toBe("13 / 250");
  expect(parts.shipped.writes).toBe(2);
  expect(parts.stage.writes).toBe(1);
  expect(parts.stock.writes).toBe(1);
});

test("今の速度のボタンだけを、選択中にする", () => {
  expect(pressed()).toEqual(["1"]);
  hud.showSpeed(0);
  expect(pressed()).toEqual(["0"]);
  hud.showSpeed(2);
  expect(pressed()).toEqual(["2"]);
});

test("一時停止中だけ、止まっていると示す", () => {
  expect(parts.paused.hidden).toBe(true);
  hud.showSpeed(0);
  expect(parts.paused.hidden).toBe(false);
  hud.showSpeed(1);
  expect(parts.paused.hidden).toBe(true);
});

test("ボタンを押すと、選んだ速度を伝える", () => {
  for (const speed of [2, 0, 1] as const) parts.speeds[speed].click();
  expect(choose.mock.calls).toEqual([[2], [0], [1]]);
});
