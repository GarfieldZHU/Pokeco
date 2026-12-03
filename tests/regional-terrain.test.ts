import assert from 'node:assert/strict';
import test from 'node:test';
import type { Point } from '../typescript/map-gestures.ts';
import { decodeTerrain, RegionalTerrain, visibleTerrainChunks } from '../typescript/regional-terrain.ts';

test('visible chunks cover the viewport across seams and clip to the sheet bounds', () => {
  const size: Point = [130, 129];
  assert.deepEqual(visibleTerrainChunks(size, 64, [0, 0], [256, 256], 4), [[0, 0]]);
  assert.deepEqual(visibleTerrainChunks(size, 64, [-252, -252], [256, 256], 4), [[0, 0], [1, 0], [0, 1], [1, 1]]);
  assert.deepEqual(visibleTerrainChunks(size, 64, [-512, -512], [256, 256], 4), [[2, 2]]);
  assert.deepEqual(visibleTerrainChunks(size, 64, [800, 0], [256, 256], 4), []);
});

test('terrain runs decode with world coordinates and reject corrupt data', () => {
  const first = decodeTerrain({ size: [1, 2], runs: [[2, 1]] }, 64, [1, 2], [64, 0]);
  const second = decodeTerrain({ size: [2, 2], runs: [[4, 1]] }, 64, [2, 2], [63, 0]);
  assert.deepEqual(first.slice(0, 4), second.slice(4, 8));
  assert.deepEqual(first.slice(4, 8), second.slice(12, 16));
  assert.equal(first[3], 255);
  assert.throws(() => decodeTerrain({ size: [1, 2], runs: [[3, 1]] }, 64, [1, 2], [0, 0]), /invalid terrain run/i);
  assert.throws(() => decodeTerrain({ size: [1, 2], runs: [[1, 1]] }, 64, [1, 2], [0, 0]), /incomplete/i);
  assert.throws(() => decodeTerrain({ size: [1, 2], runs: [[2, 5]] }, 64, [1, 2], [0, 0]), /invalid terrain run/i);
  assert.throws(() => decodeTerrain({ size: [1, 3], runs: [[3, 1]] }, 64, [1, 2], [0, 0]), /invalid terrain tile size/i);
});

test('panning aborts tiles from the old viewport and closing aborts the new request', t => {
  const requests: Array<{ url: string; signal: AbortSignal }> = [];
  t.mock.method(globalThis, 'fetch', (url: string, { signal }: { signal: AbortSignal }) => {
    requests.push({ url, signal });
    return new Promise(resolve => signal.addEventListener('abort', () => {
      resolve(new Response(null, { status: 499 }));
    }, { once: true }));
  });
  const painter = new RegionalTerrain([768, 512], 64, './regions/hgss/', assert.fail);
  const ctx = {} as CanvasRenderingContext2D;
  painter.paint(ctx, [0, 0], [768, 768], 0.25, 16);
  assert.equal(requests.length, 4);
  assert.ok(requests.every(request => !request.signal.aborted));
  painter.paint(ctx, [-2560, -1536], [256, 256], 0.25, 16);
  assert.ok(requests.slice(0, 4).every(request => request.signal.aborted));
  assert.equal(requests[4].url, './regions/hgss/10-6.json');
  assert.equal(requests[4].signal.aborted, false);
  painter.close();
  assert.ok(requests.every(request => request.signal.aborted));
});
