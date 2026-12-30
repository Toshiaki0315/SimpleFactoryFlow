import { describe, expect, test } from "vitest";

import { hardStageOf, nodeOf, snapshotOf, stageOf } from "../../tests/snapshot";
import type { NodeKind } from "../generated/NodeKind";
import type { Offer } from "../generated/Offer";
import type { StageSummary } from "../generated/StageSummary";
import { guidePanel, openFailedPanel, phasePanel, stagePanel } from "./contents";

const stages: StageSummary[] = [
  stageOf(),
  stageOf({ id: "stage-2", name: "量産ライン", targetShipped: 250 }),
  hardStageOf(),
  hardStageOf({ id: "stage-2-hard", name: "量産ライン", targetShipped: 250 }),
];
const [first, last, hardFirst, hardLast] = stages as [
  StageSummary,
  StageSummary,
  StageSummary,
  StageSummary,
];

test("プレイ中は、何も出さない", () => {
  expect(phasePanel(snapshotOf(), stages)).toBeUndefined();
});

describe("週末カイゼン", () => {
  const offers: Offer[] = [
    { id: "conveyor_stock", stock: 15 },
    { id: "extra_truck", trucks: 1 },
    { id: "buffer_expand", cap: 4 },
  ];

  test("提示された順に、名称と効果を並べ、選ぶ動作を付ける", () => {
    const panel = phasePanel(snapshotOf({ phase: "UPGRADE", week: 2, offers }), stages);
    expect(panel).toMatchObject({ kicker: "2週目が終わりました", buttons: [] });
    expect(panel?.title).toContain("週末カイゼン");
    expect(panel?.cards).toEqual([
      {
        label: "コンベア増強",
        detail: "残量 +15",
        action: { type: "upgrade", id: "conveyor_stock" },
      },
      {
        label: "追加出荷トラック",
        detail: "どの出荷にも、トラック +1台",
        action: { type: "upgrade", id: "extra_truck" },
      },
      {
        label: "一時保管バッファ増設",
        detail: "各ノードの保管上限 +4",
        action: { type: "upgrade", id: "buffer_expand" },
      },
    ]);
  });

  test("ほかの種類にも、名称と効果がある", () => {
    const others: Offer[] = [
      { id: "express_belt", factor: 1.2, cost: 0.85 },
      { id: "process_boost", factor: 1.25, kinds: ["PROCESS", "PACKING"] },
    ];
    const panel = phasePanel(snapshotOf({ phase: "UPGRADE", offers: others }), stages);
    expect(panel?.cards).toMatchObject([
      { label: "高速コンベア", detail: "搬送の速さ ×1.2、線に使う残量 15%引き（今の線も）" },
      { label: "工程スピードUP", detail: "生産と梱包の速さ ×1.25" },
    ]);
  });

  test("工程スピードUPには、その難易度で速くなる工程を並べる", () => {
    const boost: Offer = {
      id: "process_boost",
      factor: 1.25,
      kinds: ["PROCESS", "ASSEMBLY", "PACKING"],
    };
    const panel = phasePanel(snapshotOf({ phase: "UPGRADE", offers: [boost] }), stages);
    expect(panel?.cards[0]?.detail).toBe("生産と組立と梱包の速さ ×1.25");
  });
});

