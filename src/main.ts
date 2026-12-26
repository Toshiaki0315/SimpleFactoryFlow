import "./style.css";

import { listStages, startGame } from "./bridge/game";
import { BoardScreen } from "./view/screen";

const canvas = document.querySelector<HTMLCanvasElement>("#board");
if (!canvas) throw new Error("盤面の Canvas がありません");

const screen = new BoardScreen(canvas);
const [stage] = await listStages();
if (stage) {
  await startGame(stage.id, (snapshot) => {
    screen.show(snapshot);
  });
}
