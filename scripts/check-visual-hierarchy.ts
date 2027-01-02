import { checkLumiosePlan } from './check-lumiose-plan.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium, type Page } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';

const review = process.argv.includes('--review');
const output = 'target/visual221/current';
await mkdir(output, { recursive: true });
const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = process.argv.find(arg => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:' + address.port + '/';
const browser = await chromium.launch();
const views = [
  ['overview', 0, 0, 0, 'hgss'], ['regional', 316.5, 334.5, 1.1, 'hgss'],
  ['new-bark', 316.5, 334.5, 12, 'hgss'], ['route27', 326.5, 334.5, 12, 'hgss'],
  ['cinnabar', 470.5, 431.5, 12, 'hgss'], ['jubilife', 0, 0, 9, 'platinum'],
  ['lumiose', 448.5, 264.5, 9, 'x-y'],
] as const;

// Compare exactly the same camera with one layer removed. Counting pixels
// above a luma delta excludes subpixel fringes and unchanged terrain texture.
async function contrast(page: Page, key: string) {
  return page.evaluate(async key => {
    const m = window.pokecoTestMap!()!;
    const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
    const ctx = canvas.getContext('2d')!;
    const { width, height } = canvas;
    const frame = async () => {
      await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
      const rgba = ctx.getImageData(0, 0, width, height).data;
      const gray = new Uint8Array(width * height);
      for (let p = 0, i = 0; p < gray.length; p++, i += 4)
        gray[p] = (54 * rgba[i] + 183 * rgba[i + 1] + 19 * rgba[i + 2]) >> 8;
      return gray;
    };
    const changed = (a: Uint8Array, b: Uint8Array, threshold: number) => {
      let count = 0;
      for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) >= threshold) count++;
      return count;
    };
    const full = await frame();
    const town = m.data.townBuildings!.find(t => t.townId === 'johto/new-bark-town')!;
    m.setSelection({ namespace: 'pokeco', id: key === 'new-bark' ? town.buildings[0].id : town.townId });
    const selected = changed(full, await frame(), 50);
    m.setSelection(null);
    m.setLayerVisibility('places', false);
    const unlabeled = await frame();
    const labels = changed(full, unlabeled, 80);
    let routes: number | undefined;
    if (key !== 'overview') {
      m.setLayerVisibility('routes', false);
      routes = changed(unlabeled, await frame(), 30);
      m.setLayerVisibility('routes', true);
    }
    m.setLayerVisibility('places', true);
    return { labels, routes, selected };
  }, key);
}

try {
  for (const width of [1366, 360]) {
    const page = await browser.newPage({ viewport: { width, height: 820 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    const errors: string[] = [];
    let debugRequests = 0;
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (request.url().includes('debug-overlay')) debugRequests++; });
    await page.goto(base + '?lang=zh#map');
    await page.waitForFunction(() => window.pokecoTestMap?.());
    if (width === 1366) await checkLumiosePlan(page);
    const canvas = page.locator('#atlas-canvas');
    for (const [key, x, y, z, sheet] of views.slice(0, review ? views.length : 3)) {
      await page.evaluate(({ key, x, y, z, sheet }) => {
        const m = window.pokecoTestMap!()!, r = m.renderer;
        const s = r.diagnostics().worldSheets.find(s => s.id === sheet)!;
        m.setRoadStyle({ mode: 'surface' });
        m.setLayerVisibility('buildings', true);
        const center = key === 'jubilife' ? r.featurePoint('sinnoh/jubilife-city')! : s.project([x, y]);
        if (z) m.setCamera({ center, scale: Math.min(z / (r.fitScale * s.cell), r.maxCameraScale) }, { animate: false });
      }, { key, x, y, z, sheet });
      for (const period of ['day', 'dusk', 'night'] as const) {
        await page.evaluate(period => window.pokecoTestMap!()!.setTimeOfDay(period, true), period);
        await terrainFrame(page);
        const name = [width, key, period].join('-');
        if (review) await canvas.screenshot({ path: output + '/' + name + '.png' });
        await canvas.screenshot({ path: output + '/' + name + '-gray.png', style: '.map-viewport {filter: grayscale(1)}' });
        if (key === 'overview' || key === 'regional' || key === 'new-bark') {
          const counts = await contrast(page, key);
          console.log(name, counts);
          // Lower bounds are deliberately below both reference viewports to
          // allow for different glyph rasterizers and Canvas implementations.
          assert.ok(counts.labels >= 500, name + ' lost label contrast');
          assert.ok(counts.selected >= 16, name + ' lost selection contrast');
          if (key !== 'overview')
            assert.ok((counts.routes ?? 0) >= 1000, name + ' lost route contrast');
        }
      }
    }
    assert.equal(debugRequests, 0, 'Debug module requested during normal startup');
    assert.equal(await page.locator('[data-debug-overlay]').count(), 0);
    await page.goto(base + '?debug=overlay&gpu=1#map');
    await page.waitForFunction(() => window.pokecoTestMap?.());
    await terrainFrame(page);
    const overlay = page.locator('canvas[data-debug-overlay]');
    await overlay.waitFor({ timeout: 5000 });
    assert.deepEqual(await overlay.boundingBox(), await canvas.boundingBox());
    assert.equal(await overlay.evaluate(el => getComputedStyle(el).pointerEvents), 'none');
    await page.evaluate(() => window.pokecoTestMap!()!.focusTownExterior('johto/new-bark-town', { animate: false }));
    await terrainFrame(page);
    await canvas.hover();
    await page.waitForFunction(() => {
      const layer = document.querySelector<HTMLCanvasElement>('canvas[data-debug-overlay]')!;
      const data = layer.getContext('2d')!.getImageData(0, 0, layer.width, layer.height).data;
      // LOD grid cyan, excluding the bottom status strip.
      for (let i = 0; i < data.length - 50 * layer.width * 4; i += 4) {
        if (data[i] < 150 && data[i + 1] > 215 && data[i + 2] > 215 && data[i + 3] > 70) return true;
      }
      return false;
    }, undefined, { timeout: 5000 });
    if (review) await canvas.screenshot({ path: output + '/' + width + '-debug.png' });
    assert.equal(debugRequests, 1);
    assert.deepEqual(errors, []);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
