import assert from 'node:assert/strict';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { chromium, firefox, webkit, type Page } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';
import type * as Api from '../typescript/api.ts';
import type { Point } from '../typescript/atlas-types.ts';

declare global { interface Window { terrainContextLoss?: WEBGL_lose_context } }
const browserName = process.argv.find(value => value.startsWith('--browser='))?.slice(10) ?? 'chromium';
assert.ok(['chromium', 'firefox', 'webkit'].includes(browserName));
const baseline = process.argv.includes('--baseline');
const metal = process.argv.includes('--metal');
const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const url = process.argv.find(value => value.startsWith('--base='))?.slice(7) ?? `http://127.0.0.1:${address.port}/`;
const browser = browserName === 'firefox' ? await firefox.launch() : browserName === 'webkit' ? await webkit.launch() :
  await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM,
    ...(metal ? { channel: 'chromium' as const, args: ['--use-angle=metal', '--enable-gpu'] } : { args: ['--enable-unsafe-swiftshader'] }) });
// Playwright serializes callbacks. Keep the controller lookup inside each one.
async function open(gpu: boolean, mobile: boolean, unavailable = false, missing?: 'preview' | 'tile') {
  const page = await browser.newPage({ viewport: { width: mobile ? 360 : 1280, height: mobile ? 800 : 900 },
    deviceScaleFactor: 2, reducedMotion: 'reduce', isMobile: mobile && browserName !== 'firefox', hasTouch: mobile });
  if (unavailable) await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (type === 'webgl2') return null;
      return Reflect.apply(original, this, [type, ...args]);
    } as typeof original;
  });
  if (missing) await page.route(`**/terrain/hgss/${missing === 'preview' ? 'preview.webp' : '8/*.webp'}`,
    route => route.fulfill({ status: 404 }));
  const errors: string[] = [];
  const modules: string[] = [];
  const shell: Promise<{ path: string; bytes: number }>[] = [];
  let loading = true;
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.endsWith('/gpu-terrain.js')) modules.push(path);
    if (loading && response.ok() && !path.includes('/terrain/'))
      shell.push(response.body().then(body => ({ path, bytes: /\.(png|webp)$/.test(path) ? body.length : gzipSync(body, { level: 9 }).length })));
  });
  await page.goto(url + '?lang=en&closeup=1' + (gpu ? '&gpu=1' : '') + '#map');
  await page.waitForFunction(() => !!window.pokecoTestMap?.());
  await terrainFrame(page);
  loading = false;
  const resources = await Promise.all(shell);
  const bytes = resources.reduce((sum, resource) => sum + resource.bytes, 0);
  assert.ok(bytes <= 250 * 1024, `Shell exceeds 250 KiB: ${bytes}; largest ${JSON.stringify(resources.sort((a, b) => b.bytes - a.bytes).slice(0, 8))}`);
  if (!baseline) {
    assert.equal(modules.length, gpu ? 1 : 0, 'GPU module must be opt-in');
    for (const file of ['renderer.json', 'world.wasm'])
      assert.equal(resources.filter(resource => resource.path.endsWith('/' + file)).length, 1, `${file} must be transferred only once`);
  }
  return { page, errors, bytes };
}
async function camera(page: Page, sheet: string, point: Point, scale: number) {
  await page.evaluate(({ sheet, point, scale }) => {
    const map = window.pokecoTestMap!()!;
    const world = map.renderer.diagnostics();
    map.setCamera({ center: world.worldSheets.find(item => item.id === sheet)!.project(point), scale }, { animate: false });
  }, { sheet, point, scale });
  await terrainFrame(page);
}
async function screenshot(page: Page) {
  const clip = await page.locator('#atlas-canvas').boundingBox();
  assert.ok(clip);
  return page.screenshot({ clip, scale: 'device' });
}
async function compare(page: Page, a: Buffer, b: Buffer) {
  const result = await page.evaluate(async ([left, right]) => {
    async function pixels(base64: string) {
      const image = await createImageBitmap(await (await fetch(`data:image/png;base64,${base64}`)).blob());
      const ctx = document.createElement('canvas').getContext('2d')!;
      ctx.canvas.width = image.width; ctx.canvas.height = image.height;
      ctx.drawImage(image, 0, 0);
      image.close();
      return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height).data;
    }
    const [x, y] = await Promise.all([pixels(left), pixels(right)]);
    if (x.length !== y.length) throw new Error('Screenshot sizes differ');
    let sum = 0, changed = 0;
    for (let i = 0; i < x.length; i += 4) {
      const delta = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]));
      sum += delta;
      if (delta > 20) changed++;
    }
    return { mean: sum / (x.length / 4), changed: changed / (x.length / 4) };
  }, [a.toString('base64'), b.toString('base64')]);
  assert.ok(result.mean < 2.5 && result.changed < .025, `Terrain parity failed: ${JSON.stringify(result)}`);
  return result;
}
async function benchmark(page: Page, motion = true) {
  return page.evaluate(async motion => {
    const map = window.pokecoTestMap!()!;
    const diagnostics = map.renderer.diagnostics();
    const sheet = diagnostics.worldSheets.find(item => item.id === 'hgss')!;
    const draws: number[] = [], frames: number[] = [];
    const unobserve = diagnostics.observeDraw(milliseconds => draws.push(milliseconds));
    try {
      let last = performance.now();
      for (let i = 0; i < 60; i++) {
        map.setCamera({ center: sheet.project([365 + (motion ? Math.sin(i / 12) * 12 : 0), 316]),
          scale: 20 + (motion ? Math.sin(i / 15) * 1.2 : 0) }, { animate: false });
        await new Promise<void>(done => requestAnimationFrame(() => done()));
        const now = performance.now();
        if (i >= 10) frames.push(now - last);
        last = now;
      }
    } finally { unobserve(); }
    const percentile = (values: number[], p: number) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * p)];
    return { draws: draws.length, cpuMedianMs: percentile(draws.slice(10), .5), cpuP95Ms: percentile(draws.slice(10), .95), frameP95Ms: percentile(frames, .95) };
  }, motion);
}
async function gpuStats(page: Page) {
  return page.evaluate(() => {
    const gpu = window.pokecoTestMap!()!.renderer.diagnostics().gpu();
    const plane = document.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]');
    return { active: !!plane && getComputedStyle(plane).display !== 'none',
      ...(gpu ?? { effects: undefined, draws: 0, uploads: 0, renderedFrames: 0, bytes: 0, globalBytes: 0 }) };
  });
}
async function nightRoads(cpu: Page, gpu: Page) {
  for (const town of ['johto/new-bark-town', 'sinnoh/snowpoint-city', 'unova/undella-town']) {
    await Promise.all([cpu, gpu].map(async page => {
      await page.evaluate(async id => {
        const map = window.pokecoTestMap!()!;
        await map.setRoadStyle({mode:'surface'});
        map.setLayerVisibility('places', false);
        map.setTimeOfDay('night', true);
        map.focusTownExterior(id, {animate:false});
      }, town);
      await terrainFrame(page);
    }));
    await gpu.waitForFunction(() => !!window.pokecoTestMap!()!.renderer.diagnostics().gpu()?.effects);
    for (const visible of [true, false, true]) {
      const cameras = await Promise.all([cpu, gpu].map(async page => {
        await page.evaluate(show => window.pokecoTestMap!()!.setLayerVisibility('buildings', show), visible);
        await terrainFrame(page);
        return page.evaluate(id => {
          const map = window.pokecoTestMap!()!;
          const group = map.data.townBuildings!.find(t => t.townId === id)!;
          const hits = group.buildings.map(b => {
            const point = map.renderer.featurePoint(b.id);
            return !!point && map.queryRenderedFeatures(map.project(point)).some(f => f.id === b.id);
          });
          return { camera:map.getState().camera, hits };
        }, town);
      }));
      assert.deepEqual(cameras[0], cameras[1]);
      assert.ok(cameras[0].hits.length && cameras[0].hits.every(hit => hit === visible), town);
      assert.ok((await gpuStats(gpu)).active, 'Night road comparison needs active GPU terrain');
      console.log('Night roads', town, visible, await compare(cpu, await screenshot(cpu), await screenshot(gpu)));
    }
  }
}
async function lifecycle(cpu: Page, gpu: Page) {
  await camera(cpu, 'hgss', [365, 316], 20);
  await camera(gpu, 'hgss', [365, 316], 20);
  const reference = await screenshot(cpu);
  const before = await gpuStats(gpu);
  assert.ok(before.active && before.draws > 0 && before.uploads > 0 && before.bytes <= 24 * 1024 * 1024, JSON.stringify(before));
  await gpu.evaluate(() => window.pokecoTestMap!()!.renderer.redraw());
  await terrainFrame(gpu);
  const after = await gpuStats(gpu);
  assert.equal(after.uploads, before.uploads, 'Warm stationary frame must reuse GPU textures');
  assert.equal(after.renderedFrames, before.renderedFrames, 'Foreground-only redraw must reuse the composited terrain');
  await compare(gpu, reference, await screenshot(gpu));
  // A layer toggle and registered scene must use the original foreground canvas.
  await gpu.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('terrain:textures', false));
  await terrainFrame(gpu);
  assert.equal((await gpuStats(gpu)).active, false);
  await gpu.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('terrain:textures', true));
  await terrainFrame(gpu);
  assert.equal((await gpuStats(gpu)).active, true);
  await gpu.evaluate(() => {
    const canvas = document.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]')!;
    const extension = canvas.getContext('webgl2')!.getExtension('WEBGL_lose_context');
    if (!extension) throw new Error('WEBGL_lose_context missing');
    window.terrainContextLoss = extension;
    extension.loseContext();
  });
  await gpu.waitForFunction(() => getComputedStyle(document.querySelector('[data-terrain-plane="tiles"]')!).display === 'none');
  await terrainFrame(gpu);
  assert.equal((await gpuStats(gpu)).bytes, 0, 'Lost context must release resident textures');
  await compare(gpu, reference, await screenshot(gpu));
  await gpu.evaluate(() => window.terrainContextLoss!.restoreContext());
  await gpu.waitForFunction(() => getComputedStyle(document.querySelector('[data-terrain-plane="tiles"]')!).display !== 'none');
  await terrainFrame(gpu);
  assert.ok((await gpuStats(gpu)).draws > 0);
  await compare(gpu, reference, await screenshot(gpu));
  await gpu.evaluate(() => window.pokecoTestMap!()!.setView({ kind: 'scene', sceneId: 'hoenn-route-124-seabed' }));
  await terrainFrame(gpu);
  assert.equal((await gpuStats(gpu)).active, false);
  await gpu.evaluate(() => window.pokecoTestMap!()!.setView({ kind: 'world' }));
  await terrainFrame(gpu);
  await gpu.setViewportSize({ width: 1000, height: 790 });
  await terrainFrame(gpu);
  assert.ok(await gpu.evaluate(() => {
    const main = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
    const plane = document.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]')!;
    const a = main.getBoundingClientRect(), b = plane.getBoundingClientRect();
    return main.width === plane.width && main.height === plane.height && a.x === b.x && a.y === b.y && a.width === b.width && a.height === b.height &&
      document.elementFromPoint(a.x + a.width / 2, a.y + a.height / 2) === main;
  }), 'GPU plane must track resized canvas and preserve pointer targeting');
  await gpu.setViewportSize({ width: 1280, height: 900 });
  await terrainFrame(gpu);
  await gpu.evaluate(() => {
    const map = window.pokecoTestMap!()!;
    map.setTerrainEffects({water: true});
    map.setTerrainEffects({water: false});
    map.setTimeOfDay('night', true);
  });
  await gpu.waitForFunction(() => !!window.pokecoTestMap!()!.renderer.diagnostics().gpu()?.effects);
  await terrainFrame(gpu);
  const upgraded = await gpuStats(gpu);
  assert.ok(upgraded.active, 'Late night lighting should stay on WebGL2');
  assert.equal(upgraded.effects?.animatedFrames, 0, 'Latest options win during shader import');
  await gpu.evaluate(() => window.pokecoTestMap!()!.setTimeOfDay('day', false));
  console.log('GPU lifecycle, warm texture reuse, context loss and restoration verified');
}
async function embeddedApi(page: Page, expectedGpu: boolean) {
  const result = await page.evaluate(async () => {
    const manifestUrl = new URL('api/v1/manifest.json', location.href);
    const manifest = await (await fetch(manifestUrl)).json();
    const { mountAtlas, createAtlasClient } = await import(new URL(manifest.entry, new URL(manifest.assetBase, manifestUrl)).href) as typeof Api;
    const client = await createAtlasClient({ manifestUrl, manifest });
    const host = document.createElement('div');
    host.style.cssText = 'width:320px;position:fixed;left:0;top:0;z-index:500';
    document.body.append(host);
    const map = await mountAtlas(host, { client, renderer: 'webgl2', locale: 'ja' });
    try {
      const canvas = host.querySelector<HTMLCanvasElement>('canvas:not([data-terrain-plane])')!;
      const tiles = host.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]');
      for (let i = 0; tiles && i < 120 && getComputedStyle(tiles).display === 'none'; i++)
        await new Promise(resolve => requestAnimationFrame(resolve));
      const geometryMatches = !tiles || canvas.getBoundingClientRect().width === tiles.getBoundingClientRect().width;
      canvas.focus();
      return { active: !!tiles && getComputedStyle(tiles).display !== 'none', geometryMatches, focused: document.activeElement === canvas,
        dispose: (() => { map.destroy(); return host.childElementCount === 0; })() };
    } finally { host.remove(); }
  });
  assert.deepEqual(result, { active: expectedGpu, geometryMatches: true, focused: true, dispose: true });
}

