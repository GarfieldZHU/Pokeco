// Run against the optional local BW pyramid, never the immutable v18 restore.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';

const areas = [
  ['village-bridge',552.5,104.5], ['tubeline-bridge',365.5,91.5],
  ['skyarrow-bridge',484.5,337.5], ['marvelous-bridge',531.5,250.5],
  ['driftveil-drawbridge',331.5,241.5], ['desert-resort',369.5,287.5],
  ['moor-of-icirrus',331.5,111.5], ['lostlorn-forest',486.5,199.5],
] as const;
const server = previewServer();
const browser = await chromium.launch({executablePath: process.env.POKECO_CHROMIUM});
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  await mkdir('target/unova-review',{recursive:true});
  for (const width of [1366,360,320]) for (const gpu of [false,true]) {
    const page = await browser.newPage({viewport:{width,height:820},hasTouch:width<400,reducedMotion:'reduce'});
    const errors: string[] = [];
    const tiles = new Set<string>();
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', response => {
      if (!response.url().includes('/terrain/black-white/')) return;
      if (!response.ok()) errors.push(response.url());
      if (/\/8\/.+\.webp/.test(response.url())) tiles.add(response.url());
    });
    await page.goto('http://127.0.0.1:'+address.port+'/?lang=zh'+(gpu?'&gpu=1':'')+'#map');
    await page.waitForFunction(() => window.pokecoTestMap?.());
    await page.evaluate(() => window.pokecoTestMap!()!.setRoadStyle({mode:'surface'}));
    for (const [i,[id,x,y]] of areas.entries()) {
      await page.evaluate(({x,y,i}) => {
        const map = window.pokecoTestMap!()!, r = map.renderer;
        const s = r.diagnostics().worldSheets.find(s => s.id === 'black-white')!;
        map.setLayerVisibility('buildings', i % 2 !== 0);
        map.setLocale((['zh','en','ja'] as const)[i%3]);
        map.setTimeOfDay(i%2?'night':'day',true);
        map.setCamera({center:s.project([x,y]),scale:Math.min(9/(r.fitScale*s.cell),r.maxCameraScale)}, {animate:false});
      }, {x,y,i});
      await terrainFrame(page);
      const result = await page.evaluate(({x,y}) => {
        const map = window.pokecoTestMap!()!, d = map.renderer.diagnostics();
        const s = d.worldSheets.find(s => s.id === 'black-white')!;
        const origin = document.querySelector('#atlas-canvas')!.getBoundingClientRect();
        for (const control of document.querySelectorAll('.map-hud > *')) {
          const box = control.getBoundingClientRect();
          if (!box.width || !box.height) continue;
          for (const label of d.labelBounds()) {
            const x = origin.left + label.x, y = origin.top + label.y;
            if (x < box.right && x + label.width > box.left && y < box.bottom && y + label.height > box.top)
              throw new Error('Label obscured by ' + control.className);
          }
        }
        return {ids:map.queryRenderedFeatures(map.project(s.project([x,y]))).map(f=>f.id),
          gpu: (d.gpu()?.draws ?? 0)>0, overflow:document.documentElement.scrollWidth>innerWidth};
      }, {x,y});
      if (id.endsWith('bridge')) assert.ok(result.ids.includes('unova/'+id),id+' '+result.ids);
      assert.equal(result.overflow,false);
      if (gpu) assert.ok(result.gpu);
      const clip = await page.locator('#atlas-canvas').boundingBox();
      assert.ok(clip);
      await page.screenshot({clip,path:'target/unova-review/'+width+'-'+(gpu?'gl':'canvas')+'-'+id+'.png'});
    }
    assert.ok(tiles.size,'No Unova L8 imagery loaded');
    assert.deepEqual(errors,[]);
    console.log({width,gpu,tiles:tiles.size,areas:areas.length});
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
