import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';

const published = process.argv[2];
const server = published ? undefined : previewServer();
if (server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}
const address = server?.address();
const base = published ?? 'http://127.0.0.1:' + (typeof address === 'object' && address?.port) + '/';
const browser = await chromium.launch();
try {
  for (const width of [1366, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 850 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => { if (response.status() >= 400) errors.push(response.url()); });
    await page.addInitScript(() => {
      const draw = CanvasRenderingContext2D.prototype.strokeRect;
      CanvasRenderingContext2D.prototype.strokeRect = function (x, y, w, h) {
        const matrix = this.getTransform();
        const start = matrix.transformPoint({ x, y });
        const end = matrix.transformPoint({ x: x + w, y: y + h });
        if (start.x < 0 || start.y < 0 || end.x > this.canvas.width || end.y > this.canvas.height)
          this.canvas.dataset.clipped = location.hash;
        draw.call(this, x, y, w, h);
      };
    });
    await page.goto(base + 'sinnoh-review.html');
    const select = page.locator('select');
    const settle = () => page.waitForFunction(() => {
      const selected = document.querySelector('select')!.selectedOptions[0];
      const clipped = document.querySelector('canvas')!.dataset.clipped;
      if (clipped) throw Error('Clipped building at ' + clipped);
      return !!selected && document.querySelector('strong')!.textContent?.startsWith(selected.textContent + ' · ');
    });
    await settle();
    const ids = await select.locator('option').evaluateAll(items => items.map(item => (item as HTMLOptionElement).value));
    assert.equal(ids.length, new Set(ids).size);
    assert.equal(ids.length, 89);
    assert.equal(ids.filter(id => /route-2\d\d$/.test(id)).length, 30);
    let count = 0;
    for (const id of ids.slice(0, 17)) {
      await select.selectOption(id);
      await settle();
      const buildings = await page.locator('li').count();
      assert.ok(buildings > 0, id);
      count += buildings;
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.equal(count, 86);
    await page.locator('#next').press('Enter');
    await settle();
    assert.equal(await select.inputValue(), ids[17]);
    await page.locator('#prev').click();
    await settle();
    await page.locator('#plans').uncheck();
    await page.waitForFunction(() => !document.querySelector('li'));
    for (const id of ids.slice(17)) {
      await select.selectOption(id);
      await settle();
      assert.equal(await page.locator('#paradise').isVisible(), id === 'sinnoh/white-rock');
      assert.equal(await page.evaluate(() => location.hash), '#' + id);
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), id);
    }
    assert.deepEqual(errors, []);
    console.log({ width, places: ids.length, exteriors: count });
    await page.close();
  }
} finally {
  await browser.close();
  server?.close();
}
