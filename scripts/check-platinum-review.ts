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
  for (const width of [1366, 360, 320]) {
    const page = await browser.newPage({ viewport: { width, height: 850 } });
    const errors: string[] = [];
    const art = new Map<string, number>();
    page.on('request', req => {
      const path = new URL(req.url()).pathname;
      if (path.includes('/buildings/')) art.set(path, 1 + (art.get(path) ?? 0));
    });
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
        if (this.canvas === document.querySelector('canvas') && !document.querySelector<HTMLInputElement>('#plans')!.checked)
          this.canvas.dataset.outline = [(start.x+end.x)/2,(start.y+end.y)/2].join(',');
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
    assert.equal(ids.length, 99);
    assert.equal(ids.filter(id => /route-2\d\d$/.test(id)).length, 30);
    const mode = (value: string) => page.waitForFunction(value =>
      document.querySelector('canvas')!.dataset.mode === value, value);
    const raster = () => page.evaluate(() => {
      const canvas = document.querySelector('canvas')!;
      const pixels = canvas.getContext('2d')!.getImageData(0,0,canvas.width,canvas.height).data;
      let sum = 0;
      for (let i = 0; i < pixels.length; i += 4) sum += pixels[i]+pixels[i+1]+pixels[i+2];
      return sum;
    });
    const inspect = !published || await page.locator('#facades').count() > 0;
    let count = 0;
    for (const id of ids.slice(0, 17)) {
      await select.selectOption(id);
      await settle();
      const buildings = await page.locator('li').count();
      assert.ok(buildings > 0, id);
      count += buildings;
      if (inspect) {
        const canvas = page.locator('canvas');
        const plans = await raster();
        await page.locator('#facades').check();
        await mode('110');
        await page.locator('#plans').uncheck();
        await mode('010');
        const day = await raster();
        assert.notEqual(day,plans,id);
        await page.locator('#night').check();
        await mode('011');
        assert.ok(await raster() < day,id);
        for (let i = 0; i < buildings; i++) {
          const button = page.locator('li button').nth(i);
          const name = await button.textContent();
          await button.press('Enter');
          await page.waitForFunction(i => document.querySelectorAll('li button')[i].getAttribute('aria-pressed') === 'true',i);
          const lot = await page.locator('#lot').textContent();
          assert.ok(lot?.startsWith(name+' · ') && lot.includes('中心 (') && lot.includes('入口 (') && lot.includes('sinnoh/'),id);
          assert.equal(await button.evaluate(el => document.activeElement === el),true);
          assert.match(await page.locator('#source').getAttribute('href') ?? '',/^https:\/\//);
          // A selected-only outline provides an independent screen-space hit target.
          const center = await canvas.evaluate(element => {
            const c = element as HTMLCanvasElement;
            const xy = c.dataset.outline!.split(',').map(Number);
            return {x:xy[0]*c.clientWidth/c.width,y:xy[1]*c.clientHeight/c.height};
          });
          await button.press('Enter');
          await page.waitForFunction(() => document.querySelector<HTMLElement>('#lot')!.hidden);
          await canvas.click({position:center});
          await page.waitForFunction(i => document.querySelectorAll('li button')[i].getAttribute('aria-pressed') === 'true',i);
        }
        await page.locator('#night').uncheck();
        await page.locator('#plans').check();
        await page.locator('#facades').uncheck();
        await mode('100');
      }
      assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth));
    }
    assert.equal(count, 89);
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
    for (const name of ['global-terminal','veilstone-store','fossil-hall']) {
      assert.ok([...art.keys()].some(k => k.endsWith('/platinum/' + name + '.webp')), name);
    }
    for (const [path, loads] of art) assert.equal(loads, 1, 'Duplicate facade request ' + path);
    const decodedBytes = await page.evaluate(() => performance.getEntriesByType('resource')
      .filter(e => e.name.includes('/buildings/'))
      .reduce((sum, e) => sum + (e as PerformanceResourceTiming).decodedBodySize, 0));
    assert.ok(decodedBytes > 0 && decodedBytes <= 4 * 1024 * 1024, 'Facade response budget ' + decodedBytes);
    console.log({ width, places: ids.length, exteriors: count, uniqueFacades: art.size, decodedBytes });
    await page.close();
  }
} finally {
  await browser.close();
  server?.close();
}
