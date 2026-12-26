/** テストで使う、画面の部品の代わり。組み立てた内容と、開いているかだけを持つ。 */
export class FakeElement extends EventTarget {
  children: FakeElement[] = [];
  className = "";
  id = "";
  tabIndex = 0;
  type = "";
  open = false;
  hidden = false;
  /** 文字を書いた回数。 */
  writes = 0;
  /** モーダルとして開いた回数。 */
  shown = 0;
  readonly dataset: Record<string, string | undefined> = {};
  readonly attributes = new Map<string, string>();
  #text = "";

  constructor(readonly tagName = "div") {
    super();
  }

  /** 中の部品も含めた文字。 */
  get textContent(): string {
    return [this.#text, ...this.children.map((child) => child.textContent)].join("");
  }

  set textContent(text: string) {
    this.writes += 1;
    this.children = [];
    this.#text = text;
  }

  append(...children: FakeElement[]): void {
    this.children.push(...children);
  }

  replaceChildren(...children: FakeElement[]): void {
    this.#text = "";
    this.children = children;
  }

  setAttribute(name: string, value: string): void {
    this.attributes.set(name, value);
  }

  showModal(): void {
    if (this.open) throw new Error("すでに開いています");
    this.open = true;
    this.shown += 1;
  }

  close(): void {
    this.open = false;
  }

  focus(): void {
    focused.push(this);
  }

  click(): void {
    this.dispatchEvent(new Event("click"));
  }

  /** 中にある、種類が一致する部品。 */
  all(tagName: string): FakeElement[] {
    return this.children.flatMap((child) => [
      ...(child.tagName === tagName ? [child] : []),
      ...child.all(tagName),
    ]);
  }

  /** その文字で始まるボタンを押す。 */
  press(label: string): void {
    const button = this.all("button").find((child) => child.textContent.startsWith(label));
    if (!button) throw new Error(`「${label}」のボタンがありません`);
    button.click();
  }
}

/** 焦点を当てた部品を、順に記録する。 */
const focused: FakeElement[] = [];

/** 最後に焦点を当てた部品。 */
export function focusedElement(): FakeElement | undefined {
  return focused.at(-1);
}

/** `document` の代わり。画面が見えているかも変えられる。 */
export class FakeDocument extends EventTarget {
  hidden = false;

  createElement(tagName: string): FakeElement {
    return new FakeElement(tagName);
  }

  /** 画面が見えなくなったか、見えるようになった。 */
  turn(hidden: boolean): void {
    this.hidden = hidden;
    this.dispatchEvent(new Event("visibilitychange"));
  }
}
