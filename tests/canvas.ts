/** テストで使う、呼び出しを記録するだけの Canvas。 */

/** 描いたときに効いていた設定。 */
interface Style {
  readonly fillStyle: string;
  readonly strokeStyle: string;
  readonly globalAlpha: number;
  readonly lineWidth: number;
  readonly lineDash: readonly number[];
  readonly lineDashOffset: number;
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
  lineDashOffset: 0,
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

/** 円を、たどった点に直すときの数。 */
const CIRCLE_POINTS = 24;

/** たどった点を、移動・拡大・回転を計算に入れて返す。線の太さは含めない。 */
export function tracedPoints(calls: readonly Call[]): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  const saved: number[][] = [];
  // Canvas と同じ並びの変換行列
  let matrix = [1, 0, 0, 1, 0, 0];
  const at = (x: number, y: number) => {
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = matrix;
    return { x: a * x + c * y + e, y: b * x + d * y + f };
  };
  const transform = (p: number, q: number, r: number, s: number) => {
    const [a = 1, b = 0, c = 0, d = 1, e = 0, f = 0] = matrix;
    matrix = [a * p + c * q, b * p + d * q, a * r + c * s, b * r + d * s, e, f];
  };
  for (const { name, args } of calls) {
    const [x = 0, y = 0, width = 0, height = 0] = args as number[];
    if (name === "save") saved.push(matrix);
    if (name === "restore") matrix = saved.pop() ?? matrix;
    if (name === "translate") matrix = [...matrix.slice(0, 4), at(x, y).x, at(x, y).y];
    if (name === "scale") transform(x, 0, 0, y);
    if (name === "rotate") transform(Math.cos(x), Math.sin(x), -Math.sin(x), Math.cos(x));
    if (name === "moveTo" || name === "lineTo") points.push(at(x, y));
    if (/^(fill|stroke|round)?rect$/i.test(name)) {
      points.push(at(x, y), at(x + width, y), at(x + width, y + height), at(x, y + height));
    }
    if (name === "arc") {
      for (let i = 0; i < CIRCLE_POINTS; i += 1) {
        const angle = (i / CIRCLE_POINTS) * Math.PI * 2;
        points.push(at(x + Math.cos(angle) * width, y + Math.sin(angle) * width));
      }
    }
  }
  return points;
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

  /** 上の帯の下に置いたことにする。 */
  getBoundingClientRect(): { left: number; top: number } {
    return { left: 0, top: 76 };
  }

  setPointerCapture(pointerId: number): void {
    this.captured.push(pointerId);
  }
}

export function fakeCanvas(clientWidth: number, clientHeight: number) {
  const canvas = new FakeCanvas(clientWidth, clientHeight);
  return { canvas, element: canvas as unknown as HTMLCanvasElement, calls: canvas.calls };
}
