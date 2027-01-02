// Staged and deployed town audits share the same cameras and assertions.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { TownExterior } from '../typescript/town-buildings.ts';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';

const towns = ['sinnoh/canalave-city','sinnoh/oreburgh-city','sinnoh/sandgem-town','sinnoh/solaceon-town','sinnoh/hearthome-city',
  'kalos/lumiose-city','kalos/anistar-city','kalos/laverre-city','kalos/snowbelle-city',
  'unova/nimbasa-city','unova/icirrus-city','unova/opelucid-city','unova/mistralton-city'];
// A stale release can pass every hit test when it omits the missing roof.
const source: {towns:TownExterior[]} = JSON.parse(readFileSync(new URL('../data/world/town-buildings.json',import.meta.url),'utf8'));
const footprints = (town: TownExterior) => town.buildings.map(({id,center,size})=>({id,center,size}));
const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server,'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = process.argv[2] ?? 'http://127.0.0.1:'+address.port+'/';
const browser = await chromium.launch();
try {
  for (const [width,lang] of [[1366,'zh'],[360,'en'],[320,'ja']] as const) {
    for (const variant of ['black','white']) {
      const page = await browser.newPage({viewport:{width,height:820},hasTouch:width<400,reducedMotion:'reduce'});
      const errors: string[] = [];
      page.on('pageerror', e => errors.push(e.message));
      await page.goto(base+'?lang='+lang+'&unova='+variant+'#map');
      await page.waitForFunction(() => window.pokecoTestMap?.());
      await page.evaluate(() => window.pokecoTestMap!()!.setRoadStyle({mode:'surface'}));
      let checks = 0;
      for (const id of towns) {
        const expected = source.towns.find(t=>t.townId===id)!;
        if (variant === 'white' && !id.startsWith('unova/')) continue;
        const actual = await page.evaluate(id => {
          const town = window.pokecoTestMap!()!.data.townBuildings!.find(t=>t.townId===id);
          return town && {paths:town.paths,buildings:town.buildings.map(({id,center,size})=>({id,center,size}))};
        },id);
        assert.deepEqual(actual,{paths:expected.paths,buildings:footprints(expected)},'Outdated streets or footprints: '+id);
        await page.evaluate(id => {
          const map = window.pokecoTestMap!()!;
          map.setLayerVisibility('places',false);
          map.setLayerVisibility('routes',false);
          map.focusTownExterior(id,{animate:false});
        },id);
        await terrainFrame(page);
        const edition = await page.evaluate(id => window.pokecoTestMap!()!.data.worldSheets.find(s=>s.id===id)!.sheet.edition,expected.sheetId);
        assert.ok((await page.locator('#map-context-label').textContent())?.includes(edition),id+' stale edition');
        const {camera,points} = await page.evaluate(id => {
          const map = window.pokecoTestMap!()!;
          const town = map.data.townBuildings!.find(t=>t.townId===id)!;
          return {camera:map.getState().camera,points:town.buildings.map(b=>({
            id:b.id, pt:map.project(map.renderer.featurePoint(b.id)!),
          }))};
        },id);
        assert.ok(points.length>0);
        // Isolate the roof on restoration and during the hidden pass. Several landmarks
        // share an ID with a route endpoint, which would mask a stale hit.
        for (const [show,night,roads] of [[true,false,true],[true,true,true],[false,true,false],[true,false,false]]) {
          await page.evaluate(({show,night,roads}) => {
            const m = window.pokecoTestMap!()!;
            m.setLayerVisibility('buildings',show);
            m.setLayerVisibility('routes',roads);
            m.setLightingEnabled(night);
            m.setTimeOfDay(night?'night':'day');
          },{show,night,roads});
          await terrainFrame(page);
          const result = await page.evaluate(({points,show}) => {
            const map = window.pokecoTestMap!()!;
            const failures = points.filter(({id,pt}) => map.queryRenderedFeatures(pt).some(f=>f.id===id)!==show);
            return {failures,camera:map.getState().camera};
          },{points,show});
          assert.deepEqual(result.camera,camera);
          assert.deepEqual(result.failures,[],JSON.stringify([id,width,show,result.failures]));
          checks += points.length;
        }
      }
      assert.deepEqual(errors,[]);
      console.log({width,lang,variant,checks});
      await page.close();
    }
  }
} finally { await browser.close(); server.close(); }
