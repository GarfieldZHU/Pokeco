import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';

const server = previewServer();
server.listen(0,'127.0.0.1');
await once(server,'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = process.argv[2] ?? 'http://127.0.0.1:'+address.port+'/';
const browser = await chromium.launch();
try {
  for (const width of [320,360,1366]) {
    const page = await browser.newPage({viewport:{width,height:820}, reducedMotion:'reduce'});
    const lang = width === 320 ? 'ja' : width === 360 ? 'zh' : 'en';
    await page.goto(base+'?wyndon=default&lang='+lang+'#map');
    for (const stage of ['locked','key','postgame']) {
      await Promise.all([page.waitForURL(url => url.searchParams.get('wyndon') === stage),
        page.locator('#wyndon-stage').selectOption(stage)]);
      await page.waitForFunction(() => window.pokecoTestMap?.());
      const tower = page.locator('[data-place-region="galar"][data-place="battle-tower"]').first();
      const name = stage === 'postgame' ? {zh:'对战塔',en:'Battle Tower',ja:'バトルタワー'} : {zh:'洛兹大厦',en:'Rose Tower',ja:'ローズタワー'};
      await page.waitForFunction(text => document.querySelector('[data-place-region="galar"][data-place="battle-tower"]')?.textContent?.includes(text),name[lang]);
      assert.ok((await tower.textContent())?.includes(name[lang]));
    }
    await page.evaluate(() => window.pokecoTestMap!()!.setRoadStyle({mode:'surface'}));
    for (const locale of ['zh','en','ja'] as const) for (const scale of [6,9,10]) {
      await page.evaluate(({locale,scale}) => {
        const map = window.pokecoTestMap!()!, r = map.renderer;
        const sheet = r.diagnostics().worldSheets.find(w => w.id === 'black-white')!;
        map.setLocale(locale);
        map.setCamera({center:sheet.project([473.5,337.5]),scale:scale/(r.fitScale*sheet.cell)},{animate:false});
      },{locale,scale});
      await terrainFrame(page);
      const result = await page.evaluate(() => {
        const map = window.pokecoTestMap!()!, r = map.renderer;
        const sheet = r.diagnostics().worldSheets.find(w => w.id === 'black-white')!;
        const [x,y] = map.project(sheet.project([473.5,337.5]));
        const cell = map.project(sheet.project([474.5,337.5]))[0]-x;
        const blocked = r.diagnostics().labelBounds().some(b => b.y < y+cell*2 && b.y+b.height > y-cell*2
          && [451.5+41/3,492.5-41/3].some(px => {
            const tower = x+(px-473.5)*cell;
            return b.x < tower+.24*cell && b.x+b.width > tower-.24*cell;
          }));
        const label = r.diagnostics().labelBounds().some(b => b.y+b.height < y-2*cell &&
          map.queryRenderedFeatures([b.x+b.width/2,b.y+b.height/2]).some(f=>f.id==='unova/skyarrow-bridge'));
        return {blocked, label, hit:map.queryRenderedFeatures([x,y]).some(f=>f.id==='unova/skyarrow-bridge')};
      });
      assert.deepEqual(result,{blocked:false,label:true,hit:true},[width,locale,scale].join('/'));
    }
    console.log('Wyndon stages and Skyarrow label clearance verified',width);
    await page.close();
  }
} finally { await browser.close(); server.close(); }
