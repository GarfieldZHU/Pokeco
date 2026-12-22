import type { Point } from './atlas-types.js';
import type { ScreenBox } from './render-geometry.js';

export type HitPlace = { key: string; point: Point; record: { kind: string } };
export type PlaceHit<T> = { place?: T; distance: number };

export function containsPoint(bounds: ScreenBox | undefined, [x, y]: Point): boolean {
  return Boolean(bounds && x >= bounds.x && y >= bounds.y
    && x <= bounds.x + bounds.width && y <= bounds.y + bounds.height);
}

export function isTown(place: HitPlace): boolean {
  return place.record.kind === 'town' || place.record.kind === 'city';
}

export function nearestPlace<T extends HitPlace>(places: readonly T[], [x, y]: Point, radius: number,
  best: PlaceHit<T>, visible: (place: T) => boolean, townsClickable: boolean,
  townsOnly: boolean, selected: string | undefined, viewportBounds?: readonly [number, number, number, number]): PlaceHit<T> {
  let { distance: closest, place: nearest } = best;
  for (const place of places) {
    const [px, py] = place.point;
    const dx = px - x;
    const dy = py - y;
    if (Math.abs(dx) >= radius || Math.abs(dy) >= radius) continue;
    if (viewportBounds && (px < viewportBounds[0] || py < viewportBounds[1]
      || px > viewportBounds[2] || py > viewportBounds[3])) continue;
    const distance = dx * dx + dy * dy;
    const town = isTown(place);
    if (distance >= closest || !townsClickable && town || townsOnly && !town && place.key !== selected || !visible(place)) continue;
    closest = distance;
    nearest = place;
  }
  return { place: nearest, distance: closest };
}
