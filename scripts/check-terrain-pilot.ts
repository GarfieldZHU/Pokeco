import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { chromium, type Browser, type Page } from 'playwright';
import { previewServer } from './preview.ts';
import type { MapController } from '../typescript/atlas-controller.ts';

declare global {
  interface Window {
    pokecoTestMap?: () => MapController | undefined;
    terrainDraws: Set<string>;
    terrainBaseline?: Uint8ClampedArray;
  }
}

const scenes = [
  ['johto-kanto-border', 'johto/mt-silver'],
  ['hgss-safari-coast', 'johto/cianwood-city'],
  ['hgss-route-29-towns', 'johto/new-bark-town'],
] as const;
const output = process.argv[2];
if (output) await mkdir(output, { recursive: true });

async function setup(browser: Browser, width: number) {
  const mobile = width < 760;
  const page = await browser.newPage({ viewport: { width, height: mobile ? 800 : 920 },
    deviceScaleFactor: mobile ? 2 : 1, hasTouch: mobile, isMobile: mobile, reducedMotion: 'reduce' });
  await page.addInitScript(() => {
    window.terrainDraws = new Set();
    const blobPaths = new WeakMap<Blob, string>();
    const bitmapPaths = new WeakMap<ImageBitmap, string>();
    const originalFetch = window.fetch;
    window.fetch = async (...args) => {
      const response = await originalFetch(...args);
      const url = typeof args[0] === 'string' ? args[0] : args[0] instanceof URL ? args[0].href : args[0].url;
      const pathname = new URL(url, location.href).pathname;
      if (pathname.endsWith('.webp')) {
        const originalBlob = response.blob.bind(response);
        response.blob = async () => {
          const blob = await originalBlob();
          blobPaths.set(blob, pathname);
          return blob;
        };
      }
      return response;
    };
    const originalCreateImageBitmap = window.createImageBitmap;
    window.createImageBitmap = (async (source: ImageBitmapSource, ...rest: unknown[]) => {
      const bitmap = await (originalCreateImageBitmap as (...a: unknown[]) => Promise<ImageBitmap>)(source, ...rest);
      const pathname = source instanceof Blob ? blobPaths.get(source) : undefined;
      if (pathname) bitmapPaths.set(bitmap, pathname);
      return bitmap;
    }) as typeof window.createImageBitmap;
    const prototype = CanvasRenderingContext2D.prototype;
    prototype.drawImage = new Proxy(prototype.drawImage, {
      apply(target, ctx, args) {
        if (ctx.canvas.id === 'atlas-canvas') {
          if (args[0] instanceof HTMLImageElement) {
            window.terrainDraws.add(new URL(args[0].src).pathname);
          } else if (typeof ImageBitmap !== 'undefined' && args[0] instanceof ImageBitmap) {
            const pathname = bitmapPaths.get(args[0]);
            if (pathname) window.terrainDraws.add(pathname);
          }
        }
        return Reflect.apply(target, ctx, args);
      },
    });
  });
  const errors: string[] = [];
  page.on('pageerror', error => errors.push(error.message));
  return { page, errors };
}

async function open(page: Page, base: string) {
  await page.goto(base + '?lang=zh&terrain=' + scenes[0][0] + '#map', { waitUntil: 'domcontentloaded' });
  await page.waitForFunction(id => {
    const view = window.pokecoTestMap?.()?.getState().view;
    return view?.kind === 'scene' && view.sceneId === id;
  }, scenes[0][0]);
}

