import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, type Page } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';
import type { MapController } from '../typescript/atlas-controller.ts';
import type { Point } from '../typescript/atlas-types.ts';

type SheetDiagnostics = ReturnType<MapController['renderer']['diagnostics']>['worldSheets'][number];
type Sheet = SheetDiagnostics & { texture: NonNullable<SheetDiagnostics['texture']> };
declare global {
  interface Window {
    pokecoTestMap?: () => MapController | undefined;
    pilotSheet: Sheet;
    pilotDraws: string[];
    pilotCancelled?: AbortSignal[];
  }
}
const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = 'http://127.0.0.1:' + address.port + '/';
const output = process.argv[2];
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });

async function open(width: number, optIn: boolean, failure?: 'manifest' | '32' | '16-and-32' | 'one', sheetId = 'hgss') {
  const page = await browser.newPage({ viewport: { width, height: width < 760 ? 800 : 920 },
    deviceScaleFactor: width < 760 ? 2 : 1, hasTouch: width < 760, reducedMotion: 'reduce' });
  const paths: string[] = [];
  const errors: string[] = [];
  const transfers: Promise<number>[] = [];
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    const path = new URL(response.url()).pathname.split('/terrain/' + sheetId + '/')[1];
    if (!path) return;
    paths.push(path);
    if (path.startsWith('closeup/') && response.ok()) transfers.push(response.body().then(bytes => bytes.length));
  });
  if (failure) await page.route('**/terrain/' + sheetId + '/closeup/**', route => {
    const path = new URL(route.request().url()).pathname;
    const missing = failure === 'manifest' ? path.endsWith('/manifest.json') :
      failure === 'one' ? path.endsWith('/32/10240-10752.webp') :
      path.includes('/32/') || (failure === '16-and-32' && path.includes('/16/'));
    return missing ? route.fulfill({ status: 404 }) : route.continue();
  });
  await page.goto(base + '?lang=zh' + (optIn ? '&closeup=1' : '') + '#map', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(() => !!window.pokecoTestMap?.());
  await page.evaluate(id => {
    const w = window;
    const sheet = w.pokecoTestMap!()!.renderer.diagnostics().worldSheets.find(item => item.id === id)!;
    w.pilotSheet = { ...sheet, texture: sheet.texture! };
    w.pilotDraws = [];
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function(source: CanvasImageSource, ...args: number[]) {
      if (this.canvas.id === 'atlas-canvas' && source instanceof ImageBitmap) {
        for (const [key, image] of w.pilotSheet.texture.cache) if (source === image) w.pilotDraws.push(key);
      }
      // Browser overloads are preserved by applying the original argument list.
      Reflect.apply(draw, this, [source, ...args]);
    };
  }, sheetId);
  await terrainFrame(page);
  assert.deepEqual(paths, ['preview.webp']);
  return { page, paths, errors, transfers };
}
async function camera(page: Page, x: number, y: number, density?: number) {
  await page.evaluate(([x, y, target]) => {
    const w = window;
    const map = w.pokecoTestMap!()!;
    const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
    const c = w.pilotSheet.project([x, y]);
    const next = w.pilotSheet.project([x + 1, y]);
    const renderer = map.renderer;
    const d = renderer.fitScale * (next[0] - c[0]) * canvas.width / canvas.clientWidth;
    const scale = target ? Math.min(renderer.maxCameraScale, target / d) : renderer.maxCameraScale;
    w.pilotDraws.length = 0;
    map.setCamera({ center: c, scale }, { animate: false });
  }, [x, y, density] as const);
  await terrainFrame(page);
  return page.evaluate(async ([x,y]) => {
    const w = window;
    const map = w.pokecoTestMap!()!;
    const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
    const p = map.project(w.pilotSheet.project([x, y])), q = map.project(w.pilotSheet.project([x+1,y]));
    w.pilotDraws.length = 0;
    map.renderer.redraw();
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    return { density: (q[0] - p[0]) * canvas.width / canvas.clientWidth,
      drawn: [...new Set(w.pilotDraws)], used: w.pilotSheet.texture.used,
      pending: w.pilotSheet.texture.pending.size, failed: [...w.pilotSheet.texture.failed] };
  }, [x,y]);
}
const densityOf = (key: string) => Number(key.match(/(?:^|\/)(\d+)\//)?.[1] ?? 0);
async function screenshot(page: Page, name: string) {
  if (!output) return;
  const png = await page.evaluate(() => document.querySelector<HTMLCanvasElement>('#atlas-canvas')!.toDataURL().split(',')[1]);
  await writeFile(resolve(output, name + '.png'), Buffer.from(png, 'base64'));
}
async function measureMotion(page: Page, center: Point) {
  return page.evaluate(async ([cx, cy]) => {
    const w = window;
    const map = w.pokecoTestMap!()!;
    let last = 0, cache = 0, pending = 0;
    const intervals: number[] = [];
    for (let i = 0; i < 110; i++) {
      const now = await new Promise<number>(done => requestAnimationFrame(done));
      if (i >= 10) intervals.push(now - last);
      last = now;
      cache = Math.max(cache, w.pilotSheet.texture.used);
      pending = Math.max(pending, w.pilotSheet.texture.pending.size);
      map.setCamera({ center: w.pilotSheet.project([cx + Math.sin(i / 18) * 8, cy + Math.cos(i / 15) * 5]),
        scale: map.renderer.maxCameraScale * (0.86 + 0.12 * Math.sin(i / 21)) }, { animate: false });
    }
    return { p95: intervals.sort((a,b) => a-b)[94], cache, pending };
  }, center);
}
try {
  {
    for (const width of [1366, 320]) {
      const pilot = await open(width, true, undefined, 'platinum');
      const middle = await camera(pilot.page, 452, 311, 12);
      assert.ok(middle.drawn.some(k => densityOf(k) === 16), JSON.stringify(middle));
      for (const [x, y] of [[452,311], [425,361], [459,362], [420,238], [462,229],
        [410,178], [353,162], [353,124], [430,288], [410,192], [416,180]]) {
        const frame = await camera(pilot.page, x, y, 38);
        assert.ok(frame.drawn.some(k => densityOf(k) === 32), JSON.stringify({ x, y, frame }));
        assert.ok(!frame.failed.length && !frame.pending && frame.used <= 40 * 1024 * 1024);
        await screenshot(pilot.page, width + '-platinum-' + x + '-' + y);
      }
      await pilot.page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('terrain:textures', false));
      const plain = await camera(pilot.page, 452, 311, 38);
      assert.deepEqual(plain.drawn, []);
      await pilot.page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('terrain:textures', true));
      const restored = await camera(pilot.page, 452, 311, 38);
      assert.ok(restored.drawn.some(k => densityOf(k) === 32));
      const motion = await measureMotion(pilot.page, [430, 288]);
      assert.ok(motion.cache <= 40 * 1024 * 1024 && motion.pending <= 4);
      console.log({ sheet: 'platinum', width, ...motion });
      assert.deepEqual(pilot.errors, []);
      await pilot.page.close();
    }
    const fallback = await open(360, true, '32', 'platinum');
    const frame = await camera(fallback.page, 452, 311, 38);
    assert.ok(frame.failed.length && frame.drawn.some(k => densityOf(k) === 16));
    await fallback.page.close();
  }
  for (const width of [1366, 360, 320]) {
    const ordinary = await open(width, false);
    const initial = await camera(ordinary.page, 316, 334);
    assert.ok(initial.drawn.some(k => densityOf(k) === 8));
    assert.ok(!ordinary.paths.some(p => p.startsWith('closeup/')));
    await screenshot(ordinary.page, width + '-8');
    await camera(ordinary.page, 306, 300, 40);
    await screenshot(ordinary.page, width + '-forest-8');

    // The western coast, cape and landmarks must remain usable without
    // sparse patches. Exercise each native tier and the vector fallback.
    if (width !== 360) {
      for (const [x, y] of [[99,278], [40,251], [675,108], [176,246], [115,195], [616,319]]) {
        for (const density of [1, 2, 4, 8, undefined]) {
          const frame = await camera(ordinary.page, x, y, density);
          assert.ok(frame.drawn.length && !frame.failed.length && !frame.pending &&
            frame.used <= 40 * 1024 * 1024, JSON.stringify({ x, y, density, frame }));
          if (!density) await screenshot(ordinary.page, width + '-coast-' + x + '-' + y);
        }
        await ordinary.page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('terrain:textures', false));
        assert.deepEqual((await camera(ordinary.page, x, y, 8)).drawn, []);
        await ordinary.page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('terrain:textures', true));
      }
      assert.deepEqual(ordinary.errors, []);
    }
    await ordinary.page.close();
    const pilot = await open(width, true);
    const outside = await camera(pilot.page, 384, 214);
    assert.ok(!outside.drawn.some(k => densityOf(k) > 8));
    assert.ok(!pilot.paths.some(p => p.startsWith('closeup/')));
    const middle = await camera(pilot.page, 316, 334, 12);
    assert.ok(middle.drawn.some(k => densityOf(k) === 16), JSON.stringify(middle));
    assert.ok(!middle.drawn.some(k => densityOf(k) === 32));
    const review = await camera(pilot.page, 306, 300, 40);
    assert.ok(review.drawn.some(k => densityOf(k) === 32) && review.density / 32 <= 1.5);
    await screenshot(pilot.page, width + '-forest-32');
    const start = Date.now();
    const previousBytes = (await Promise.all(pilot.transfers)).reduce((a,b) => a+b, 0);
    const close = await camera(pilot.page, 316, 334);
    const readyMs = Date.now() - start;
    const closeBytes = (await Promise.all(pilot.transfers)).reduce((a,b) => a+b, 0) - previousBytes;
    assert.ok(close.drawn.some(k => densityOf(k) === 32), JSON.stringify(close));
    assert.ok(close.used <= 40 * 1024 * 1024);
    await screenshot(pilot.page, width + '-32');
    const drawSignature = () => pilot.page.evaluate(() => document.querySelector<HTMLCanvasElement>('#atlas-canvas')!.toDataURL());
    const withBuildings = await drawSignature();
    const beforeToggle = pilot.paths.length;
    await pilot.page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('buildings', false));
    await terrainFrame(pilot.page);
    assert.notEqual(await drawSignature(), withBuildings);
    await screenshot(pilot.page, width + '-32-no-buildings');
    await pilot.page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('buildings', true));
    await terrainFrame(pilot.page);
    assert.equal(await drawSignature(), withBuildings);
    assert.equal(pilot.paths.length, beforeToggle);
    const west = await camera(pilot.page, 258, 334);
    assert.ok(west.drawn.some(k => densityOf(k) === 32), JSON.stringify(west));
    await screenshot(pilot.page, width + '-cherrygrove');
    const edge = await camera(pilot.page, 288, 338);
    assert.ok(edge.drawn.some(k => densityOf(k) === 32));
    assert.ok(edge.used <= 40 * 1024 * 1024);
    const outer = await camera(pilot.page, 352, 334);
    assert.ok(outer.drawn.some(k => densityOf(k) === 8) && outer.drawn.some(k => densityOf(k) === 32), JSON.stringify(outer));
    const motion = await measureMotion(pilot.page, [316, 334]);
    await terrainFrame(pilot.page);
    assert.ok(motion.cache <= 40 * 1024 * 1024 && motion.pending <= 4);
    console.log(JSON.stringify({ width, devicePxPerCell: close.density, actualLevels: close.drawn.map(densityOf),
      reviewRatio: review.density / 32, closeBytes, readyMs,
      maxCacheSample: Math.max(middle.used, close.used, west.used, edge.used, outer.used, motion.cache),
      maxPendingSample: motion.pending,
      hdBytes: (await Promise.all(pilot.transfers)).reduce((a,b) => a+b,0), p95: motion.p95 }));
    assert.deepEqual(pilot.errors, []);
    await pilot.page.close();
  }
  for (const [failure, expected] of [['manifest', 8], ['32', 16], ['16-and-32', 8]] as const) {
    const run = await open(360, true, failure);
    const result = await camera(run.page, 316, 334);
    assert.ok(result.drawn.some(key => densityOf(key) === expected), JSON.stringify(result));
    assert.ok(result.drawn.every(key => densityOf(key) <= expected));
    assert.ok(result.failed.length && result.pending === 0);
    assert.deepEqual(run.errors, []);
    console.log('Fallback', failure, result.drawn);
    await run.page.close();
  }
  const partial = await open(360, true, 'one');
  const mixed = await camera(partial.page, 320, 336);
  assert.ok(mixed.drawn.some(key => densityOf(key) === 16) && mixed.drawn.some(key => densityOf(key) === 32), JSON.stringify(mixed));
  assert.ok(mixed.failed.includes('closeup/32/10240-10752.webp'));
  console.log('Mixed fallback', mixed.drawn);
  await partial.page.close();

  const cancelled = await open(360, true);
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  await cancelled.page.route('**/terrain/hgss/closeup/32/*.webp', async route => {
    await gate;
    await route.abort().catch(() => undefined);
  });
  try {
    await cancelled.page.evaluate(() => {
      const map = window.pokecoTestMap!()!;
      map.setCamera({ center: window.pilotSheet.project([316, 334]), scale: map.renderer.maxCameraScale }, { animate: false });
    });
    await cancelled.page.waitForFunction(() => [...window.pilotSheet.texture.pending.keys()].some(key => key.startsWith('closeup/32/')));
    await cancelled.page.evaluate(() => {
      window.pilotCancelled = [...window.pilotSheet.texture.pending.entries()]
        .filter(([key]) => key.startsWith('closeup/32/')).map(([, controller]) => controller);
      const map = window.pokecoTestMap!()!;
      map.setCamera({ center: window.pilotSheet.project([384, 214]), scale: map.renderer.maxCameraScale }, { animate: false });
    });
    await cancelled.page.waitForFunction(() => window.pilotCancelled!.length > 0 &&
      window.pilotCancelled!.every(signal => signal.aborted));
    await terrainFrame(cancelled.page);
    console.log('Out-of-coverage requests aborted');
  } finally {
    release();
    await cancelled.page.close();
  }
} finally {
  await browser.close();
  server.close();
}
