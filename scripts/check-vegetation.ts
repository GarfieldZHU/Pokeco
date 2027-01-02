import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';
import survey from '../data/world/vegetation.json' with { type: 'json' };

const server = previewServer();
const browser = await chromium.launch();
const layer = 'terrain:vegetation';
try {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  for (const [width, lang, label] of [[1024,'en','Grass & flowers'],[360,'zh','草丛与花田'],[320,'ja','草むらと花畑']] as const) {
    const page = await browser.newPage({viewport:{width,height:780},reducedMotion:'reduce',hasTouch:width < 400});
    const errors: string[] = [];
    let requests = 0;
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => { if (r.url().endsWith('/vegetation.js')) requests++; });
    await page.goto('http://127.0.0.1:'+address.port+'/?lang='+lang+(width===360?'&gpu=1':'')+'#map');
    await page.waitForFunction(() => !!window.pokecoTestMap?.());
    const input = page.locator('[data-layer="'+layer+'"]');
    assert.equal(await input.isChecked(), false);
    assert.equal(await input.evaluate(e => e.parentElement?.textContent), label);
    const toggle = async (visible:boolean, id = layer) => {
      await page.evaluate(({layer,visible}) => window.pokecoTestMap!()!.setLayerVisibility(layer,visible), {layer:id,visible});
      await terrainFrame(page);
    };
    // Compare the same small viewport in place, with no HUD or label pixels.
    const sample = () => page.evaluate(() => {
      const c = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
      return Array.from(c.getContext('2d')!.getImageData(Math.floor(c.width/2)-28,Math.floor(c.height/2)-28,56,56).data);
    });
    for (const [i,row] of [survey[6],...survey].entries()) {
      const [, , x,y] = row.patches[0];
      assert.ok(typeof x === 'number' && typeof y === 'number');
      await page.evaluate(async ({sheetId,x,y,world}) => {
        const m = window.pokecoTestMap!()!;
        if (!world) await m.setView({kind:'region',sheetId});
        const sheet = m.renderer.diagnostics().worldSheets.find(s=>s.id===sheetId)!;
        const center: [number,number] = [x+.5,y+.5];
        m.setCamera({center:world ? sheet.project(center) : center,scale:world ? 95 : 30},{animate:false});
        m.setLayerVisibility('places',false);
      },{sheetId:row.sheet,x,y,world:i===0});
      await terrainFrame(page);
      const before = await sample();
      if (!i) {
        assert.equal(requests,0);
        await page.locator('#map-legend > summary').click();
        await page.locator("details:has(> #view-layers) > summary").click();
        await input.focus();
        await Promise.all([page.waitForResponse(r=>r.url().endsWith('/vegetation.js')),page.keyboard.press('Space')]);
        await page.locator('#map-legend > summary').click();
        await terrainFrame(page);
      } else await toggle(true);
      const after = await sample();
      assert.ok(after.some((v,k)=>Math.abs(v-before[k])>8), row.route+' invisible '+width+' #'+i);
      if (i === 1) {
        await toggle(false,'terrain:textures');
        const simplified = await sample();
        assert.ok(simplified.some((v,k)=>v!==after[k]));
        await toggle(false,'terrain');
        const hidden = await sample();
        await toggle(false);
        assert.deepEqual(await sample(),hidden);
        await toggle(true,'terrain');
        await toggle(true,'terrain:textures');
      } else await toggle(false);
      assert.ok((await sample()).every((v,k)=>v===before[k]),row.route+' did not restore');
    }
    assert.equal(requests,1);
    assert.deepEqual(errors,[]);
    assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth),width);
    await page.close();
    console.log('Vegetation round trips', width, survey.length+1);
  }
} finally {
  await browser.close();
  server.close();
}
