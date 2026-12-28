import type { Action, Choice, PanelContent } from "./contents";

const TITLE_ID = "panel-title";

/** 選択や結果を出すダイアログ。選ぶまで、盤面や HUD を操作できなくする。 */
export class Panel {
  readonly #dialog: HTMLDialogElement;
  readonly #notice: HTMLElement;
  readonly #act: (action: Action) => void;
  #content: PanelContent | undefined;
  /** 切り替えるボタンのうち、選んでいるもの。 */
  #pressed: HTMLButtonElement | undefined;

  /**
   * 押したボタンの動作を `act` で伝える。
   *
   * 開いている間は外側が暗くなり、読み上げもされないため、お知らせの `notice` を中に移す。
   */
  constructor(dialog: HTMLDialogElement, notice: HTMLElement, act: (action: Action) => void) {
    this.#dialog = dialog;
    this.#notice = notice;
    this.#act = act;
    // Esc で閉じると、次に何をするかを選べなくなる
    dialog.addEventListener("cancel", (event) => {
      event.preventDefault();
      const resume = this.#content?.buttons.find(({ action }) => action.type === "resume");
      if (resume) act(resume.action);
    });
  }

  get open(): boolean {
    return this.#dialog.open;
  }

  /** 内容を出す。開いていれば差し替える。 */
  show(content: PanelContent): void {
    this.#content = content;
    const title = element("h2", "title", content.title);
    title.id = TITLE_ID;
    title.tabIndex = -1;
    const dialog = this.#dialog;
    dialog.dataset.tone = content.tone;
    dialog.dataset.side = content.side ?? "center";
    dialog.setAttribute("aria-labelledby", TITLE_ID);
    dialog.replaceChildren(
      element("p", "kicker", content.kicker),
      title,
      facts(content),
      ...notes(content),
      ...this.#toggle(content),
      this.#choices("cards", content.cards),
      this.#choices("buttons", content.buttons),
      this.#notice,
    );
    if (!dialog.open) dialog.showModal();
    // 最初のボタンに焦点があると、直前まで押していた Space で選んでしまう
    title.focus();
  }

  /** 閉じたときと同じ内容で開き直す。 */
  reopen(): void {
    if (this.#content) this.show(this.#content);
  }

  hide(): void {
    if (!this.open) return;
    this.#dialog.close();
    this.#dialog.after(this.#notice);
  }

  #toggle({ toggle }: PanelContent): HTMLElement[] {
    this.#pressed = undefined;
    if (!toggle) return [];
    const group = element("div", "options");
    group.setAttribute("role", "group");
    group.setAttribute("aria-label", toggle.label);
    group.append(
      ...toggle.options.map(({ label, reading, pressed, action }) => {
        const button = element("button", "", label);
        button.type = "button";
        button.setAttribute("aria-label", reading);
        button.setAttribute("aria-pressed", String(pressed));
        if (pressed) this.#pressed = button;
        button.addEventListener("click", () => {
          this.#act(action);
          // 内容を差し替えると、押したボタンがなくなり、焦点が見出しに移っている
          this.#pressed?.focus();
        });
        return button;
      }),
    );
    const row = element("div", "toggle");
    row.append(group, element("p", "", toggle.detail));
    return [row];
  }

  #choices(className: string, choices: readonly Choice[]): HTMLElement {
    const group = element("div", className);
    group.append(
      ...choices.map(({ label, detail, action }) => {
        const button = element("button", "");
        button.type = "button";
        button.append(element("strong", "", label));
        if (detail !== undefined) {
          button.append(element("span", "", detail));
          // そのままでは、名前と説明が続けて読み上げられる
          button.setAttribute("aria-label", [label, ...detail.split("\n")].join("、"));
        }
        button.addEventListener("click", () => {
          this.#act(action);
        });
        return button;
      }),
    );
    return group;
  }
}

function facts(content: PanelContent): HTMLElement {
  const list = element("dl", "facts");
  list.append(
    ...content.facts.map(({ label, value }) => {
      const pair = element("div", "");
      pair.append(element("dt", "", label), element("dd", "", value));
      return pair;
    }),
  );
  return list;
}

function notes(content: PanelContent): HTMLElement[] {
  if (!content.notes) return [];
  const list = element("ol", "notes");
  // Safari は、印を消した一覧を一覧として読み上げない
  list.setAttribute("role", "list");
  list.append(
    ...content.notes.map(({ label, detail }) => {
      const item = element("li", "");
      item.append(element("strong", "", label), element("span", "", detail));
      return item;
    }),
  );
  return [list];
}

function element<K extends keyof HTMLElementTagNameMap>(
  tagName: K,
  className: string,
  text = "",
): HTMLElementTagNameMap[K] {
  const created = document.createElement(tagName);
  created.className = className;
  created.textContent = text;
  return created;
}