async function draw(page: Page) {
  await page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

async function snapshot(page: Page, anchor: string, baseline: boolean, filename?: string) {
  await draw(page);
  const { png, ...result } = await page.evaluate(({ anchor, baseline, save }) => {
    const map = window.pokecoTestMap!()!;
    const view = map.getState().view;
    if (view.kind !== 'scene') throw new Error('Expected scene');
    const anchors = map.data.scenes.find(item => item.id === view.sceneId)!.places.map(({ location }) => {
      const at = map.renderer.featurePoint(location);
      if (!at) throw new Error('Missing anchor ' + location);
      const screen = map.renderer.toScreen(at);
      return { location, at, screen, hits: map.queryRenderedFeatures(screen) };
    });
    const point = map.renderer.featurePoint(anchor)!;
    const screen = map.renderer.toScreen(point);
    const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
    const pixels = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height).data;
    if (baseline) window.terrainBaseline = pixels;
    const previous = window.terrainBaseline!;
    if (previous.length !== pixels.length) throw new Error('Canvas dimensions changed');
    let changed = 0;
    const colors = new Set<number>();
    for (let i = 0; i < pixels.length; i += 4) {
      if (pixels[i] !== previous[i] || pixels[i + 1] !== previous[i + 1] || pixels[i + 2] !== previous[i + 2]) changed++;
      if (i % 256 === 0) colors.add((pixels[i] << 16) | (pixels[i + 1] << 8) | pixels[i + 2]);
    }
    return { geometry: { anchors, state: map.getState(), point, screen, hits: map.queryRenderedFeatures(screen) },
      fraction: changed * 4 / pixels.length, colors: colors.size, png: save ? canvas.toDataURL().split(',')[1] : '' };
  }, { anchor, baseline, save: !!output && !!filename });
  if (output && filename) await writeFile(resolve(output, filename), Buffer.from(png, 'base64'));
  assert.ok(result.colors > 10, 'Expected a painted map');
  return result;
}

async function checkScenes(browser: Browser, base: string, width: number) {
  const { page, errors } = await setup(browser, width);
  const gates = new Map(scenes.map(([id]) => [String(id), Promise.withResolvers<void>()]));
  await page.route('**/terrain/*/preview.webp', async route => {
    const id = new URL(route.request().url()).pathname.split('/').at(-2)!;
    await gates.get(id)!.promise;
    await route.continue();
  });
  try {
    await open(page, base);
    for (const [sceneId, anchor] of scenes) {
      await page.evaluate(sceneId => window.pokecoTestMap!()!.setView({ kind: 'scene', sceneId }), sceneId);
      const toggle = (visible: boolean) => page.evaluate(value =>
        window.pokecoTestMap!()!.setLayerVisibility('terrain:textures', value), visible);
      const checkBuildings = async (mode: string) => {
        if (sceneId !== 'hgss-route-29-towns') return;
        const setBuildings = (visible: boolean) => page.evaluate(value =>
          window.pokecoTestMap!()!.setLayerVisibility('buildings', value), visible);
        // Roof art is imported on first use. Keep the preview gate closed,
        // but wait for the renderer to replace its provisional vector roofs.
        await draw(page);
        await page.waitForFunction(() => !window.pokecoTestMap!()!.renderer.diagnostics().busy());
        await snapshot(page, anchor, true);
        await setBuildings(false);
        const hidden = await snapshot(page, anchor, false, width + '-' + sceneId + '-' + mode + '-ground.png');
        assert.ok(hidden.fraction > 0.001, 'Buildings did not disappear');
        await setBuildings(true);
        assert.equal((await snapshot(page, anchor, false)).fraction, 0, 'Building toggle changed the scene');
      };
      await checkBuildings('fallback');
      const before = await snapshot(page, anchor, true, width + '-' + sceneId + '-before.png');
      gates.get(sceneId)!.resolve();
      const count = sceneId === scenes[0][0] ? (width === 320 ? 0 : 15) : sceneId === scenes[1][0] ? 12 : 8;
      await page.waitForFunction(({ sceneId, count }) => {
        const paths = [...window.terrainDraws].filter(path => path.includes('/terrain/' + sceneId + '/'));
        return paths.length === count + 1 && paths[0].endsWith('/preview.webp');
      }, { sceneId, count }, { timeout: 8000 });
      const after = await snapshot(page, anchor, false, width + '-' + sceneId + '-after.png');
      assert.deepEqual(after.geometry.state.view, { kind: 'scene', sceneId });
      assert.deepEqual(after.geometry, before.geometry);
      assert.ok(after.fraction > 0.1, sceneId + ' textures did not change the canvas');
      await checkBuildings('hd');
      await toggle(false);
      await checkBuildings('plain');
      const disabled = await snapshot(page, anchor, true);
      assert.deepEqual(disabled.geometry, before.geometry);
      await toggle(true);
      const enabled = await snapshot(page, anchor, false);
      assert.ok(enabled.fraction > 0.1);
      assert.deepEqual(enabled.geometry, before.geometry);
      if (!count) {
        await page.locator('#atlas-canvas').press('+');
        await page.waitForFunction(() => [...window.terrainDraws].some(path => path.endsWith('-512.webp')));
      }
      console.log({ width, sceneId, anchors: after.geometry.anchors.length, tiles: count });
    }
    assert.deepEqual(errors, []);
  } finally {
    await page.close();
  }
}

