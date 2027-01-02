import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';
import type { AtlasClient } from '../typescript/atlas-client.ts';

const server = previewServer();
const browser = await chromium.launch();
try {
  server.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = process.argv.find(arg => arg.startsWith('--base='))?.slice(7) ?? 'http://127.0.0.1:'+address.port+'/';
  for (const [width, lang] of [[320,'ja'],[360,'zh'],[1366,'en']] as const) {
    const page = await browser.newPage({ viewport:{width,height:820} });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    await page.goto(base+'?unova=both&lang='+lang+'#map');
    const picker = page.locator('#unova-edition');
    for (const variant of ['black','black-market','white']) {
      await Promise.all([page.waitForURL(url => url.searchParams.get('unova') === variant),picker.selectOption(variant)]);
      await page.waitForFunction(() => window.pokecoTestMap?.()?.data.townBuildings?.some(t =>
        ['unova/black-city','unova/white-forest'].includes(t.townId)));
      await terrainFrame(page);
      const state = await page.evaluate(async variant => {
        const map = window.pokecoTestMap!()!;
        const client = (map as unknown as {client: AtlasClient}).client;
        const active = variant === 'white' ? 'unova/white-forest' : 'unova/black-city';
        const inactive = variant === 'white' ? 'unova/black-city' : 'unova/white-forest';
        const town = map.data.townBuildings!.find(t => t.townId === active)!;
        const sheet = map.data.worldSheets.find(w => w.id === 'black-white')!.sheet;
        const ref = await client.getFeature({namespace:'pokeco',id:active});
        if (!ref) throw Error(active);
        for (const text of Object.values(ref.names)) {
          if (!(await client.search({text})).items.some(f => f.ref.id === active)) throw Error(text);
        }
        const stale = await client.getFeature({namespace:'pokeco',id:inactive});
        const route = await client.planRoute({edition:'black-white',from:active,to:'unova/r14-variant'});
        if (route.status !== 'verified') throw Error('Active road blocked');
        await client.planRoute({edition:'black-white',from:inactive,to:'unova/r14-variant',
          prerequisites:['white-only','black-only']}).then(() => { throw Error('Inactive route allowed'); },
          error => { if (error.code !== 'NOT_MAPPED') throw error; });
        const regional = await client.loadView({kind:'region',sheetId:'black-white'});
        if (regional.kind !== 'region' || regional.sheet.places.some(p=>p.id===inactive)) throw Error('Regional mismatch');
        const frame = () => new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        const ids = town.buildings.map(b=>b.id);
        const hit = () => ids.map(id => map.queryRenderedFeatures(map.project(map.renderer.featurePoint(id)!)).some(f=>f.id===id));
        map.setTimeOfDay('night',true);
        await frame(); await frame();
        const night = hit();
        map.setLayerVisibility('buildings',false);
        await frame(); await frame();
        const hidden = town.buildings.some(b=>map.queryRenderedFeatures(map.project(
          [town.world[0]+b.center[0]*town.cell,town.world[1]+b.center[1]*town.cell])).some(f=>ids.includes(f.id)));
        map.setLayerVisibility('buildings',true);
        await frame(); await frame();
        return {ids, night, hidden, restored:hit(), stale:!!stale || sheet.places.some(p=>p.id===inactive),
          approaches:sheet.segments.filter(s=>s.points.some(([x,y])=>x===689 && y===306)).length,
          overflow:document.documentElement.scrollWidth>innerWidth};
      },variant);
      console.log(width,variant,state);
      assert.equal(state.stale || state.hidden || state.overflow,false);
      assert.equal(state.approaches,2);
      assert.ok(state.night.every(Boolean) && state.restored.every(Boolean));
      assert.equal(state.ids.some(id=>id.endsWith('-market')),variant==='black-market');
      assert.equal(state.ids.some(id=>id.endsWith('-mayor')),variant==='white');
      assert.equal(state.ids.length,variant==='black'?1:2);
    }
    await page.reload();
    await picker.waitFor({state:'attached'});
    assert.equal(await picker.inputValue(),'white');
    await page.goBack();
    await picker.waitFor({state:'attached'});
    assert.equal(await picker.inputValue(),'black-market');
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