describe("クリア", () => {
  const cleared = { phase: "CLEAR", shippedCount: 101 } as const;

  test("ステージ名、クリアタイム、出荷数を示す", () => {
    const panel = phasePanel(
      snapshotOf({ ...cleared, stage: first, elapsedSeconds: 176.9 }),
      stages,
    );
    expect(panel).toMatchObject({
      tone: "good",
      kicker: "ステージ1 町工場（易）",
      facts: [
        { label: "クリアタイム", value: "2分56秒" },
        { label: "出荷数", value: "101 / 100" },
      ],
    });
  });

  describe("自己ベスト", () => {
    /** 前の最短が `before`、今回が `elapsedSeconds` だったときの表示。 */
    const panel = (elapsedSeconds: number, before?: number) => {
      const record = (clearCount: number, bestTimeSeconds: number) => ({
        clearCount,
        bestTimeSeconds,
      });
      return phasePanel(snapshotOf({ ...cleared, elapsedSeconds }), stages, {
        before: before === undefined ? undefined : record(2, before),
        after: record(before === undefined ? 1 : 3, Math.min(before ?? Infinity, elapsedSeconds)),
      })?.facts;
    };

    test("クリアタイムの次に、最短のクリアタイムを並べる", () => {
      expect(panel(200, 176.4)).toEqual([
        { label: "クリアタイム", value: "3分20秒" },
        { label: "自己ベスト", value: "2分56秒" },
        { label: "出荷数", value: "101 / 100" },
      ]);
    });

    test("前の最短より速ければ、更新したと示す", () => {
      expect(panel(170.5, 170.6)?.[1]).toEqual({ label: "自己ベスト更新", value: "2分50秒" });
    });

    test("前の最短と同じなら、更新とは言わない", () => {
      expect(panel(170.5, 170.5)?.[1]).toEqual({ label: "自己ベスト", value: "2分50秒" });
    });

    test("同時に動く別のアプリが縮めた最短は、今回の更新とは言わない", () => {
      const facts = phasePanel(snapshotOf({ ...cleared, elapsedSeconds: 180 }), stages, {
        before: { clearCount: 2, bestTimeSeconds: 200 },
        after: { clearCount: 4, bestTimeSeconds: 150 },
      })?.facts;
      expect(facts?.[1]).toEqual({ label: "自己ベスト", value: "2分30秒" });
    });

    test("初めてのクリアは、更新とは言わない", () => {
      expect(panel(170.5)?.[1]).toEqual({ label: "自己ベスト", value: "2分50秒" });
    });
  });

  test.each([
    [0, "0分00秒"],
    [59.99, "0分59秒"],
    [605, "10分05秒"],
  ])("%d 秒のクリアタイムは「%s」", (elapsedSeconds, value) => {
    const panel = phasePanel(snapshotOf({ ...cleared, elapsedSeconds }), stages);
    expect(panel?.facts[0]?.value).toBe(value);
  });

  test("次のステージ、もう一度、ステージ選択へ進める", () => {
    const panel = phasePanel(snapshotOf({ ...cleared, stage: first }), stages);
    expect(panel?.buttons).toEqual([
      { label: "次のステージへ", action: { type: "start", stageId: "stage-2" } },
      { label: "もう一度", action: { type: "start", stageId: "stage-1" } },
      { label: "このまま限界に挑戦", action: { type: "challenge" } },
      { label: "ステージを選ぶ", action: { type: "stages" } },
    ]);
  });

  test("限界に挑戦の記録があれば、最後に添える", () => {
    const panel = phasePanel(snapshotOf(cleared), stages, undefined, {
      before: 312,
      after: 312,
    });
    expect(panel?.facts.at(-1)).toEqual({ label: "挑戦の最多出荷数", value: "312個" });
  });

  test("番号と次のステージは、同じ難易度の中で数える", () => {
    const panel = phasePanel(snapshotOf({ ...cleared, stage: hardFirst }), stages);
    expect(panel?.kicker).toBe("ステージ1 町工場（難）");
    expect(panel?.buttons[0]?.action).toEqual({ type: "start", stageId: "stage-2-hard" });
    const end = phasePanel(snapshotOf({ ...cleared, stage: hardLast }), stages);
    expect(end?.kicker).toBe("ステージ2 量産ライン（難）");
    expect(end?.buttons[0]?.label).toBe("もう一度");
  });

  test("最後のステージでは、もう一度を先頭にし、次は出さない", () => {
    const panel = phasePanel(snapshotOf({ ...cleared, stage: last }), stages);
    expect(panel?.buttons.map((button) => button.label)).toEqual([
      "もう一度",
      "このまま限界に挑戦",
      "ステージを選ぶ",
    ]);
  });
});

