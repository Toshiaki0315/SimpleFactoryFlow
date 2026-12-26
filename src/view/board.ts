export interface Size {
  readonly width: number;
  readonly height: number;
}

/** 盤面を画面に収めるための倍率と、左上の余白。 */
export interface BoardFit {
  readonly scale: number;
  readonly offsetX: number;
  readonly offsetY: number;
}

/** 盤面の縦横比を保ったまま画面に収め、中央に置く。 */
export function fitBoard(view: Size, board: Size): BoardFit {
  const scale = Math.min(view.width / board.width, view.height / board.height);
  return {
    scale,
    offsetX: (view.width - board.width * scale) / 2,
    offsetY: (view.height - board.height * scale) / 2,
  };
}
