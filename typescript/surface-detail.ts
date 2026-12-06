import type { Bounds, Point, SurfaceDetail } from './atlas-types.js';

export type DetailAxis = readonly (readonly [number, number])[];
export type SurfacePatch = SurfaceDetail & {
  sceneId: string;
  x: DetailAxis;
  y: DetailAxis;
  /** Places verified against the edition sheet. This detail uses the sheet's own geometry. */
  sheetAnchors?: Readonly<Record<string, Point>>;
};

function interpolate(value: number, knots: DetailAxis): number {
  for (let i = 1; i < knots.length; i++) {
    const [end, target] = knots[i];
    if (value > end && i < knots.length - 1) continue;
    const [start, origin] = knots[i - 1];
    return origin + (value - start) / (end - start) * (target - origin);
  }
  return value;
}

export function projectSurfacePatch(patch: SurfacePatch, [x, y]: Point): Point {
  const [left, top, right, bottom] = patch.bounds;
  return [left + (right - left) * interpolate(x, patch.x), top + (bottom - top) * interpolate(y, patch.y)];
}

export function surfacePatchOpacity([left, top, right, bottom]: Bounds, [width, height]: Point, zoom: number): number {
  const fraction = Math.max((right - left) * zoom / width, (bottom - top) * zoom / height);
  const t = Math.max(0, Math.min(1, (fraction - 0.35) / 0.40));
  return t * t * (3 - 2 * t);
}