describe("ゲームオーバー", () => {
  const over = (kind: NodeKind, x: number) =>
    phasePanel(
      snapshotOf({
        phase: "GAMEOVER",
        stage: last,
        shippedCount: 85,
        nodes: [nodeOf({ id: "a" }), nodeOf({ id: "b", kind, x })],
        overflowedNode: "b",
      }),
      stages,
    );

  test("原因の工程と、出荷数／目標を示し、もう一度遊べる", () => {
    expect(over("PACKING", 700)).toMatchObject({
      tone: "bad",
      kicker: "ステージ2 量産ライン（易）",
      facts: [
        { label: "原因の工程", value: "梱包" },
        { label: "出荷数", value: "85 / 250" },
      ],
      buttons: [
        { label: "もう一度", action: { type: "start", stageId: "stage-2" } },
        { label: "ステージを選ぶ", action: { type: "stages" } },
      ],
    });
  });

  test("原因のノードを隠さないように、反対側に寄せる", () => {
    expect(over("PACKING", 700)?.side).toBe("left");
    expect(over("SUPPLY", 170)?.side).toBe("right");
  });
});

describe("限界に挑戦のゲームオーバー", () => {
  const over = (shippedCount: number, before?: number, after?: number) =>
    phasePanel(
      snapshotOf({
        phase: "GAMEOVER",
        challenging: true,
        stage: last,
        shippedCount,
        nodes: [nodeOf({ id: "a", kind: "SUPPLY" })],
        overflowedNode: "a",
      }),
      stages,
      undefined,
      after === undefined ? undefined : { before, after },
    );

  test("目標の代わりに、最多出荷数を示す", () => {
    expect(over(312, 450, 450)).toMatchObject({
      tone: "bad",
      kicker: "ステージ2 量産ライン（易） 限界に挑戦",
      facts: [
        { label: "原因の工程", value: "仕入れ" },
        { label: "出荷数", value: "312個" },
        { label: "最多出荷数", value: "450個" },
      ],
      buttons: [{ label: "もう一度" }, { label: "ステージを選ぶ" }],
    });
  });

  test("前の記録より増えたときだけ、更新したと示す", () => {
    const best = (...counts: Parameters<typeof over>) => over(...counts)?.facts.at(-1);
    expect(best(451, 450, 451)).toEqual({ label: "最多出荷数更新", value: "451個" });
    expect(best(450, 450, 450)?.label).toBe("最多出荷数");
    // 初めての記録
    expect(best(312, undefined, 312)).toEqual({ label: "最多出荷数", value: "312個" });
    // 同時に動く別のアプリが増やした分は、今回の更新とは言わない
    expect(best(312, 300, 500)).toEqual({ label: "最多出荷数", value: "500個" });
  });

  test("記録を読めなければ、最多出荷数を出さない", () => {
    expect(over(312)?.facts.map((fact) => fact.label)).toEqual(["原因の工程", "出荷数"]);
  });
});

describe("初回の案内", () => {
  test("指で操作する端末では、タップでの撤去を案内する", () => {
    const detail = (touch?: boolean) => guidePanel(stageOf(), touch).notes?.at(-1)?.detail;
    expect(detail(true)).toContain("線をタップ");
    expect(detail(true)).not.toContain("クリック");
    expect(detail()).toContain("右クリック");
  });

  test("接続、分岐、撤去を順に示し、閉じるボタンだけを置く", () => {
    const { title, notes, cards, buttons } = guidePanel(first);
    expect(title).toBe("遊び方");
    expect(notes?.map((note) => note.label)).toEqual(["線をつなぐ", "分岐する", "撤去する"]);
    expect(cards).toEqual([]);
    expect(buttons).toEqual([{ label: "はじめる", action: { type: "resume" } }]);
  });

  test("操作の方法を、短く書く", () => {
    for (const stage of [first, hardFirst]) {
      const details = guidePanel(stage).notes?.map((note) => note.detail) ?? [];
      expect(details[0]).toContain("ドラッグ");
      expect(details[1]).toContain("2本以上");
      expect(details[2]).toContain("右クリック");
      expect(details[2]).toContain("Shift+クリック");
      for (const detail of details) expect(detail.length).toBeLessThanOrEqual(60);
    }
  });

  test("つなぐ順番は、始めたステージの工程にする", () => {
    expect(guidePanel(first).notes?.[0]?.detail).toContain("仕入れ → 生産 → 梱包 → 出荷の順");
    expect(guidePanel(hardFirst).notes?.[0]?.detail).toContain(
      "仕入れ → 生産 → 組立 → 梱包 → 出荷の順",
    );
  });
});

