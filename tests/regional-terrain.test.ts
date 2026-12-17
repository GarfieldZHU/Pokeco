import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import type { Point } from '../typescript/map-gestures.ts';
import { decodeTerrain, RegionalTerrain, SURFACE_IDS, visibleTerrainChunks } from '../typescript/regional-terrain.ts';

test('SURFACE_IDS matches Rust Surface enum discriminants in exact order', async () => {
  const source = await readFile(new URL('../rust/world-core/src/edition/sheet.rs', import.meta.url), 'utf8');
  const match = source.match(/(?:pub(?:\([^)]*\))?\s+)?enum\s+Surface\s*\{([\s\S]*?)\}/);
  assert.ok(match, 'Expected Surface enum in rust/world-core/src/edition/sheet.rs');
  const toSnake = (name: string) => name.replace(/([a-z0-9])([A-Z])/g, '$1_$2').toLowerCase();
  const rustVariants = [...match[1].matchAll(/^\s*([A-Z][A-Za-z0-9]*)\s*=\s*(\d+)\s*,/gm)]
    .map(([, name, value]) => ({ id: toSnake(name), value: Number(value) }));
  assert.equal(rustVariants.length, SURFACE_IDS.length);
  for (const [index, { id, value }] of rustVariants.entries()) {
    assert.equal(value, index, `Rust Surface discriminant for ${id} must equal index ${index}`);
    assert.equal(SURFACE_IDS[index], id, `TS SURFACE_IDS[${index}] must match Rust Surface::${id}`);
  }
});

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
  assert.throws(() => decodeTerrain({ size: [1, 2], runs: [[2, 99]] }, 64, [1, 2], [0, 0]), /invalid terrain run/i);
  assert.throws(() => decodeTerrain({ size: [1, 3], runs: [[3, 1]] }, 64, [1, 2], [0, 0]), /invalid terrain tile size/i);
});

test('open sea, coastal shallows, dive water and enclosed basins stay distinct in detail tiles', () => {
  const textures = [0, 5, 6, 7, 8];
  const baseColors = [[47, 92, 113], [93, 172, 163], [35, 65, 105], [62, 130, 151], [93, 161, 176]];
  for (const [i, texture] of textures.entries()) {
    const pixel = Array.from(decodeTerrain({ size: [1, 1], runs: [[1, texture]] }, 64, [1, 1], [0, 0]));
    const variation = baseColors[i][0] - pixel[0];
    assert.ok(variation >= 0 && variation <= 7);
    assert.deepEqual(pixel, [...baseColors[i].map(channel => channel - variation), 255]);
  }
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

test('close releases decoded ready canvases and clears the tile cache', async t => {
  const canvases: Array<{ width: number; height: number }> = [];
  const originalDocument = globalThis.document;
  (globalThis as { document?: unknown }).document = {
    createElement(tag: string) {
      assert.equal(tag, 'canvas');
      const canvas = {
        width: 0,
        height: 0,
        getContext() {
          return {
            createImageData(width: number, height: number) {
              return { data: new Uint8ClampedArray(width * height * 4) };
            },
            putImageData() {},
          };
        },
      };
      canvases.push(canvas);
      return canvas;
    },
  };
  t.after(() => { (globalThis as { document?: unknown }).document = originalDocument; });
  t.mock.method(globalThis, 'fetch', async () => new Response(JSON.stringify({ size: [64, 64], runs: [[64 * 64, 1]] }), { status: 200 }));

  let draws = 0;
  const painter = new RegionalTerrain([64, 64], 64, './regions/hgss/', () => { draws++; }, error => { throw error; });
  const ctx = { drawImage() {} } as unknown as CanvasRenderingContext2D;
  painter.paint(ctx, [0, 0], [256, 256], 0.25, 16);
  await new Promise(resolve => setTimeout(resolve, 20));
  assert.equal(draws, 1);
  assert.equal(canvases.length, 1);
  assert.equal(canvases[0].width, 64);

  painter.close();
  assert.equal(canvases[0].width, 0);
  assert.equal(canvases[0].height, 0);
});
