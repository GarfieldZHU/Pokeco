// Exercise both rendering paths against BW or the explicitly staged XY pyramid.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';

const kalos = process.argv.includes('--kalos');
const sheetId = kalos ? 'x-y' : 'black-white';
const output = kalos ? 'target/kalos-review/' : 'target/unova-review/';
const areas = kalos ? [
  ['plaza',448.5,264.5], ['prism-tower',448.5,264.5], ['canal',437.5,258.5],
  ['anistar',753.5,225.5], ['snowbelle',648.5,420.5], ['coumarine',366.5,133.5],
  ['laverre',492.5,170.5], ['station',473.5,264.5],
] as const : [
  ['village-bridge',552.5,104.5], ['tubeline-bridge',365.5,91.5],
  ['skyarrow-bridge',484.5,337.5], ['marvelous-bridge',531.5,250.5],
  ['driftveil-drawbridge',331.5,241.5], ['desert-resort',369.5,287.5],
  ['undella-bay',807.5,220.5], ['moor-of-icirrus',305.5,81.5], ['lostlorn-forest',486.5,199.5],
] as const;
const server = previewServer();
const browser = await chromium.launch({executablePath: process.env.POKECO_CHROMIUM});
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = process.argv.find(arg => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:'+address.port+'/';
  await mkdir(output,{recursive:true});
  for (const width of [1366,360,320]) for (const gpu of [false,true]) {
    const page = await browser.newPage({viewport:{width,height:820},hasTouch:width<400,reducedMotion:'reduce'});
    const errors: string[] = [];
    const tiles = new Set<string>();
    page.on('pageerror', e => errors.push(e.message));
    page.on('response', response => {
      if (!response.url().includes('/terrain/'+sheetId+'/')) return;
      if (!response.ok()) errors.push(response.url());
      if (/\/8\/.+\.webp/.test(response.url())) tiles.add(response.url());
    });
    await page.goto(base+'?lang=zh'+(gpu?'&gpu=1':'')+'#map');
    await page.waitForFunction(() => window.pokecoTestMap?.());
    await page.evaluate(() => window.pokecoTestMap!()!.setRoadStyle({mode:'surface'}));
    for (const [i,[id,x,y]] of areas.entries()) {
      await page.evaluate(({x,y,i,sheetId}) => {
        const map = window.pokecoTestMap!()!, r = map.renderer;
        const s = r.diagnostics().worldSheets.find(s => s.id === sheetId)!;
        map.setLayerVisibility('buildings', i % 2 !== 0);
        map.setLocale((['zh','en','ja'] as const)[i%3]);
        map.setTimeOfDay(i%2?'night':'day',true);
        map.setCamera({center:s.project([x,y]),scale:Math.min((sheetId === 'x-y' ? 14 : 9)/(r.fitScale*s.cell),r.maxCameraScale)}, {animate:false});
      }, {x,y,i,sheetId});
      await terrainFrame(page);
      const result = await page.evaluate(({x,y,sheetId}) => {
        const map = window.pokecoTestMap!()!, d = map.renderer.diagnostics();
        const s = d.worldSheets.find(s => s.id === sheetId)!;
        const origin = document.querySelector('#atlas-canvas')!.getBoundingClientRect();
        for (const control of document.querySelectorAll('.map-hud > *, .map-caption, .atlas-minimap')) {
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
      }, {x,y,sheetId});
      if (id === 'prism-tower') assert.ok(result.ids.includes('kalos/prism-tower'));
      if (id.endsWith('bridge')) assert.ok(result.ids.includes('unova/'+id),id+' '+result.ids);
      assert.equal(result.overflow,false);
      if (gpu) assert.ok(result.gpu);
      const clip = await page.locator('#atlas-canvas').boundingBox();
      assert.ok(clip);
      await page.screenshot({clip,path:output+width+'-'+(gpu?'gl':'canvas')+'-'+id+'.png'});
      if (id === 'moor-of-icirrus') {
        const layer = 'terrain:unova-winter';
        const toggle = page.locator('input[data-layer="'+layer+'"]');
        assert.equal(await toggle.isChecked(),false);
        await page.evaluate(() => {
          const m = window.pokecoTestMap!()!;
          m.setTimeOfDay('day',false);
          m.setLayerVisibility('places',false);
          m.setLayerVisibility('routes',false);
        });
        await terrainFrame(page);
        const sample = () => page.evaluate(() => {
          const m = window.pokecoTestMap!()!;
          const s = m.renderer.diagnostics().worldSheets.find(s=>s.id==='black-white')!;
          const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
          const [x,y] = m.project(s.project([311,84]));
          const dpr = canvas.width/canvas.getBoundingClientRect().width;
          return {color:Array.from(canvas.getContext('2d')!.getImageData(x*dpr,y*dpr,1,1).data),camera:m.getState().camera};
        });
        const normal = await sample();
        for (const enabled of [true,false]) {
          if (enabled) {
            const legend = page.locator('#map-legend > summary');
            await legend.click();
            await page.locator('details:has(> #view-layers) > summary').click();
            await toggle.waitFor({state:'visible',timeout:5000});
            if (width < 400) await toggle.tap();
            else await toggle.press('Space');
            await legend.click();
          } else await page.evaluate(layer => window.pokecoTestMap!()!.setLayerVisibility(layer,false),layer);
          await terrainFrame(page);
          const result = await sample();
          assert.equal(await toggle.isChecked(),enabled);
          assert.deepEqual(result.camera,normal.camera);
          if (enabled) {
            assert.ok(result.color[2] > normal.color[2]+30, JSON.stringify([width,gpu,normal,result]));
            await page.screenshot({clip,path:output+width+'-'+(gpu?'gl':'canvas')+'-winter.png'});
          } else assert.deepEqual(result.color,normal.color);
        }
        await page.evaluate(() => {
          const m=window.pokecoTestMap!()!;
          m.setLayerVisibility('places',true);
          m.setLayerVisibility('routes',true);
        });
      }
    }
    // Probe the actual roof and lower rail pass at a fixed camera. Keep labels
    // out of the sample so a locale change cannot satisfy the color checks.
    if (!kalos) for (const village of [true,false]) {
      await page.evaluate(village => {
        const map = window.pokecoTestMap!()!, r = map.renderer;
        const s = r.diagnostics().worldSheets.find(s => s.id === 'black-white')!;
        map.setTimeOfDay('day',false);
        map.setLayerVisibility('places',false);
        map.setCamera({center:s.project(village ? [547,102] : [357,92]),
          scale:Math.min(18/(r.fitScale*s.cell),r.maxCameraScale)}, {animate:false});
      },village);
      for (const visible of [true,false,true]) {
        await page.evaluate(v => window.pokecoTestMap!()!.setLayerVisibility('buildings',v),visible);
        await terrainFrame(page);
        const pixels = await page.evaluate(village => {
          const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
          const ctx = canvas.getContext('2d')!;
          const bytes = ctx.getImageData(canvas.width/2-70,canvas.height/2-32,140,64).data;
          const [r,g,b] = village ? [151,85,64] : [55,67,74];
          let count = 0;
          for (let i=0;i<bytes.length;i+=4)
            if (bytes[i] === r && bytes[i+1] === g && bytes[i+2] === b) count++;
          return count;
        },village);
        assert.equal(pixels > 10, !village || visible, JSON.stringify({width,gpu,village,visible,pixels}));
      }
      await page.locator('#atlas-canvas').screenshot({path:output+width+'-'+(gpu?'gl':'canvas')+(village?'-roofs':'-rails')+'.png'});
    }
    // Check the actual facade pass independent of changes in the sky tint.
    const count = await page.evaluate(async sheetId => {
      const map = window.pokecoTestMap!()!;
      map.setLayerVisibility('buildings',true);
      map.setLayerVisibility('places',false);
      map.setTimeOfDay('night',true);
      const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
      const ctx = canvas.getContext('2d')!;
      const frame = () => new Promise<void>(done => requestAnimationFrame(() => done()));
      const groups = map.data.townBuildings!.filter(t => t.sheetId === sheetId);
      let checked = 0;
      for (const town of groups) {
        map.focusTownExterior(town.townId,{animate:false});
        await frame();
        for (let i = 0; i < 240 && map.renderer.diagnostics().busy(); i++) await frame();
        await frame();
        const lots = town.buildings.map(b => {
          const p = map.renderer.featurePoint(b.id)!;
          const [x,y] = map.project(p);
          const cell = map.project([p[0]+town.cell,p[1]])[0]-x;
          const w = b.size[0]*cell, h = b.size[1]*cell;
          const capture = () => ctx.getImageData(x-w/2,y-h/2,w,h).data;
          return {id:b.id,key:{sheetId:town.sheetId,ref:{namespace:'pokeco',id:b.id}},capture,lit:capture()};
        });
        map.updateBuildings(lots.map(({key}) => ({op:'patch',key,changes:{style:{lights:[]}}})));
        await frame(); await frame();
        for (const lot of lots) {
          const dark = lot.capture();
          if (!lot.lit.some((v,i) => v > dark[i]+12)) throw new Error('No window light at '+lot.id);
          checked++;
        }
        map.updateBuildings(lots.map(({key}) => ({op:'reset',key})));
        await frame(); await frame();
        for (const lot of lots) {
          const restored = lot.capture();
          if (lot.lit.some((v,i) => v !== restored[i])) throw new Error('Light reset changed '+lot.id);
        }
      }
      return {towns:groups.length,checked};
    },sheetId);
    assert.ok(count.towns >= (kalos ? 16 : 13) && count.checked >= (kalos ? 54 : 39));
    assert.ok(tiles.size,'No '+sheetId+' L8 imagery loaded');
    assert.deepEqual(errors,[]);
    console.log({width,gpu,tiles:tiles.size,areas:areas.length,...count});
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
