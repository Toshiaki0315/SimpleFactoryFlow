import type { Snapshot } from "../generated/Snapshot";
import type { Speed } from "../generated/Speed";
import { NODE_RADIUS, type Point } from "./board";
import type { EffectShapes } from "./scene";
import { Trucks } from "./trucks";

/** 手応えを見せる長さ（実時間の秒）。 */
const EFFECT_SECONDS = 1;

/** 出荷の「+1」を置く、ノードの中心からのずれ。右には、集荷のトラックが来るため、その上に置く。 */
const SHIPPED_OFFSET: Point = { x: NODE_RADIUS + 24, y: -16 };

interface Shown {
  readonly at: Point;
  /** 見せ始めてからの時間（秒）。 */
  age: number;
}

/**
 * 操作の手応えの表示。
 *
 * 何が起きたかは Rust 側が数えていて、ここでは、前に見た状態から増えた分を短い間だけ見せる。
 */
export class Effects {
  /** 浮かべる文。同じノードの分は1つにする。 */
  readonly #floats = new Map<string, Shown & { readonly text: string }>();
  /** 広げる輪。ノードごとに1つにする。 */
  readonly #pulses = new Map<string, Shown>();
  readonly #trucks = new Trucks();
  /** 前に見た状態。 */
  #before: Snapshot | undefined;

  /** 今見せているもの。 */
  get shapes(): EffectShapes {
    return {
      floats: [...this.#floats.values()].map(({ at, text, age }) => ({
        ...at,
        text,
        progress: age / EFFECT_SECONDS,
      })),
      pulses: [...this.#pulses.values()].map(({ at, age }) => ({
        ...at,
        progress: age / EFFECT_SECONDS,
      })),
      trucks: this.#trucks.shapes,
    };
  }

  /** 今の状態を前に見たものと比べ、起きたことを見せ始める。 */
  push(snapshot: Snapshot): void {
    this.#trucks.push(snapshot);
    const before = this.#before;
    this.#before = snapshot;
    if (!before) return;

    const nodes = new Map(before.nodes.map((node) => [node.id, node]));
    for (const { id, x, y, shipped, relieved } of snapshot.nodes) {
      const old = nodes.get(id);
      if (!old) continue;
      if (shipped > old.shipped) {
        const text = `+${(shipped - old.shipped).toString()}`;
        const at = { x: x + SHIPPED_OFFSET.x, y: y + SHIPPED_OFFSET.y };
        this.#floats.set(`node ${id}`, { at, text, age: 0 });
      }
      if (relieved > old.relieved) this.#pulses.set(id, { at: { x, y }, age: 0 });
    }

    const left = new Set(snapshot.lines.map(({ id }) => id));
    for (const { id, from, to, refund } of before.lines) {
      const [start, end] = [nodes.get(from), nodes.get(to)];
      if (left.has(id) || !start || !end) continue;
      const at = { x: (start.x + end.x) / 2, y: (start.y + end.y) / 2 };
      this.#floats.set(`line ${id.toString()}`, { at, text: `残量 +${refund.toString()}`, age: 0 });
    }
  }

  /** 表示を実時間で `seconds` 秒だけ進め、見せ終えたものを消す。トラックだけは、再生速度に合わせる。 */
  advance(seconds: number, speed: Speed = 1): void {
    this.#trucks.advance(seconds, speed);
    for (const shown of [this.#floats, this.#pulses]) {
      for (const [key, effect] of shown) {
        effect.age += seconds;
        if (effect.age >= EFFECT_SECONDS) shown.delete(key);
      }
    }
  }
}
