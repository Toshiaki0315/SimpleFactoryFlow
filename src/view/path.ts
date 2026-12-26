/** Canvas に形をたどる、小さな部品。 */

/** 形の頂点。中心を原点とした位置で表す。 */
export type Dot = readonly [x: number, y: number];

export function circle(
  context: CanvasRenderingContext2D,
  x: number,
  y: number,
  radius: number,
): void {
  context.beginPath();
  context.arc(x, y, radius, 0, Math.PI * 2);
}

/** 頂点を順に結ぶ。 */
export function polyline(context: CanvasRenderingContext2D, dots: readonly Dot[]): void {
  context.beginPath();
  for (const [x, y] of dots) context.lineTo(x, y);
}

/** 頂点を順に結び、最初の頂点へ戻る。 */
export function polygon(context: CanvasRenderingContext2D, dots: readonly Dot[]): void {
  polyline(context, dots);
  context.closePath();
}
