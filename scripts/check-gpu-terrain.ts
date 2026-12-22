import assert from 'node:assert/strict';
import { once } from 'node:events';
import { gzipSync } from 'node:zlib';
import { chromium, type Page } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';
import type * as Api from '../typescript/api.ts';
import type { Point } from '../typescript/atlas-types.ts';

type Sheet = { id: string; project(point: Point): Point };
type GpuRuntime = { diagnostics(): { draws: number; uploads: number; renderedFrames: number; bytes: number; globalBytes: number }; gl: WebGL2RenderingContext; testLoss?: WEBGL_lose_context };
type Runtime = { worldSheets: Sheet[]; draw(): void; redraw(): void; requestDraw(): void; gpu?: GpuRuntime };
const baseline = process.argv.includes('--baseline');
const metal = process.argv.includes('--metal');
const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const url = `http://127.0.0.1:${address.port}/`;
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM,
  ...(metal ? { channel: 'chromium' as const, args: ['--use-angle=metal', '--enable-gpu'] } : { args: ['--enable-unsafe-swiftshader'] }) });
// Playwright serializes callbacks. Keep the controller lookup inside each one.
async function open(gpu: boolean, mobile: boolean, unavailable = false) {
  const page = await browser.newPage({ viewport: { width: mobile ? 360 : 1280, height: mobile ? 800 : 900 },
    deviceScaleFactor: 2, reducedMotion: 'reduce', isMobile: mobile, hasTouch: mobile });
  if (unavailable) await page.addInitScript(() => {
    const original = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, type: string, ...args: unknown[]) {
      if (type === 'webgl2') return null;
      return Reflect.apply(original, this, [type, ...args]);
    } as typeof original;
  });
  const errors: string[] = [];
  const modules: string[] = [];
  const shell: Promise<number>[] = [];
  let loading = true;
  page.on('pageerror', error => errors.push(error.message));
  page.on('response', response => {
    const path = new URL(response.url()).pathname;
    if (path.endsWith('/gpu-terrain.js')) modules.push(path);
    if (loading && response.ok() && !path.includes('/terrain/'))
      shell.push(response.body().then(body => gzipSync(body, { level: 9 }).length));
  });
  await page.goto(url + '?lang=en&closeup=1' + (gpu ? '&gpu=1' : '') + '#map');
  await page.waitForFunction(() => !!window.pokecoTestMap?.());
  await terrainFrame(page);
  loading = false;
  const bytes = (await Promise.all(shell)).reduce((a, b) => a + b, 0);
  assert.ok(bytes <= 250 * 1024, `Shell exceeds 250 KiB: ${bytes}`);
  if (!baseline) assert.equal(modules.length, gpu ? 1 : 0, 'GPU module must be opt-in');
  return { page, errors, bytes };
}
async function camera(page: Page, sheet: string, point: Point, scale: number) {
  await page.evaluate(({ sheet, point, scale }) => {
    const map = window.pokecoTestMap!()!;
    const world = map.renderer as unknown as Runtime;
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
    const renderer = map.renderer as unknown as Runtime;
    const sheet = renderer.worldSheets.find(item => item.id === 'hgss')!;
    const draws: number[] = [], frames: number[] = [];
    const original = renderer.draw;
    renderer.draw = function () { const start = performance.now(); original.call(this); draws.push(performance.now() - start); };
    try {
      let last = performance.now();
      for (let i = 0; i < 60; i++) {
        if (motion) map.setCamera({ center: sheet.project([365 + Math.sin(i / 12) * 12, 316]), scale: 20 }, { animate: false });
        else renderer.requestDraw();
        await new Promise<void>(done => requestAnimationFrame(() => done()));
        const now = performance.now();
        if (i >= 10) frames.push(now - last);
        last = now;
      }
    } finally { renderer.draw = original; }
    const percentile = (values: number[], p: number) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * p)];
    return { draws: draws.length, cpuMedianMs: percentile(draws.slice(10), .5), cpuP95Ms: percentile(draws.slice(10), .95), frameP95Ms: percentile(frames, .95) };
  }, motion);
}
async function gpuStats(page: Page) {
  return page.evaluate(() => {
    const gpu = (window.pokecoTestMap!()!.renderer as unknown as Runtime).gpu;
    const plane = document.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]');
    return { active: !!plane && getComputedStyle(plane).display !== 'none',
      ...(gpu?.diagnostics() ?? { draws: 0, uploads: 0, renderedFrames: 0, bytes: 0, globalBytes: 0 }) };
  });
}
async function lifecycle(cpu: Page, gpu: Page) {
  await camera(cpu, 'hgss', [365, 316], 20);
  await camera(gpu, 'hgss', [365, 316], 20);
  const reference = await screenshot(cpu);
  const before = await gpuStats(gpu);
  assert.ok(before.active && before.draws > 0 && before.uploads > 0 && before.bytes <= 24 * 1024 * 1024, JSON.stringify(before));
  await gpu.evaluate(() => (window.pokecoTestMap!()!.renderer as unknown as Runtime).redraw());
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
    const gpu = (window.pokecoTestMap!()!.renderer as unknown as Runtime).gpu!;
    const extension = gpu.gl.getExtension('WEBGL_lose_context');
    if (!extension) throw new Error('WEBGL_lose_context missing');
    gpu.testLoss = extension;
    extension.loseContext();
  });
  await gpu.waitForFunction(() => getComputedStyle(document.querySelector('[data-terrain-plane="tiles"]')!).display === 'none');
  await terrainFrame(gpu);
  assert.equal((await gpuStats(gpu)).bytes, 0, 'Lost context must release resident textures');
  await compare(gpu, reference, await screenshot(gpu));
  await gpu.evaluate(() => (window.pokecoTestMap!()!.renderer as unknown as Runtime).gpu!.testLoss!.restoreContext());
  await gpu.waitForFunction(() => getComputedStyle(document.querySelector('[data-terrain-plane="tiles"]')!).display !== 'none');
  await terrainFrame(gpu);
  assert.ok((await gpuStats(gpu)).draws > 0);
  await compare(gpu, reference, await screenshot(gpu));
  await gpu.evaluate(() => window.pokecoTestMap!()!.setView({ kind: 'scene', sceneId: 'hoenn-route-124-seabed' }));
  await terrainFrame(gpu);
  assert.equal((await gpuStats(gpu)).active, false);
  await gpu.evaluate(() => window.pokecoTestMap!()!.setView({ kind: 'world' }));
  await terrainFrame(gpu);
  console.log('GPU lifecycle, warm texture reuse, context loss and restoration verified');
}
async function embeddedApi(page: Page) {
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
      for (let i = 0; i < 120 && getComputedStyle(host.querySelector('[data-terrain-plane="tiles"]')!).display === 'none'; i++)
        await new Promise(resolve => requestAnimationFrame(resolve));
      const canvas = host.querySelector<HTMLCanvasElement>('canvas:not([data-terrain-plane])')!;
      const tiles = host.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]')!;
      const geometryMatches = canvas.getBoundingClientRect().width === tiles.getBoundingClientRect().width;
      canvas.focus();
      return { active: getComputedStyle(tiles).display !== 'none', geometryMatches, focused: document.activeElement === canvas,
        dispose: (() => { map.destroy(); return host.childElementCount === 0; })() };
    } finally { host.remove(); }
  });
  assert.deepEqual(result, { active: true, geometryMatches: true, focused: true, dispose: true });
}

