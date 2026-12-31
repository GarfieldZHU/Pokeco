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
const browser = await chromium.launch({args:['--enable-unsafe-swiftshader']});
try {
  const baseline = new Map<string, unknown>();
  for (const mode of ['default','archive','invalid']) {
    const page = await browser.newPage({viewport:{width:760,height:640}, reducedMotion:'reduce'});
    const requests: string[] = [], ranges: number[] = [], errors: string[] = [];
    page.on('pageerror', e => errors.push(e.message));
    page.on('request', r => requests.push(r.url()));
    page.on('response', r => { if (r.url().endsWith('.pmtiles')) ranges.push(r.status()); });
    if (mode === 'invalid') await page.route('**/tiles.pmtiles', route => route.fulfill({status:200,body:'invalid'}));
    await page.goto(base+'?lang=zh'+(mode === 'default' ? '' : '&pmtiles=1')+(mode === 'archive' ? '&gpu=1' : '')+'#map');
    await page.waitForFunction(() => window.pokecoTestMap?.());
    await terrainFrame(page);
    assert.ok(!requests.some(url => /\.pmtiles$|terrain-archive\.js/.test(url)), 'archive loaded at overview');
    for (const [id,x,y] of [['platinum',365,242],['black-white',473,337],['hgss',316,334],['emerald',250,220]] as const) {
      const start = ranges.length;
      await page.evaluate(({id,x,y}) => {
        const map = window.pokecoTestMap!()!, r = map.renderer;
        const s = r.diagnostics().worldSheets.find(sheet => sheet.id === id)!;
        map.setCamera({center:s.project([x+.5,y+.5]),scale:Math.min(12/(r.fitScale*s.cell),r.maxCameraScale)},{animate:false});
      },{id,x,y});
      await terrainFrame(page);
      const tiles = await page.evaluate(async id => {
        const texture = window.pokecoTestMap!()!.renderer.diagnostics().worldSheets.find(s => s.id === id)!.texture!;
        if (texture.failed.size) throw Error([...texture.failed].join());
        const data: Record<string,string> = {};
        for (const [key,image] of texture.cache) {
          if (!key.startsWith('8/')) continue;
          const ctx = new OffscreenCanvas(image.width,image.height).getContext('2d')!;
          ctx.drawImage(image,0,0);
          const pixels = ctx.getImageData(0,0,image.width,image.height).data;
          data[key] = Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',pixels))).join('.');
        }
        return data;
      },id);
      console.log(mode,id,Object.keys(tiles).length,ranges.slice(start));
      assert.ok(Object.keys(tiles).length);
      if (mode === 'default') baseline.set(id,tiles);
      else {
        assert.deepEqual(tiles,baseline.get(id));
        assert.ok(ranges.length > start && ranges.slice(start).every(status => status === (mode === 'archive' ? 206 : 200)));
      }
      assert.equal(requests.some(url => url.includes('/terrain/'+id+'/8/')), mode !== 'archive');
    }
    if (mode === 'default') assert.ok(!requests.some(url => /\.pmtiles$|terrain-archive\.js/.test(url)));
    assert.deepEqual(errors,[]);
    await page.close();
  }
} finally {
  await browser.close();
  server.close();
}
