import "./style.css";

import { App } from "./app";

/** `index.html` にある部品を取り出す。 */
function part<T extends HTMLElement>(id: string, kind: new () => T): T {
  const found = document.getElementById(id);
  if (!(found instanceof kind)) throw new Error(`画面の部品 ${id} がありません`);
  return found;
}

const app = new App({
  canvas: part("board", HTMLCanvasElement),
  notice: part("notice", HTMLElement),
  menu: part("menu", HTMLButtonElement),
  remove: part("remove", HTMLButtonElement),
  dialog: part("panel", HTMLDialogElement),
  hud: {
    stage: part("stage", HTMLElement),
    date: part("date", HTMLElement),
    week: part("week", HTMLElement),
    days: part("days", HTMLElement),
    clock: part("clock", HTMLElement),
    goal: part("goal", HTMLElement),
    shipped: part("shipped", HTMLElement),
    stock: part("stock", HTMLElement),
    belt: part("belt", HTMLElement),
    lines: part("lines", HTMLElement),
    paused: part("paused", HTMLElement),
    speeds: {
      0: part("speed-0", HTMLButtonElement),
      1: part("speed-1", HTMLButtonElement),
      2: part("speed-2", HTMLButtonElement),
    },
  },
  zoom: {
    out: part("zoom-out", HTMLButtonElement),
    whole: part("zoom-all", HTMLButtonElement),
    in: part("zoom-in", HTMLButtonElement),
  },
});
await app.open();
