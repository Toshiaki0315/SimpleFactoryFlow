import "./style.css";

import { App } from "./app";
import { listStages } from "./bridge/game";

const canvas = document.querySelector<HTMLCanvasElement>("#board");
const notice = document.querySelector<HTMLElement>("#notice");
if (!canvas || !notice) throw new Error("画面の部品がありません");

const app = new App(canvas, notice);
const [stage] = await listStages();
if (stage) await app.start(stage.id);