async function checkFallback(browser: Browser, base: string) {
  const { page, errors } = await setup(browser, 360);
  const held = Promise.withResolvers<void>();
  const preview = '**/terrain/' + scenes[0][0] + '/preview.webp';
  let missing = false;
  await page.route('**/terrain/**/*.webp', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/' + scenes[0][0] + '/preview.webp')) {
      const response = await route.fetch();
      await held.promise;
      try { await route.fulfill({ response }); } catch { /* Request aborted when leaving the scene. */ }
    } else {
      if (path.endsWith('/' + scenes[1][0] + '/preview.webp')) missing = true;
      await route.fulfill({ status: 404, body: '' });
    }
  });
  try {
    await Promise.all([page.waitForRequest(preview), open(page, base)]);
    // Leave HGSS for Platinum while the first preview is still in flight; closing must abort it.
    const aborted = page.waitForEvent('requestfailed', request => request.url().endsWith('/' + scenes[0][0] + '/preview.webp'));
    await page.evaluate(() => window.pokecoTestMap!()!.setView({ kind: 'scene', sceneId: 'platinum-lake-verity' }));
    const abortedRequest = await aborted;
    assert.match(abortedRequest.failure()?.errorText ?? '', /ABORTED/i);
    const platinum = await snapshot(page, 'sinnoh/twinleaf-town', true);
    held.resolve();
    await page.waitForLoadState('networkidle');
    const late = await snapshot(page, 'sinnoh/twinleaf-town', false);
    assert.deepEqual(late.geometry, platinum.geometry);
    assert.equal(late.fraction, 0, 'Delayed preview changed the next edition');
    const [sceneId, anchor] = scenes[1];
    const failed = page.waitForResponse(response => response.url().endsWith('/' + sceneId + '/preview.webp') && response.status() === 404);
    await page.evaluate(sceneId => window.pokecoTestMap!()!.setView({ kind: 'scene', sceneId }), sceneId);
    await failed;
    const fallback = await snapshot(page, anchor, true);
    assert.ok(missing);
    assert.deepEqual(fallback.geometry.state.view, { kind: 'scene', sceneId });
    assert.equal(await page.evaluate(() => window.terrainDraws.size), 0);
    // With missing HD tiles, the preview must remain painted.
    await page.route('**/terrain/' + scenes[2][0] + '/preview.webp', route => route.continue());
    const failedTile = page.waitForResponse(response => response.url().endsWith('/0-0.webp') && response.status() === 404);
    await page.evaluate(sceneId => window.pokecoTestMap!()!.setView({ kind: 'scene', sceneId }), scenes[2][0]);
    await failedTile;
    await page.waitForLoadState('networkidle');
    await snapshot(page, scenes[2][1], true);
    const draws = await page.evaluate(() => [...window.terrainDraws]);
    assert.equal(draws.length, 1);
    assert.ok(draws[0].endsWith('/' + scenes[2][0] + '/preview.webp'));
    assert.deepEqual(errors, []);
  } finally {
    held.resolve();
    await page.close();
  }
}

const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = 'http://127.0.0.1:' + address.port + '/';
try {
  const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });
  try {
    for (const width of [1366, 360, 320]) await checkScenes(browser, base, width);
    await checkFallback(browser, base);
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
