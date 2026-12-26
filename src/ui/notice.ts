/** お知らせを出しておく時間（ミリ秒）。 */
const SHOWN_MS = 3000;

/** 短いお知らせを、しばらくの間だけ出す。 */
export class Notice {
  readonly #element: HTMLElement;
  #timer: ReturnType<typeof setTimeout> | undefined;

  constructor(element: HTMLElement) {
    this.#element = element;
  }

  /** お知らせを出す。前のお知らせが残っていれば置き換える。 */
  show(message: string): void {
    clearTimeout(this.#timer);
    this.#element.textContent = message;
    this.#timer = setTimeout(() => {
      this.#element.textContent = "";
    }, SHOWN_MS);
  }
}
