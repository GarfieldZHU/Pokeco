import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { caveFace, distanceToLineSquared, roundRoute } from '../typescript/map-lines.ts';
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

test('cave mouths follow the sloping rock edge regardless of winding and reject detached sites', () => {
  const polygon: Point[] = [[0, 0], [10, 0], [10, 10]];
  for (const ring of [polygon, polygon.toReversed()]) {
    const layers = [{ terrain: 'cliff', polygon: ring }];
    const face = caveFace(layers, 1, [4, 6], 2.5)!;
    assert.ok(Math.abs(face.offset[0] - 1) < 1e-6 && Math.abs(face.offset[1] + 1) < 1e-6);
    assert.ok(Math.cos(face.angle - Math.PI / 4) > .999);
    assert.equal(caveFace(layers, 1, [20, 20], 2.5), undefined);
    assert.equal(caveFace([{ terrain: 'land', polygon: ring }], 1, [4, 6], 2.5), undefined);
  }
});

test('all six HGSS entrances meet nearby rock and face the approaching route', () => {
  const read = (file: string) => JSON.parse(readFileSync(new URL('../data/world/' + file, import.meta.url), 'utf8'));
  const { nodes, layers } = read('regional-layouts/hgss.json');
  const radius = read('terrain-style.json').maps['sheet:hgss'].contour;
  for (const [key, slope] of [
    ['route-3-east-junction', .41], ['route-4-west-junction', -.92],
    ['mt-moon/square-northeast-mouth', .1], ['mt-moon/square-southeast-mouth', .1],
    ['seafoam-islands/east', 0], ['seafoam-islands/west', 0],
  ] as const) {
    const [x, y] = nodes['kanto/' + key];
    const face = caveFace(layers, radius, [x + .5, y + .5], 2.5);
    assert.ok(face, key);
    assert.ok(Math.cos(face.angle - slope) > .995, key);
    const [dx, dy] = face.offset;
    assert.ok(Math.hypot(dx, dy) < 2.25 && dx * Math.sin(face.angle) - dy * Math.cos(face.angle) > 0, key);
  }
});

test('Tohjo cave stamps rest on the exposed rock shelves above the Route 27 bay', () => {
  const read = (file: string) => JSON.parse(readFileSync(new URL('../data/world/' + file, import.meta.url), 'utf8'));
  const { nodes, layers } = read('regional-layouts/hgss.json');
  const radius = read('terrain-style.json').maps['sheet:hgss'].contour;
  for (const side of ['west', 'east']) {
    const [x, y] = nodes['kanto/tohjo-falls/' + side];
    const face = caveFace(layers, radius, [x + .5, y + .5], 2.5);
    assert.ok(face && Math.cos(face.angle) > .95);
    assert.ok(Math.abs(face.offset[0]) < .5 && face.offset[1] < 0 && face.offset[1] >= -1);
  }
});
