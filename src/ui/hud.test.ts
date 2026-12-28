import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { FakeDocument, FakeElement } from "../../tests/dom";
import { hardStageOf, lineOf, snapshotOf, stageOf } from "../../tests/snapshot";
import type { Speed } from "../generated/Speed";
import { Hud, type HudParts } from "./hud";

const choose = vi.fn<(speed: Speed) => void>();
let parts = fakeParts();
let hud: Hud;

function fakeParts() {
  const texts = {
    stage: new FakeElement(),
    date: new FakeElement(),
    week: new FakeElement(),
    days: new FakeElement(),
    clock: new FakeElement(),
    goal: new FakeElement(),
    shipped: new FakeElement(),
    stock: new FakeElement(),
    belt: new FakeElement(),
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
  vi.stubGlobal("document", new FakeDocument());
  parts = fakeParts();
  hud = new Hud(parts as unknown as HudParts, choose);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

test("ステージ名、出荷数、残量、接続数を示す", () => {
  hud.show(board);
  expect(parts.stage.textContent).toBe("量産ライン（易）");
  expect(parts.shipped.textContent).toBe("12 / 250");
  expect(parts.stock.textContent).toBe("65");
  // 撤去中のラインも接続数に数える
  expect(parts.lines.textContent).toBe("2 / 16");
});

test("限界に挑戦の間は、見出しで伝え、出荷数に目標を付けない", () => {
  hud.show(board);
  expect(parts.goal.textContent).toBe("出荷数");
  hud.show({ ...board, challenging: true, shippedCount: 312 });
  expect(parts.goal.textContent).toBe("挑戦中");
  expect(parts.shipped.textContent).toBe("312個");
  hud.show(board);
  expect(parts.goal.textContent).toBe("出荷数");
});

test("ステージ名に、難易度を添える", () => {
  hud.show({ ...board, stage: hardStageOf() });
  expect(parts.stage.textContent).toBe("町工場（難）");
});

describe("カレンダーと時計", () => {
  const states = () => parts.days.children.map((cell) => cell.dataset.state);

  test("週の番号と、1週の日を並べ、終わった日、今日、これからの日を見分ける", () => {
    hud.show({ ...board, daysPerWeek: 5 });
    expect(parts.week.textContent).toBe("2週目");
    expect(parts.days.children.map((cell) => cell.textContent)).toEqual(["1", "2", "3", "4", "5"]);
    expect(states()).toEqual(["past", "past", "today", "rest", "rest"]);
  });

  test("何週目の何日目かを、文字で読み上げる", () => {
    hud.show(board);
    expect(parts.date.attributes.get("aria-label")).toBe("2週目 3日目");
    hud.show({ ...board, week: 3, day: 1 });
    expect(parts.date.attributes.get("aria-label")).toBe("3週目 1日目");
  });

  test("日が進むと、今日の印を移し、次の週で最初に戻す", () => {
    for (const [day, today] of [
      [6, 5],
      [7, 6],
      [1, 0],
    ] as const) {
      hud.show({ ...board, day });
      expect(states().indexOf("today")).toBe(today);
      expect(states().filter((state) => state === "past")).toHaveLength(today);
    }
  });

  test("時計は、1日の進み具合を示す", () => {
    for (const dayProgress of [0, 0.25, 1]) {
      hud.show({ ...board, dayProgress });
      expect(Number(parts.clock.styles.get("--progress"))).toBe(dayProgress);
    }
  });

  test("日が変わるまで、カレンダーを作り直さない", () => {
    hud.show(board);
    const cells = [...parts.days.children];
    hud.show({ ...board, dayProgress: 0.5 });
    expect(parts.days.children).toEqual(cells);
    expect(parts.days.children[0]).toBe(cells[0]);
    expect(parts.week.writes).toBe(1);
  });
});

describe("コンベア残量のゲージ", () => {
  const filled = () => Number(parts.belt.styles.get("--left"));
  const spacing = () => Number(parts.belt.styles.get("--line"));

  test("持っているコンベアのうち、残っている割合を、ベルトの長さで示す", () => {
    for (const [conveyorStock, conveyorTotal, share] of [
      [90, 90, 1],
      [45, 90, 0.5],
      [30, 120, 0.25],
      [0, 90, 0],
    ] as const) {
      hud.show({ ...board, conveyorStock, conveyorTotal });
      expect(filled()).toBe(share);
      expect(parts.stock.textContent).toBe(conveyorStock.toString());
    }
  });

  test("残量が変わらなくても、全量が変われば、長さを変える", () => {
    hud.show({ ...board, conveyorStock: 45, conveyorTotal: 90 });
    hud.show({ ...board, conveyorStock: 45, conveyorTotal: 180 });
    expect(filled()).toBe(0.25);
  });

  test("コンベアを1つも持っていなければ、空にする", () => {
    hud.show({ ...board, conveyorStock: 0, conveyorTotal: 0 });
    expect(filled()).toBe(0);
  });

  test("目印の間隔を、線1本の平均の残量に合わせる", () => {
    for (const [averageLineCost, conveyorTotal, share] of [
      [9, 90, 0.1],
      [9, 180, 0.05],
      [7.5, 60, 0.125],
    ] as const) {
      hud.show({ ...board, averageLineCost, conveyorTotal });
      expect(spacing()).toBe(share);
    }
  });

  test("残量が減っても、目印の間隔は変えない", () => {
    hud.show({ ...board, averageLineCost: 9, conveyorStock: 90, conveyorTotal: 90 });
    hud.show({ ...board, averageLineCost: 9, conveyorStock: 20, conveyorTotal: 90 });
    expect(spacing()).toBe(0.1);
  });

  test("平均が分からないときと、コンベアを持っていないときは、目印をベルトの外に出す", () => {
    hud.show({ ...board, averageLineCost: null, conveyorTotal: 90 });
    expect(spacing()).toBeGreaterThan(1);
    hud.show({ ...board, averageLineCost: 9, conveyorTotal: 0 });
    expect(spacing()).toBeGreaterThan(1);
  });

  test("残量と全量を、数でも読み上げる", () => {
    hud.show({ ...board, conveyorStock: 46, conveyorTotal: 130 });
    const { attributes } = parts.belt;
    expect(attributes.get("aria-valuenow")).toBe("46");
    expect(attributes.get("aria-valuemax")).toBe("130");
    expect(attributes.get("aria-valuetext")).toBe("残り46、全部で130");
  });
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