test("ステージを読めなければ、もう一度読むボタンだけを置く", () => {
  const { title, cards, buttons } = openFailedPanel();
  expect(title).toBe("ステージを読み込めません");
  expect(cards).toEqual([]);
  expect(buttons).toEqual([{ label: "もう一度", action: { type: "open" } }]);
});

describe("ステージの選択", () => {
  test("番号と名前、目標を並べ、選ぶと始める", () => {
    const panel = stagePanel(stages, "EASY");
    expect(panel.title).toContain("ステージ");
    expect(panel.cards).toEqual([
      {
        label: "1 町工場",
        detail: "目標 100個",
        action: { type: "start", stageId: "stage-1" },
      },
      {
        label: "2 量産ライン",
        detail: "目標 250個",
        action: { type: "start", stageId: "stage-2" },
      },
    ]);
    expect(panel.buttons).toEqual([]);
  });

  test("プレイ中に開いたら、ゲームに戻れ、今のステージはやり直しになると示す", () => {
    const panel = stagePanel(stages, "EASY", "stage-2");
    expect(panel.buttons).toEqual([{ label: "ゲームに戻る", action: { type: "resume" } }]);
    expect(panel.cards.map((card) => card.detail)).toEqual([
      "目標 100個",
      "目標 250個（やり直す）",
    ]);
  });

  test("ノードの並び方の特徴があれば、目標の次の行に添える", () => {
    const [near, apart] = [
      stageOf({ feature: "工程の間が近い" }),
      stageOf({ id: "stage-2", targetShipped: 250, feature: "生産は上、梱包は下" }),
    ];
    expect(stagePanel([near, apart], "EASY", "stage-2").cards.map((card) => card.detail)).toEqual([
      "目標 100個\n工程の間が近い",
      "目標 250個（やり直す）\n生産は上、梱包は下",
    ]);
  });

  test("難を選ぶと、難のステージを、1から番号を付けて並べる", () => {
    expect(stagePanel(stages, "HARD").cards).toMatchObject([
      { label: "1 町工場", action: { type: "start", stageId: "stage-1-hard" } },
      { label: "2 量産ライン", action: { type: "start", stageId: "stage-2-hard" } },
    ]);
  });

  test("易と難を切り替えられ、選んでいるほうと、通る工程を示す", () => {
    expect(stagePanel(stages, "EASY").toggle).toEqual({
      label: "難易度",
      detail: "仕入れ → 生産 → 梱包 → 出荷",
      options: [
        {
          label: "易",
          reading: "易しい",
          pressed: true,
          action: { type: "difficulty", difficulty: "EASY" },
        },
        {
          label: "難",
          reading: "難しい",
          pressed: false,
          action: { type: "difficulty", difficulty: "HARD" },
        },
      ],
    });
    const hard = stagePanel(stages, "HARD").toggle;
    expect(hard?.detail).toBe("仕入れ → 生産 → 組立 → 梱包 → 出荷");
    expect(hard?.options.map((option) => option.pressed)).toEqual([false, true]);
  });

  test("プレイ中に難易度を切り替えても、ゲームに戻れる", () => {
    const panel = stagePanel(stages, "HARD", "stage-2");
    expect(panel.buttons).toEqual([{ label: "ゲームに戻る", action: { type: "resume" } }]);
    for (const card of panel.cards) expect(card.detail).not.toContain("やり直す");
  });
});