try {
  for (const mobile of [false, true]) {
    const cpu = await open(false, mobile);
    const gpu = baseline ? undefined : await open(true, mobile);
    try {
      if (gpu) {
        assert.ok(gpu.bytes - cpu.bytes < 8 * 1024, 'GPU shell increment exceeds 8 KiB');
        if (!mobile) console.log(await gpu.page.evaluate(() => {
          const gl = (window.pokecoTestMap!()!.renderer as unknown as Runtime).gpu!.gl;
          const info = gl.getExtension('WEBGL_debug_renderer_info');
          return info ? gl.getParameter(info.UNMASKED_RENDERER_WEBGL) : 'WebGL2 renderer available';
        }));
      }
      const views = [{ name: 'world' }, { name: 'johto', sheet: 'hgss', point: [365, 316] as Point, scale: 20 },
        { name: 'hoenn', sheet: 'emerald', point: [750, 225] as Point, scale: 20 },
        { name: 'closeup', sheet: 'hgss', point: [316, 334] as Point, scale: 65 }];
      const parity = [];
      for (const view of views) {
        if (view.sheet) {
          await camera(cpu.page, view.sheet, view.point!, view.scale!);
          if (gpu) await camera(gpu.page, view.sheet, view.point!, view.scale!);
        }
        if (gpu) {
          const stats = await gpuStats(gpu.page);
          assert.ok(stats.active && stats.draws > 0, `${view.name}: GPU path not exercised (${JSON.stringify(stats)})`);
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
      if (gpu && !mobile) { await lifecycle(cpu.page, gpu.page); await embeddedApi(gpu.page); }
      assert.deepEqual(cpu.errors, []);
      if (gpu) assert.deepEqual(gpu.errors, []);
      console.log(JSON.stringify({ mobile, shell: cpu.bytes, gpuShell: gpu?.bytes, parity, cpuTiming, gpuTiming, cpuStationary, gpuStationary }));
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
  }
} finally {
  await browser.close();
  server.close();
}
