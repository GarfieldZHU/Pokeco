import assert from 'node:assert/strict';
import test from 'node:test';
import { distanceToLineSquared, roundRoute } from '../typescript/map-lines.ts';
import type { Point } from '../typescript/map-gestures.ts';

test('route curves keep the endpoints and preserve junctions shared with other paths', () => {
  const points: Point[] = [[0, 0], [10, 0], [10, 10], [15, 10]];
  const curves = roundRoute(points, 8, new Set(['10,10']));
  assert.deepEqual(curves[0], points[0]);
  assert.deepEqual(curves.at(-1), points.at(-1));
  assert.ok(curves.some(([x, y]) => x === 10 && y === 10));
  assert.ok(curves.every(([x, y]) => x >= 0 && x <= 15 && y >= 0 && y <= 10));
  assert.ok(curves.some(([x, y]) => x < 10 && y > 0 && y < 4));
  assert.ok(curves.every(([x, y]) => x !== 10 || y !== 0));
});

test('distance to a rounded route follows its diagonal segments and caps at the endpoints', () => {
  assert.equal(distanceToLineSquared([5, 5], [3, 3], [7, 7]), 0);
  assert.ok(distanceToLineSquared([3, 7], [3, 3], [7, 7]) > 7.9);
  assert.equal(distanceToLineSquared([7, 2], [1, 2], [5, 2]), 4);
});
