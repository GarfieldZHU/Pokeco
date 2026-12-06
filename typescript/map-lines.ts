import type { Point } from './map-gestures.js';

function toward(vertex: Point, neighbor: Point, distance: number, length: number): Point {
  return length ? [
    vertex[0] + (neighbor[0] - vertex[0]) * distance / length,
    vertex[1] + (neighbor[1] - vertex[1]) * distance / length,
  ] : vertex;
}

function corner(before: Point, vertex: Point, after: Point, radius: number): [Point, Point] {
  const incoming = Math.hypot(before[0] - vertex[0], before[1] - vertex[1]);
  const outgoing = Math.hypot(after[0] - vertex[0], after[1] - vertex[1]);
  const distance = Math.min(radius, incoming * 0.34, outgoing * 0.34);
  return [toward(vertex, before, distance, incoming), toward(vertex, after, distance, outgoing)];
}

export function traceContour(path: Path2D, polygon: readonly Point[], radius: number): void {
  for (const [i, [enter, vertex, exit]] of contourCorners(polygon, radius).entries()) {
    if (i === 0) path.moveTo(...enter);
    else path.lineTo(...enter);
    path.quadraticCurveTo(...vertex, ...exit);
  }
  path.closePath();
}

export function contourCorners(polygon: readonly Point[], radius: number): readonly (readonly [Point, Point, Point])[] {
  return polygon.map((vertex, index) => {
    const [enter, exit] = corner(polygon.at(index - 1)!, vertex, polygon[(index + 1) % polygon.length], radius);
    return [enter, vertex, exit];
  });
}

export function roundRoute(points: readonly Point[], radius: number, anchors?: ReadonlySet<string>): readonly Point[] {
  if (points.length < 3 || radius <= 0) return points;
  const rounded: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const vertex = points[i];
    if (anchors?.has(vertex.join(','))) {
      rounded.push(vertex);
      continue;
    }
    const [enter, exit] = corner(points[i - 1], vertex, points[i + 1], radius);
    rounded.push(enter);
    for (let step = 1; step <= 6; step++) {
      const t = step / 6;
      const s = 1 - t;
      rounded.push([
        s * s * enter[0] + 2 * s * t * vertex[0] + t * t * exit[0],
        s * s * enter[1] + 2 * s * t * vertex[1] + t * t * exit[1],
      ]);
    }
  }
  rounded.push(points.at(-1)!);
  return rounded;
}

export function traceLine(path: Path2D, [first, ...rest]: readonly Point[]): void {
  if (!first) return;
  path.moveTo(...first);
  for (const point of rest) path.lineTo(...point);
}

export function distanceToLineSquared([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const span = dx * dx + dy * dy;
  const t = span ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / span)) : 0;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
}
