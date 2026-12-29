import type { GestureCamera, Point } from './map-gestures.js';

export function cameraFit(viewport: Point, size: Point): number {
  return Math.min(viewport[0] / size[0], viewport[1] / size[1]);
}

export function projectPoint([x, y]: Point, focus: Point, viewport: Point, pixelsPerUnit: number): Point {
  return [(x - focus[0]) * pixelsPerUnit + viewport[0] / 2, (y - focus[1]) * pixelsPerUnit + viewport[1] / 2];
}

export function unprojectPoint([x, y]: Point, focus: Point, viewport: Point, pixelsPerUnit: number): Point {
  return [focus[0] + (x - viewport[0] / 2) / pixelsPerUnit, focus[1] + (y - viewport[1] / 2) / pixelsPerUnit];
}

export function constrainCamera({ focus, scale: requested }: GestureCamera, [width, height]: Point,
  viewport: Point, fit: number, maxScale: number): GestureCamera {
  const scale = Math.min(maxScale, Math.max(1, requested));
  const zoom = fit * scale;
  const limitX = Math.max(width * 0.08, (width - viewport[0] / zoom) / 2 + width * 0.06);
  const limitY = Math.max(height * 0.08, (height - viewport[1] / zoom) / 2 + height * 0.06);
  return {
    focus: [
      Math.min(width / 2 + limitX, Math.max(width / 2 - limitX, focus[0])),
      Math.min(height / 2 + limitY, Math.max(height / 2 - limitY, focus[1])),
    ],
    scale,
  };
}
