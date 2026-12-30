/** ノードの中心から縁までの長さ（盤面の px）。 */
export const NODE_RADIUS = 21;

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

export interface Point {
  readonly x: number;
  readonly y: number;
}

/** 画面の左上から測った位置を、盤面の座標に直す。 */
export function toBoard(fit: BoardFit, point: Point): Point {
  return { x: (point.x - fit.offsetX) / fit.scale, y: (point.y - fit.offsetY) / fit.scale };
}

/** 盤面の座標を、画面の左上から測った位置に直す。 */
export function toScreen(fit: BoardFit, point: Point): Point {
  return { x: point.x * fit.scale + fit.offsetX, y: point.y * fit.scale + fit.offsetY };
}

/** 表示の大きさから、Canvas に必要な画素数を求める。`ratio` は画素の密度（Retina は 2）。 */
export function pixelSize(view: Size, ratio: number): Size {
  return { width: Math.round(view.width * ratio), height: Math.round(view.height * ratio) };
}
