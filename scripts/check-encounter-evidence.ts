import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import type { MapController } from '../typescript/atlas-controller.ts';

declare global { interface Window { pokecoTestMap?: () => MapController | undefined } }

const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = `http://127.0.0.1:${address.port}/`;
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });

try {
  for (const [language, width] of [['en', 1366], ['zh', 360], ['ja', 360]] as const) {
    const page = await browser.newPage({ viewport: { width, height: 850 }, isMobile: width === 360, hasTouch: width === 360, reducedMotion: 'reduce' });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      // The group-only options are a separate evidence scope from exact edition IDs.
      await page.goto(base + `?lang=${language}#pokedex/915?tab=distribution&version=90001&location=828`);
      const distribution = page.locator('#dex-pane-distribution');
      const records = distribution.locator('.ecology-records');
      await records.locator('.ecology-supplemental-source').waitFor();
      await records.locator('.ecology-encounter-details summary').first().click();
      await records.locator('[data-encounter-source="pkhex-sv"]').first().waitFor();
      assert.equal(await distribution.locator('select').first().inputValue(), '90001');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), true);
      const route = distribution.locator('a[href^="#map/ecology"][href*="location=828"]').first();
      await route.click();
      await page.waitForFunction(() => window.pokecoTestMap?.());
      const ecology = page.locator('#map-ecology');
      await ecology.locator('.ecology-records .ecology-supplemental-source').waitFor();
      assert.match(page.url(), /version=90001/);

      await page.goto(base + `?lang=${language}#map/ecology?location=900198&version=53&species=1024`);
      await page.waitForFunction(() => {
        const view = window.pokecoTestMap?.()?.getState().view;
        return view?.kind === 'scene' && view.sceneId === 'sv-area-zero-underdepths';
      });
      await page.locator('#map-ecology .ecology-records .ecology-supplemental-source').waitFor();
      // The surface landmark must leave the DLC underground scene in either edition.
      for (const version of [43, 53]) {
        await page.goto(base + `?lang=${language}#map/ecology?location=900050&version=${version}&species=384`);
        await page.waitForFunction(() => {
          const map = window.pokecoTestMap?.();
          if (!map || map.getState().view.kind !== 'world') return false;
          const anchor = map.renderer.featurePoint('paldea/great-crater-of-paldea');
          const { center } = map.getState().camera;
          return Boolean(anchor && Math.hypot(center[0] - anchor[0], center[1] - anchor[1]) < 1);
        });
        await ecology.locator('.ecology-records .ecology-supplemental-source').waitFor();
      }
      await page.goto(base + `?lang=${language}#map/ecology?location=1085&version=90003`);
      await page.waitForFunction(() => {
        const map = window.pokecoTestMap?.();
        if (!map || map.getState().view.kind !== 'world') return false;
        const anchor = map.renderer.featurePoint('terarium/savanna');
        const { center, scale } = map.getState().camera;
        return Boolean(anchor && scale > 2.65 && Math.hypot(center[0] - anchor[0], center[1] - anchor[1]) < 1);
      });
      await page.locator('#map-ecology .ecology-records .ecology-supplemental-source').waitFor();
      await page.goto(base + `?lang=${language}#pokedex/1009?tab=distribution&version=40&location=900300`);
      await page.locator('#dex-pane-distribution .ecology-records a[href*="community.pokemon.com"]').waitFor();
      await page.locator('#dex-pane-distribution .ecology-records .ecology-encounter-details summary').first().click();
      await page.locator('#dex-pane-distribution [data-encounter-source="reviewed-events"]').waitFor();
      assert.deepEqual(errors, []);
      console.log(`Verified supplemental encounter provenance, national-dex link and DLC scene placements at ${width}px (${language}).`);
    } finally { await page.close(); }
  }
} finally { await browser.close(); server.close(); }
