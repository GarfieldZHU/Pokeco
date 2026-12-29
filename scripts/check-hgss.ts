import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium, type Page } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';
import type { MapController } from '../typescript/atlas-controller.ts';
import type { Point } from '../typescript/atlas-types.ts';

type Runtime = ReturnType<MapController['renderer']['diagnostics']>;
declare global {
  interface Window {
    pokecoTestMap?: () => MapController | undefined;
    sheet: Runtime['worldSheets'][number];
  }
}
const output = process.argv[2];
if (output) await mkdir(output, { recursive: true });
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });
async function camera(page: Page, x: number, y: number, scale: number) {
  await page.evaluate(([x, y, scale]) => {
    window.pokecoTestMap!()!.setCamera({ center: window.sheet.project([x, y]), scale }, { animate: false });
  }, [x, y, scale]);
  await terrainFrame(page);
}
async function save(page: Page, name: string) {
  await terrainFrame(page);
  if (!output) return;
  const png = await page.evaluate(() => document.querySelector<HTMLCanvasElement>('#atlas-canvas')!.toDataURL().split(',')[1]);
  await writeFile(resolve(output, name + '.png'), Buffer.from(png, 'base64'));
}
async function check(width: number, parent?: string, failure?: 'tile' | 'preview') {
  const server = previewServer(parent ? pathToFileURL(resolve(parent) + '/') : undefined);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = 'http://127.0.0.1:' + address.port + '/';
  const mobile = width < 760;
  const page = await browser.newPage({ viewport: { width, height: mobile ? 800 : 920 },
    deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce' });
  const errors: string[] = [];
  const paths: string[] = [];
  const emeraldPaths: string[] = [];
  const platinumPaths: string[] = [];
  const initialShell: Promise<number>[] = [];
  const initialTerrain: Promise<number>[] = [];
  let loading = true;
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.includes('/terrain/hgss/')) paths.push(path.split('/hgss/')[1]);
    if (path.includes('/terrain/platinum/')) platinumPaths.push(path.split('/platinum/')[1]);
    if (path.includes('/terrain/emerald/')) emeraldPaths.push(path.split('/emerald/')[1]);
    if (loading && response.ok()) {
      const size = response.body().then(body => /\.(webp|png)$/.test(path) ? body.length : gzipSync(body, { level: 9 }).length);
      if (path.includes('/terrain/')) initialTerrain.push(size);
      else initialShell.push(size);
    }
  });
  if (failure) await page.route('**/terrain/hgss/' + (failure === 'preview' ? 'preview.webp' : '8/*.webp'),
    route => route.fulfill({ status: 404 }));
  try {
    await page.goto(base + '?lang=zh#map', { waitUntil: 'domcontentloaded' });
    await page.waitForFunction(() => !!window.pokecoTestMap?.());
    await page.evaluate(() => {
      const renderer = window.pokecoTestMap!()!.renderer.diagnostics();
      window.sheet = renderer.worldSheets.find(item => item.id === 'hgss')!;
    });
    await terrainFrame(page);
    loading = false;
    const timing = await page.evaluate(() => performance.now());
    const shellCompressed = (await Promise.all(initialShell)).reduce((a, b) => a + b, 0);
    const terrainCompressed = (await Promise.all(initialTerrain)).reduce((a, b) => a + b, 0);
    const compressed = shellCompressed + terrainCompressed;
    const prefix = (parent ? 'parent-' : '') + width + '-';
    if (!parent) {
      assert.deepEqual(paths, ['preview.webp']);
      assert.deepEqual(emeraldPaths, ['preview.webp']);
      assert.deepEqual(platinumPaths, ['preview.webp']);
      // Enforce explicit split budgets: core interactive shell (<= 250 KiB) vs. on-demand initial terrain preview.
      assert.ok(shellCompressed <= 250 * 1024, `Initial app/Wasm/map shell (${shellCompressed} B) exceeded 250 KiB gate`);
      assert.ok(terrainCompressed <= 80 * 1024, `Initial terrain preview (${terrainCompressed} B) exceeded 80 KiB gate`);
    }
    if (failure) {
      await camera(page, 383, 214, 44);
      const result = await page.evaluate(() => {
        const t = window.sheet.texture!;
        const c = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
        const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
        return { keys: [...t.cache.keys()], failed: [...t.failed], colors: new Set(data.filter((_, i) => i % 128 === 0)).size };
      });
      assert.ok(result.colors > 20 && result.failed.length, JSON.stringify(result));
      assert.equal(result.keys.includes('1/0-0.webp'), failure === 'tile');
      assert.deepEqual(errors, []);
      console.log('Fallback', failure, result.failed.length);
      return;
    }
    await save(page, prefix + 'world');
    if (!parent) {
      const water = await page.evaluate(async () => {
        const map = window.pokecoTestMap!()!;
        const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
        const sample = () => {
          const ctx = canvas.getContext('2d')!;
          const [x, y] = map.project([715, 130]);
          return [...ctx.getImageData(Math.floor(x * canvas.width / canvas.clientWidth),
            Math.floor(y * canvas.height / canvas.clientHeight), 10, 10).data];
        };
        const original = sample();
        map.setLayerVisibility('terrain:ocean', false);
        await new Promise(resolve => requestAnimationFrame(resolve));
        const plain = sample();
        map.setLayerVisibility('terrain:ocean', true);
        await new Promise(resolve => requestAnimationFrame(resolve));
        return { original, plain, restored: sample() };
      });
      assert.notDeepEqual(water.plain, water.original);
      assert.deepEqual(water.restored, water.original);
    }
    await page.evaluate(() => window.pokecoTestMap!()!.renderer.focusWorldSheet('hgss'));
    await save(page, prefix + 'hgss');
    const controls = async (visible: boolean) => page.evaluate(visible => {
      for (const id of ['places', 'routes', 'buildings']) window.pokecoTestMap!()!.setLayerVisibility(id, visible);
    }, visible);
    await controls(false);
    await save(page, prefix + 'terrain');
    if (!parent) {
      const state = await page.evaluate(() => window.pokecoTestMap!()!.getState());
      await page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('terrain:textures', false));
      await terrainFrame(page);
      const vector = await page.evaluate(() => document.querySelector<HTMLCanvasElement>('#atlas-canvas')!.toDataURL().length);
      await page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('terrain:textures', true));
      await terrainFrame(page);
      const textured = await page.evaluate(() => document.querySelector<HTMLCanvasElement>('#atlas-canvas')!.toDataURL().length);
      assert.notEqual(vector, textured);
      assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.getState()), state);
    }
    await camera(page, 384, 214, mobile ? 26 : 17);
    await save(page, prefix + 'silver');
    // Compare at the existing Kanto coast regression anchors with the texture layer enabled.
    await camera(page, 538, 424, mobile ? 30 : 23);
    await save(page, prefix + 'seafoam');
    if (!parent) {
      const samples = await page.evaluate(() => {
        const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
        const ctx = canvas.getContext('2d')!;
        return [[523.5, 430.5], [538.5, 424.5], [550.5, 417.5]].map(([x, y]) => {
          const screen = window.pokecoTestMap!()!.project(window.sheet.project([x, y]));
          return [...ctx.getImageData(Math.round(screen[0] * canvas.width / canvas.clientWidth),
            Math.round(screen[1] * canvas.height / canvas.clientHeight), 1, 1).data];
        });
      });
      console.log('Seafoam', width, samples);
      assert.deepEqual(samples.map(([r, g, b]) => b > r && g > r), [false, true, false]);
    }
    await controls(true);
    await camera(page, 365, 316, 16);
    await save(page, prefix + 'border');
    const frames = await page.evaluate(async () => {
      const map = window.pokecoTestMap!()!;
      const frames: number[] = [];
      let last = 0;
      for (let i = 0; i < 133; i++) {
        const t = await new Promise<number>(done => requestAnimationFrame(done));
        if (i > 12) frames.push(t - last);
        last = t;
        map.setCamera({ center: window.sheet.project([365 + Math.sin(i / 19) * 17, 316 + Math.cos(i / 11) * 9]),
          scale: 16 + 1.2 * Math.sin(i / 10) }, { animate: false });
      }
      return frames.sort((a, b) => a - b)[113];
    });
    const requests = initialShell.length + initialTerrain.length;
    console.log({ width, parent: !!parent, shellCompressed, terrainCompressed, compressed, requests, ready: Math.round(timing), p95: frames.toFixed(1) });
    if (!parent) assert.ok(frames <= 40, `Pan/zoom P95 frame interval (${frames.toFixed(1)} ms) exceeded 40 ms gate`);
    if (!parent && width === 1366) {
      for (const id of ['johto-kanto-border', 'hgss-route-29-towns', 'hgss-cycling-road', 'hgss-seafoam-crossing', 'hgss-safari-coast']) {
        await page.evaluate(id => window.pokecoTestMap!()!.focusSurfaceDetail(id, { animate: false }), id);
        await save(page, prefix + id);
      }
      const coordinates = await page.evaluate(() => {
        const map = window.pokecoTestMap!()!;
        map.setLayerVisibility('buildings', false);
        const hgss = map.data.worldSheets.find(item => item.id === 'hgss')!.sheet;
        return hgss.places.map(({ id, cell: [x, y] }) => {
          const expected = window.sheet.project([x + .5, y + .5]);
          const actual = map.renderer.featurePoint(id)!;
          return { id, expected, actual, regional: [(x + .5) * 16, (y + .5) * 16] };
        });
      });
      for (const anchor of coordinates) assert.deepEqual(anchor.actual, anchor.expected, anchor.id);
      await page.evaluate(() => window.pokecoTestMap!()!.setView({ kind: 'region', sheetId: 'hgss' }));
      await page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('buildings', false));
      const regional = await page.evaluate(ids => ids.map(id => window.pokecoTestMap!()!.renderer.featurePoint(id)),
        coordinates.map(p => p.id));
      assert.deepEqual(regional, coordinates.map(p => p.regional));
      console.log('Shared anchors', coordinates.length);
      await save(page, prefix + 'region');
      await page.evaluate(() => window.pokecoTestMap!()!.showWorld());
      await controls(false);
      await camera(page, 384, 256, 44);
      const signature = () => page.evaluate(() => {
        const c = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
        const data = c.getContext('2d')!.getImageData(0, 0, c.width, c.height).data;
        return crypto.subtle.digest('SHA-256', data).then(hash => [...new Uint8Array(hash)]);
      });
      const original = await signature();
      const decodedBytes = () => page.evaluate(() => {
        const renderer = window.pokecoTestMap!()!.renderer.diagnostics();
        return renderer.worldSheets.reduce((total, sheet) => total + (sheet.texture?.used ?? 0), 0);
      });
      let peak = 0;
      for (const y of [50, 172, 330, 462]) for (const x of [62, 188, 574, 706]) {
        await camera(page, x, y, 39);
        const size = await decodedBytes();
        peak = Math.max(peak, size);
      }
      assert.ok(peak <= 40 * 1024 * 1024);
      const before = paths.length;
      await camera(page, 384, 256, 44);
      assert.ok(paths.length > before, 'Expected an evicted tile to reload');
      assert.deepEqual(await signature(), original);
      assert.equal(await page.evaluate(() => window.sheet.texture!.failed.size), 0);
      for (const level of [1, 2, 4, 8]) assert.ok(paths.some(path => path.startsWith(level + '/')), 'Missing level ' + level);
      console.log({ peak, reloads: paths.length - before });
      await page.evaluate(() => {
        const renderer = window.pokecoTestMap!()!.renderer.diagnostics();
        window.sheet = renderer.worldSheets.find(item => item.id === 'emerald')!;
      });
      await camera(page, 750, 225, 44);
      await save(page, prefix + 'emerald-water');
      assert.ok(await decodedBytes() <= 40 * 1024 * 1024);
      const water = await page.evaluate(() => {
        const texture = window.sheet.texture!;
        const ctx = document.createElement('canvas').getContext('2d', { willReadFrequently: true })!;
        // Inspect decoded pixels before the ocean background can conceal missing alpha.
        function sample(x: number, y: number, level = 8) {
          const u = x * level, v = y * level;
          const key = level + '/' + (u - u % 512) + '-' + (v - v % 512) + '.webp';
          const pad = level === 1 ? 0 : 16;
          const tile = texture.cache.get(key);
          if (!tile) throw new Error('Missing Emerald tile ' + key);
          ctx.clearRect(0, 0, 1, 1);
          ctx.drawImage(tile, pad + u % 512, pad + v % 512, 1, 1, 0, 0, 1, 1);
          return [...ctx.getImageData(0, 0, 1, 1).data];
        }
        return { deep: sample(714, 230), shallow: sample(795, 222), ocean: sample(10, 10, 1),
          failures: [...texture.failed] };
      });
      assert.deepEqual(water.failures, []);
      assert.equal(water.deep[3], 255);
      assert.equal(water.shallow[3], 255);
      assert.ok(water.deep[1] < water.shallow[1], JSON.stringify(water));
      assert.equal(water.ocean[3], 0);
      assert.ok(emeraldPaths.every(path => !path.startsWith('closeup/')));
    }
    if (!parent) {
      await page.evaluate(() => {
        window.sheet = window.pokecoTestMap!()!.renderer.diagnostics().worldSheets.find(item => item.id === 'platinum')!;
      });
      await camera(page, 440, 261, mobile ? 3 : 4);
      await save(page, prefix + 'sinnoh');
      await camera(page, 452, 311, 44);
      await save(page, prefix + 'coronet');
      const result = await page.evaluate(() => {
        const texture = window.sheet.texture!;
        const ctx = document.createElement('canvas').getContext('2d')!;
        const x = 452 * 8, y = 311 * 8;
        const tile = texture.cache.get('8/' + (x - x % 512) + '-' + (y - y % 512) + '.webp')!;
        ctx.drawImage(tile, 16 + x % 512 - 12, 16 + y % 512 - 12, 24, 24, 0, 0, 24, 24);
        const pixels = ctx.getImageData(0, 0, 24, 24).data;
        let snow = 0;
        for (let i = 0; i < pixels.length; i += 4)
          if (pixels[i + 2] > 190 && pixels[i + 1] > 190 && pixels[i + 3] === 255) snow++;
        const sheets = window.pokecoTestMap!()!.renderer.diagnostics().worldSheets;
        return { snow, errors: [...texture.failed], bytes: sheets.reduce((sum, s) => sum + (s.texture?.used ?? 0), 0) };
      });
      assert.ok(result.snow > 200, JSON.stringify(result));
      assert.deepEqual(result.errors, []);
      assert.ok(result.bytes <= 40 * 1024 * 1024);
      console.log('Sinnoh summit', width, result.snow, result.bytes);
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
    server.close();
  }
}
async function checkOverview() {
  const server = previewServer();
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const page = await browser.newPage({ viewport: { width: 1366, height: 920 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
  try {
    await page.goto('http://127.0.0.1:' + address.port + '/?lang=zh#map');
    await page.waitForFunction(() => !!window.pokecoTestMap?.());
    await page.evaluate(() => {
      window.sheet = window.pokecoTestMap!()!.renderer.diagnostics().worldSheets.find(item => item.id === 'hgss')!;
    });
    await terrainFrame(page);
    assert.deepEqual(await page.evaluate(() => [...window.sheet.texture!.cache.keys()]), ['preview.webp', '1/0-0.webp']);
    await save(page, 'retina-overview');
    await camera(page, 384, 256, 2.05);
    const cache = await page.evaluate(() => [...window.sheet.texture!.cache.keys()]);
    assert.ok(cache.some(key => key.startsWith('2/')));
    assert.ok(cache.every(key => key === 'preview.webp' || /^[12]\//.test(key)));
    await save(page, 'retina-overview-zoom');
    console.log('Retina overview reuses 1/2 px per cell without loading higher levels');
  } finally {
    await page.close();
    server.close();
  }
}
try {
  for (const width of [1366, 360, 320]) {
    if (process.argv[3] && width !== 320) await check(width, process.argv[3]);
    await check(width);
  }
  await check(360, undefined, 'tile');
  await check(360, undefined, 'preview');
  await checkOverview();
} finally {
  await browser.close();
}
