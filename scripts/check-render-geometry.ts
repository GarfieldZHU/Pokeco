import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type { RenderGeometry, LabelAnchor, ScreenBox } from '../typescript/render-geometry.ts';
import type { RegionalSheet } from '../typescript/regional.ts';

const dist = new URL('../dist/', import.meta.url);
const { assets } = JSON.parse(await readFile(new URL('release.json', dist), 'utf8')) as { assets: string };
const base = new URL(assets + '/', dist);
const { jsRenderGeometry, wasmRenderGeometry, encodeRouteLines } = await import(new URL('render-geometry.js', base).href) as typeof import('../typescript/render-geometry.ts');
const { instance } = await WebAssembly.instantiate(await readFile(new URL('world.wasm', base)));
const wasm = wasmRenderGeometry(instance.exports);
assert.ok(wasm, 'Published world.wasm must expose both renderer kernels');

let seed = 1207;
function random() {
  seed = (Math.imul(1664525, seed) + 1013904223) >>> 0;
  return seed / 2 ** 32;
}
const reserved: ScreenBox[] = [{ x: 28, y: 32, width: 58, height: 19 }];
for (const width of [320, 800, 1366]) {
  for (const count of [1, 50, 350, 8]) {
    const anchors: LabelAnchor[] = Array.from({ length: count }, () => [
      random() * (width + 20) - 10, random() * 410 - 5, 20 + random() * 75,
    ]);
    assert.deepEqual(wasm.layout(anchors, reserved, [width, 400], 16), jsRenderGeometry.layout(anchors, reserved, [width, 400], 16));
  }
}
const paths: RegionalSheet['segments'] = [
  { mode: 'walk', feature: 'first', points: [[0, 0], [1, 1], [8, 3], [8, 3]] },
  { mode: 'surf', feature: 'island', points: [[1, 1], [5, 1]] },
  { mode: 'walk', feature: 'first', points: [[3, 0], [3, 4]] },
  { mode: 'bike', feature: 'bridge', points: [[3, 0], [3, 4]] },
];
const routes = encodeRouteLines(paths);
const query = (geometry: RenderGeometry, tolerance: number[], point: readonly [number, number]) => {
  const hits = new Set<string>();
  geometry.hitRoutes(routes, tolerance, point, hits);
  return [...hits];
};
assert.deepEqual(query(wasm, [0.5, 0.5, 0], [3, 1.4]), ['first', 'island']);
assert.deepEqual(query(wasm, [0.5, 0, 0], [-0.5, 0]), ['first']);
for (const limits of [[0, 0.1, 1], [0.22, 0.6, 0], [1, 1, 1]]) {
  for (let i = 0; i < 500; i++) {
    const point = [random() * 10 - 1, random() * 8 - 2] as const;
    assert.deepEqual(query(wasm, limits, point), query(jsRenderGeometry, limits, point));
  }
}
console.log('Published Wasm matches the fallback on narrow and wide label layouts and 1,500 route queries.');
