import assert from 'node:assert/strict';
import { once } from 'node:events';
import { join } from 'node:path';
import { chromium, type Page } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';
import type { TimePeriod } from '../typescript/time-of-day.ts';

const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = `http://127.0.0.1:${address.port}/`;
const browser = await chromium.launch();

const snapshot = (page: Page) => page.evaluate(() => ['atlas-canvas', 'atlas-minimap'].map(id => {
  const canvas = document.getElementById(id) as HTMLCanvasElement;
  return canvas.hidden ? undefined : canvas.toDataURL();
}));

async function setTime(page: Page, period: TimePeriod, enabled: boolean) {
  await page.evaluate(({ period, enabled }) => {
    const map = window.pokecoTestMap!()!;
    map.setTimeOfDay(period);
    map.setLightingEnabled(enabled);
  }, { period, enabled });
  await terrainFrame(page);
}

try {
  for (const width of [1366, 360]) {
    const page = await browser.newPage({ viewport: { width, height: width === 360 ? 800 : 920 }, deviceScaleFactor: 2,
      isMobile: width === 360, hasTouch: width === 360, reducedMotion: 'reduce' });
    const errors: string[] = [];
    let tileRequests = 0;
    page.on('pageerror', error => errors.push(error.message));
    page.on('request', request => { if (/\.webp(?:\?|$)/.test(request.url())) ++tileRequests; });
    try {
      await page.goto(base + '?lang=en#map');
      await page.waitForFunction(() => window.pokecoTestMap?.());
      await terrainFrame(page);
      assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.getTimeOfDay()), { mode: 'day', resolved: 'day', enabled: false });
      const world = await snapshot(page);
      await setTime(page, 'night', false);
      assert.deepEqual(await snapshot(page), world, 'Changing a disabled clock preserves the world pixels');
      await setTime(page, 'day', true);
      assert.deepEqual(await snapshot(page), world, 'Enabled daytime preserves the original world pixels');
      await setTime(page, 'night', true);
      assert.notEqual((await snapshot(page))[0], world[0]);
      await setTime(page, 'day', false);

      await page.evaluate(() => window.pokecoTestMap!()!.focusTownExterior('johto/new-bark-town', { animate: false }));
      await terrainFrame(page);
      const initialState = await page.evaluate(() => window.pokecoTestMap!()!.getState());
      if (width === 360) {
        const hud = await page.locator('.map-caption').boundingBox();
        const canvas = await page.locator('#atlas-canvas').boundingBox();
        assert.ok(hud && canvas && hud.y + hud.height <= canvas.y + 1, 'Mobile caption covers facades');
        const mini = await page.locator('#atlas-minimap').boundingBox();
        assert.ok(mini && mini.y + mini.height <= canvas.y + 1, 'Mobile minimap covers facades');
      }
      const original = await snapshot(page);
      const requests = tileRequests;
      const rendered = new Set<string | undefined>();
      for (const period of ['morning', 'day', 'dusk', 'night'] as const) {
        await setTime(page, period, true);
        const pixels = await snapshot(page);
        rendered.add(pixels[0]);
        if (period === 'day') assert.deepEqual(pixels, original);
        else {
          assert.notEqual(pixels[0], original[0]);
          if (original[1]) assert.notEqual(pixels[1], original[1]);
        }
        if (process.env.POKECO_LIGHTING_SCREENSHOTS) await page.screenshot({ path: join(process.env.POKECO_LIGHTING_SCREENSHOTS, `${width}-${period}.png`) });
      }
      assert.equal(rendered.size, 4);
      await setTime(page, 'night', false);
      assert.deepEqual(await snapshot(page), original, 'Disabling lighting restores both canvases exactly');
      assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.getState()), initialState);
      assert.equal(tileRequests, requests, 'Lighting changes do not fetch terrain tiles');

      // The effective exterior style must control both emission and visibility.
      const lamps = async (style: 'default' | 'dark' | 'custom') => {
        await page.evaluate(style => {
          const map = window.pokecoTestMap!()!;
          const key = {sheetId:'hgss',ref:{namespace:'pokeco',id:'johto/elm-lab'}};
          map.updateBuildings([{op:'patch',key,changes:{style:{lights:
            style === 'default' ? null : style === 'dark' ? [] : [{at:[.5,.5],radius:.7,kind:'portal'}]}}}]);
        }, style);
        await terrainFrame(page);
        return (await snapshot(page))[0];
      };
      await setTime(page, 'night', true);
      const lit = (await snapshot(page))[0];
      const dark = await lamps('dark');
      assert.notEqual(dark,lit);
      assert.notEqual(await lamps('custom'),dark);
      assert.equal(await lamps('default'),lit);
      await page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('buildings',false));
      await terrainFrame(page);
      assert.equal(await lamps('custom'),await lamps('dark'), 'Hidden buildings must not emit light');
      await lamps('default');
      await page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('buildings',true));
      await setTime(page, 'night', false);
      assert.equal((await snapshot(page))[0], original[0]);

      if (width === 360) {
        const frameIntervals = await page.evaluate(async () => {
          const map = window.pokecoTestMap!()!;
          const center = map.renderer.featurePoint('kanto/viridian-city')!;
          const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
          const results: Record<string, { frameP95: number; drawP95: number }> = {};
          const renderer = map.renderer as unknown as { draw(): void };
          const draw = renderer.draw.bind(renderer);
          let paints: number[] = [];
          renderer.draw = () => {
            const start = performance.now();
            draw();
            paints.push(performance.now() - start);
          };
          try {
            for (const enabled of [false, true]) {
              map.setTimeOfDay('night');
              map.setLightingEnabled(enabled);
              paints = [];
              const intervals: number[] = [];
              let previous = await frame();
              for (let i = 0; i < 90; i++) {
                map.setCamera({ center: [center[0] + Math.sin(i / 16) * 5, center[1]], scale: 5.2 }, { animate: false });
                const now = await frame();
                if (i >= 30) intervals.push(now - previous);
                previous = now;
              }
              const p95 = (values: number[]) => values.sort((a, b) => a - b)[Math.floor((values.length - 1) * .95)];
              results[enabled ? 'night' : 'disabled'] = { frameP95: p95(intervals), drawP95: p95(paints.slice(-60)) };
            }
          } finally {
            renderer.draw = draw;
            map.setLightingEnabled(false);
          }
          return results;
        });
        console.log('360px DPR 2 pan frame/draw P95 (ms)', frameIntervals);
        assert.ok(frameIntervals.night.frameP95 <= 40, 'Lighting stays within existing HGSS interaction gate');
      }

      // Exercise the actual keyboard-accessible demo settings, not only the SDK.
      await page.locator('#map-legend > summary').click();
      await page.locator('#map-lighting-settings > summary').click();
      const controls = page.locator('#map-lighting-controls');
      await controls.locator('[data-time-mode]').selectOption('dusk');
      assert.equal(await controls.locator('[data-lighting-enabled]').isChecked(), true);
      await controls.locator('[data-lighting-enabled]').focus();
      await page.keyboard.press('Space');
      assert.equal(await controls.locator('[data-lighting-enabled]').isChecked(), false);
      assert.equal(await page.evaluate(() => window.pokecoTestMap!()!.getTimeOfDay().enabled), false);

      for (const layer of ['underwater', 'underground', 'crater', 'otherworld']) {
        await setTime(page, 'night', false);
        await page.evaluate(async layer => {
          const map = window.pokecoTestMap!()!;
          await map.setView(map.views.find(record => record.layer === layer)!.view);
        }, layer);
        await page.waitForLoadState('networkidle');
        await terrainFrame(page);
        const independent = await snapshot(page);
        await setTime(page, 'night', true);
        assert.deepEqual(await snapshot(page), independent, `${layer} lighting is unchanged`);
      }
      assert.deepEqual(errors, []);
      console.log(`Lighting ${width}px DPR 2: four periods, exact off/day pixels, minimap, no tile requests, keyboard, four independent layers`);
    } finally { await page.close(); }
  }

  const auto = await browser.newPage({timezoneId:'UTC',viewport:{width:320,height:760}});
  try {
    await auto.clock.setFixedTime(new Date('2026-01-01T19:59:00Z'));
    await auto.goto(base + '?time=auto&lighting=0#map');
    await auto.waitForFunction(() => window.pokecoTestMap?.());
    const state = () => auto.evaluate(() => window.pokecoTestMap!()!.getTimeOfDay());
    assert.deepEqual(await state(), {mode:'auto',resolved:'dusk',enabled:false});
    await auto.clock.setFixedTime(new Date('2026-01-01T20:00:00Z'));
    await auto.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    assert.deepEqual(await state(), {mode:'auto',resolved:'night',enabled:false});
    await auto.evaluate(() => window.pokecoTestMap!()!.setTimeOfDay('morning',true));
    await auto.goto(base + '#map');
    await auto.waitForFunction(() => window.pokecoTestMap?.());
    assert.deepEqual(await state(), {mode:'morning',resolved:'morning',enabled:true});
    await auto.goto(base + '?light=night#map');
    await auto.waitForFunction(() => window.pokecoTestMap?.());
    assert.equal((await state()).mode,'night');
  } finally { await auto.close(); }

  for (const [locale, hoothoot, pidgey] of [['en', 'Hoothoot', 'Pidgey'], ['zh', '咕咕', '波波'], ['ja', 'ホーホー', 'ポッポ']]) {
    const page = await browser.newPage({ viewport: { width: 900, height: 800 } });
    try {
      await page.goto(base + `?lang=${locale}#map/ecology?location=108&version=15&method=1&time=night&lighting=0&matchTime=1`);
      const records = page.locator('#map-ecology .ecology-records');
      await records.getByRole('link', { name: hoothoot, exact: true }).waitFor();
      assert.equal(await records.getByRole('link', { name: pidgey, exact: true }).count(), 0);
      await records.getByRole('link', { name: hoothoot, exact: true }).click();
      const distribution = page.locator('#dex-pane-distribution');
      await distribution.locator('[data-match-time]').waitFor();
      assert.equal(await distribution.locator('[data-match-time]').isChecked(), true);
      assert.match(page.url(), /time=night/);
      assert.match(page.url(), /lighting=0/);
      await distribution.locator('.ecology-time-settings summary').click();
      await distribution.locator('[data-time-mode]').selectOption('day');
      await distribution.getByText(/当前筛选没有匹配的记录|No records match|条件に一致するデータがありません/).first().waitFor();
      assert.equal(await distribution.locator('.ecology-records .ecology-record').count(), 0);
      assert.match(page.url(), /time=day/);
      await distribution.locator('[data-match-time]').uncheck();
      await distribution.locator('.ecology-records .ecology-record').first().waitFor();
      const back = distribution.locator('a[href^="#map/ecology"]').first();
      await back.click();
      await page.locator('#map-ecology [data-match-time]').waitFor();
      assert.match(page.url(), /time=day/);
      assert.doesNotMatch(page.url(), /matchTime=1/);
      assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.getTimeOfDay()),
        {mode:'day',resolved:'day',enabled:true});
      if (locale === 'en') {
        await page.goto(base + '?lang=en#map/ecology?location=108&version=15&method=1&time=dusk&matchTime=1');
        const note = page.locator('#map-ecology [data-time-filter-note]');
        await note.filter({hasText:/Dusk uses day/}).waitFor();
        await records.getByRole('link',{name:pidgey,exact:true}).waitFor();
        await page.goto(base + '?lang=en#map/ecology?version=1&time=dusk&matchTime=1');
        await note.filter({hasText:/Time data unavailable/}).waitFor();
      }
      console.log(`Time-filtered HeartGold Route 29 and map–Pokédex link (${locale})`);
    } finally { await page.close(); }
  }
} finally {
  await browser.close();
  server.close();
}
