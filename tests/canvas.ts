/** テストで使う、呼び出しを記録するだけの Canvas。 */

/** 描いたときに効いていた設定。 */
interface Style {
  readonly fillStyle: string;
  readonly strokeStyle: string;
  readonly globalAlpha: number;
  readonly lineWidth: number;
  readonly lineDash: readonly number[];
}

export interface Call {
  readonly name: string;
  readonly args: readonly unknown[];
  readonly style: Style;
}

const INITIAL: Style = {
  fillStyle: "#000000",
  strokeStyle: "#000000",
  globalAlpha: 1,
  lineWidth: 1,
  lineDash: [],
};

/** 描画の命令と、そのときの設定を記録する。 */
export function fakeContext(): { context: CanvasRenderingContext2D; calls: Call[] } {
  const calls: Call[] = [];
  const saved: Style[] = [];
  let style = INITIAL;
  const context = new Proxy(
    {},
    {
      get: (_, name: string) =>
        name in style
          ? style[name as keyof Style]
          : (...args: unknown[]) => {
              if (name === "save") saved.push(style);
              if (name === "restore") style = saved.pop() ?? INITIAL;
              if (name === "setLineDash") style = { ...style, lineDash: args[0] as number[] };
              calls.push({ name, args, style });
              return name === "measureText" ? { width: 40 } : undefined;
            },
      set: (_, name: string, value: unknown) => {
        style = { ...style, [name]: value };
        return true;
      },
    },
  );
  return { context: context as CanvasRenderingContext2D, calls };
}

/** 表示の大きさが決まった Canvas。画素数を変えた回数と、ポインタの捕捉を数える。 */
export class FakeCanvas extends EventTarget {
  readonly calls: Call[];
  readonly pixels = { width: 300, height: 150 };
  readonly captured: number[] = [];
  resized = 0;
  readonly #context: CanvasRenderingContext2D;

  constructor(
    public clientWidth: number,
    public clientHeight: number,
  ) {
    super();
    const { context, calls } = fakeContext();
    this.#context = context;
    this.calls = calls;
  }

  get width(): number {
    return this.pixels.width;
  }

  set width(width: number) {
    this.resized += 1;
    this.pixels.width = width;
  }

  get height(): number {
    return this.pixels.height;
  }

  set height(height: number) {
    this.pixels.height = height;
  }

  getContext(): CanvasRenderingContext2D {
    return this.#context;
  }

  setPointerCapture(pointerId: number): void {
    this.captured.push(pointerId);
  }
}

export function fakeCanvas(clientWidth: number, clientHeight: number) {
  const canvas = new FakeCanvas(clientWidth, clientHeight);
  return { canvas, element: canvas as unknown as HTMLCanvasElement, calls: canvas.calls };
}