async function embeddedFrame(page: Page, expectedGpu: boolean) {
  const element = await page.evaluateHandle(url => {
    const frame = document.createElement('iframe');
    frame.src = url + '?gpu=1&lang=ja#map';
    frame.style.cssText = 'width:360px;height:620px;position:fixed;left:0;top:0;z-index:500';
    document.body.append(frame);
    return frame;
  }, url);
  try {
    const frame = await element.contentFrame();
    assert.ok(frame);
    await frame.waitForFunction(() => !!window.pokecoTestMap?.());
    await frame.waitForFunction(() => !window.pokecoTestMap!()!.renderer.diagnostics().busy());
    const result = await frame.evaluate(() => {
      const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
      const tiles = document.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]');
      canvas.focus();
      return { active: !!tiles && getComputedStyle(tiles).display !== 'none', focused: document.activeElement === canvas };
    });
    assert.deepEqual(result, { active: expectedGpu, focused: true });
  } finally { await element.evaluate(frame => frame.remove()); await element.dispose(); }
}

try {
  for (const mobile of [false, true]) {
    const cpu = await open(false, mobile);
    const gpu = baseline ? undefined : await open(true, mobile);
    try {
      const available = gpu ? await gpu.page.locator('[data-terrain-plane="tiles"]').count() > 0 : false;
      if (gpu && browserName === 'chromium') assert.ok(available, 'Chromium must exercise WebGL2');
      if (gpu) {
        assert.ok(gpu.bytes - cpu.bytes < 8 * 1024, 'GPU shell increment exceeds 8 KiB');
        if (!mobile) console.log(await gpu.page.evaluate(() => {
          const gl = document.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]')?.getContext('webgl2');
          if (!gl) return 'WebGL2 unavailable; Canvas2D fallback';
          const info = gl.getExtension('WEBGL_debug_renderer_info');
          return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'WebGL2 renderer available';
        }));
      }
      const bakedKalos = await cpu.page.evaluate(() => !!window.pokecoTestMap!()!.renderer.diagnostics()
        .worldSheets.find(s => s.id === 'x-y')?.texture);
      const bakedUnova = await cpu.page.evaluate(() => !!window.pokecoTestMap!()!.renderer.diagnostics()
        .worldSheets.find(s => s.id === 'black-white')?.texture);
      const views = [{ name: 'world' }, { name: 'johto', sheet: 'hgss', point: [365, 316] as Point, scale: 20 },
        { name: 'hoenn', sheet: 'emerald', point: [750, 225] as Point, scale: 20 },
        { name: 'closeup', sheet: 'hgss', point: [316, 334] as Point, scale: 65 },
        { name: 'sinnoh-summit', sheet: 'platinum', point: [452, 311] as Point, scale: 90 },
        { name: bakedUnova ? 'unova' : 'unova-vector', sheet: 'black-white', point: [448, 288] as Point, scale: 20, vector: !bakedUnova },
        { name: bakedKalos ? 'kalos' : 'kalos-vector', sheet: 'x-y', point: [420, 300] as Point, scale: 25, vector: !bakedKalos }];
      const parity = [];
      for (const view of views) {
        if (view.sheet) {
          await camera(cpu.page, view.sheet, view.point!, view.scale!);
          if (gpu) await camera(gpu.page, view.sheet, view.point!, view.scale!);
        }
        if (gpu) {
          const stats = await gpuStats(gpu.page);
          const expected = available && !view.vector;
          assert.equal(stats.active, expected, `${view.name}: unexpected renderer (${JSON.stringify(stats)})`);
          if (expected) {
            assert.ok(stats.draws > 0);
            const bounds = await gpu.page.locator('#atlas-canvas').boundingBox();
            assert.ok(bounds);
            for (const plane of await gpu.page.locator('[data-terrain-plane]:visible').all()) {
              const box = await plane.boundingBox();
              assert.ok(box && Math.abs(box.y - bounds.y) < 1 && Math.abs(box.x - bounds.x) < 1,
                `${view.name}: compositor offset ${JSON.stringify({box, bounds})}`);
            }
          }
        }
        const reference = await screenshot(cpu.page);
        parity.push({ view: view.name, ...(await compare(cpu.page, reference, await screenshot(gpu?.page ?? cpu.page))) });
      }
      await camera(cpu.page, 'hgss', [365, 316], 20);
      if (gpu) await camera(gpu.page, 'hgss', [365, 316], 20);
      const cpuTiming = await benchmark(cpu.page);
      const gpuTiming = gpu ? await benchmark(gpu.page) : undefined;
      await terrainFrame(cpu.page);
      if (gpu) await terrainFrame(gpu.page);
      const cpuStationary = await benchmark(cpu.page, false);
      const gpuStationary = gpu ? await benchmark(gpu.page, false) : undefined;
      if (gpu && available && !mobile) await lifecycle(cpu.page, gpu.page);
      if (gpu && available) await nightRoads(cpu.page, gpu.page);
      if (gpu && !mobile) {
        await embeddedApi(gpu.page, available);
        await embeddedFrame(gpu.page, available);
      }
      assert.deepEqual(cpu.errors, []);
      if (gpu) assert.deepEqual(gpu.errors, []);
      console.log(JSON.stringify({ browserName, available, mobile, shell: cpu.bytes, gpuShell: gpu?.bytes, parity, cpuTiming, gpuTiming, cpuStationary, gpuStationary }));
    } finally {
      await cpu.page.close();
      await gpu?.page.close();
    }
  }
  if (!baseline) {
    const fallback = await open(true, false, true);
    const cpu = await open(false, false);
    try {
      await camera(fallback.page, 'hgss', [365, 316], 20);
      await camera(cpu.page, 'hgss', [365, 316], 20);
      assert.equal((await gpuStats(fallback.page)).active, false);
      await compare(fallback.page, await screenshot(cpu.page), await screenshot(fallback.page));
      assert.deepEqual(fallback.errors, []);
    } finally { await fallback.page.close(); await cpu.page.close(); }
    if (browserName === 'chromium') for (const missing of ['preview', 'tile'] as const) {
      const cpu = await open(false, false, false, missing);
      const gpu = await open(true, false, false, missing);
      try {
        await camera(cpu.page, 'hgss', [365, 316], 30);
        await camera(gpu.page, 'hgss', [365, 316], 30);
        await compare(gpu.page, await screenshot(cpu.page), await screenshot(gpu.page));
        assert.deepEqual(gpu.errors, []);
      } finally { await cpu.page.close(); await gpu.page.close(); }
    }
  }
} finally {
  await browser.close();
  server.close();
}
