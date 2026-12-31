import assert from 'node:assert/strict';
import { once } from 'node:events';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';
import type * as Sprites from '../typescript/gpu-sprites.ts';
import type * as Encounters from '../typescript/encounter-map.ts';
import type * as Roofs from '../typescript/town-art.ts';
import type { Exterior, OverlayFeature, Point } from '../typescript/atlas-types.ts';
const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = `http://127.0.0.1:${address.port}/`;
const { assets } = JSON.parse(await readFile(new URL('../dist/release.json', import.meta.url), 'utf8'));
const metal = process.argv.includes('--metal');
const browser = await chromium.launch(metal ? { channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu'] } : { args: ['--enable-unsafe-swiftshader'] });
try {
    const page = await browser.newPage({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce' });
    await page.goto(base + '?gpu=1&effects=1&instances=1&lang=en#map');
    await page.waitForFunction(() => !!window.pokecoTestMap?.());
    await terrainFrame(page);
    await page.evaluate(async (assets) => {
        const { drawEncounterPoint } = await import(new URL(assets + '/encounter-map.js', location.href).href) as typeof Encounters;
        const map = window.pokecoTestMap!()!;
        map.presentOverlayPoints('instance-fixture', { instanceKind: 'encounter', draw: drawEncounterPoint, pick: () => { } });
        const features: OverlayFeature[] = Array.from({ length: 128 }, (_, i) => ({ id: `p${i}`, label: `Marker ${i}`, interactive: true, geometry: { type: 'Point', coordinates: map.unproject([150 + (i % 16) * 32, 150 + Math.floor(i / 16) * 35]) }, properties: { count: i % 7 + 1, area: i % 4 === 0 }, style: { markerSize: 7 } }));
        map.setOverlay({ id: 'instance-fixture', view: { kind: 'world' }, features });
        return true;
    }, assets);
    await terrainFrame(page);
    assert.ok(await page.locator('[data-terrain-plane="instances"]').isVisible(), 'Real controller must use the ecology instance plane');
    const selected = await page.evaluate(() => window.pokecoTestMap!()!.queryRenderedFeatures([150, 150]));
    assert.ok(selected.some(ref => ref.namespace === 'instance-fixture' && ref.id === 'p0'));
    await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ instances: false }));
    await terrainFrame(page);
    assert.equal(await page.locator('[data-terrain-plane="instances"]').isVisible(), false);
    assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.queryRenderedFeatures([150, 150])), selected);
    await page.evaluate(() => window.pokecoTestMap!()!.removeOverlay('instance-fixture'));
    // Compare the actual foreground, including streets, signs, and lamps.
    // At 11 CSS pixels per cell these towns use fully visible, small roofs.
    for (const id of ['johto/new-bark-town','kanto/pallet-town','hoenn/littleroot-town','sinnoh/twinleaf-town',
      'johto/cherrygrove-city','kanto/viridian-city','hoenn/petalburg-city','sinnoh/jubilife-city',
      'unova/nuvema-town','unova/striaton-city']) {
        await page.evaluate(id => {
            const map = window.pokecoTestMap!()!;
            map.focusTownExterior(id, { animate: false });
            const town = map.data.townBuildings!.find(t => t.townId === id)!;
            map.setSelection(town.buildings.length >= 5 ? {namespace: 'pokeco', id: town.buildings[0].id} : null);
            const [x,y] = town.world;
            const cell = map.project([x + town.cell,y])[0] - map.project([x,y])[0];
            map.setCamera({center:town.world,scale:map.getState().camera.scale*11/cell}, {animate:false});
            map.setTimeOfDay('night', true);
        }, id);
        await terrainFrame(page);
        const result = await page.evaluate(async () => {
            const map = window.pokecoTestMap!()!;
            const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
            const ctx = canvas.getContext('2d')!;
            const capture = () => ctx.getImageData(0,0,canvas.width,canvas.height).data;
            const before = capture();
            const original = WebGL2RenderingContext.prototype.drawArraysInstanced;
            let draws = 0;
            WebGL2RenderingContext.prototype.drawArraysInstanced = function(...args) {
                draws++;
                original.apply(this,args);
            };
            try {
                map.setTerrainEffects({instances:true});
                await new Promise(done => requestAnimationFrame(() => requestAnimationFrame(done)));
                const after = capture();
                let total = 0, strong = 0;
                for (let i=0;i<before.length;i++) {
                    const delta = Math.abs(before[i]-after[i]);
                    total += delta;
                    if (delta > 32) strong++;
                }
                map.setTerrainEffects({instances:false});
                return {draws, mean: total/before.length, strong: strong/before.length};
            } finally { WebGL2RenderingContext.prototype.drawArraysInstanced = original; }
        });
        console.log(id, result);
        assert.ok(result.draws && result.mean < 1 && result.strong < .005, id);
        await terrainFrame(page);
    }
    // Force real overlap. Whole-screen averages can hide a misplaced roof.
    // The selected lot must stay above/below its neighbours in painter order.
    const overlap = await page.evaluate(async assets => {
        const { createGpuSprites } = await import(new URL(assets + '/gpu-sprites.js', location.href).href) as typeof Sprites;
        const { paintTownExterior } = await import(new URL(assets + '/town-art.js', location.href).href) as typeof Roofs;
        const town = window.pokecoTestMap!()!.data.townBuildings!.find(t => t.townId === 'sinnoh/jubilife-city')!;
        const canvas = document.createElement('canvas');
        canvas.width = 480;
        canvas.height = 240;
        document.body.append(canvas);
        const ctx = canvas.getContext('2d')!;
        ctx.scale(2,2);
        const gpu = createGpuSprites(canvas, () => {});
        if (!gpu) throw Error('Missing roof context');
        const lots = ['#a64f37','#327673','#496d97','#96775c','#bf7432'].map((roofColor,i): Exterior => ({
            sheetId:town.sheetId, ref:{namespace:'pokeco',id:'roof-'+i}, category:'house', names:{zh:'屋',en:'House'},
            center:[town.center[0]+(i-2)*2,town.center[1]], size:[4,4], entrances:[],style:{assetId:'house',roofColor}
        }));
        const draw = gpu.draw.bind(gpu);
        let calls = 0;
        gpu.draw = (items,crop) => {
            if (items.length !== 3) throw Error('Unexpected batch size');
            const ok = draw(items,crop);
            if (ok) calls++;
            return ok;
        };
        function capture(items: Exterior[], batch:boolean) {
            ctx.fillStyle = '#244d52';
            ctx.fillRect(0,0,240,120);
            paintTownExterior(ctx,town,[120,60],12,1,'roof-0',items,undefined,false,batch ? () => gpu : undefined);
            return ctx.getImageData(0,0,480,240).data;
        }
        // Oversize suffix, selected prefix, then both orders reversed.
        lots[4].size = [6.5,4];
        const result = [];
        try {
            for (const order of [lots,[...lots].reverse()]) {
                const expected = capture(order,false);
                const actual = capture(order,true);
                let strong = 0;
                for (let i=0;i<expected.length;i++) if (Math.abs(expected[i]-actual[i])>32) strong++;
                result.push(strong/expected.length);
            }
            gpu.draw = () => false;
            const fallback = capture(lots,true), reference = capture(lots,false);
            const reversed = capture([...lots].reverse(),false);
            const reordered = reference.some((v,i) => Math.abs(v-reversed[i]) > 32);
            return {calls,result,reordered,exact:fallback.every((v,i) => v === reference[i])};
        } finally {
            gpu.destroy();
            canvas.remove();
        }
    },assets);
    console.log('Overlapping selected, batched and oversized roofs',overlap);
    assert.ok(overlap.reordered && overlap.exact && overlap.calls === 2 && overlap.result.every(r => r < .005));
    // The exact original painters supply the atlas sprites. Stress 2,048 entities,
    // compare direct Canvas2D paint to a single WebGL2 instanced draw.
    const results = await page.evaluate(async (assets) => {
        const { createGpuSprites } = await import(new URL(assets + '/gpu-sprites.js', location.href).href) as typeof Sprites;
        const { drawEncounterPoint } = await import(new URL(assets + '/encounter-map.js', location.href).href) as typeof Encounters;
        const { paintRoof } = await import(new URL(assets + '/town-art.js', location.href).href) as typeof Roofs;
        const host = document.createElement('div');
        host.style.cssText = 'position:fixed;left:0;top:0;width:1000px;height:700px;z-index:10000;background:#244d52';
        document.body.append(host);
        const canvas = document.createElement('canvas');
        canvas.style.cssText = 'display:block;width:1000px;height:700px';
        canvas.width = 2000;
        canvas.height = 1400;
        host.append(canvas);
        const ctx = canvas.getContext('2d')!;
        ctx.scale(2, 2);
        const gpu = createGpuSprites(canvas, () => { });
        if (!gpu)
            throw new Error('Instance context unavailable');
        const result = [];
        for (const mode of ['encounters', 'roofs'] as const) {
            const items: Sprites.SpriteInstance[] = Array.from({ length: 2048 }, (_, i) => {
                const x = 15 + (i % 64) * 15, y = 20 + Math.floor(i / 64) * 20, key = `${mode}:${i % 6}`;
                if (mode === 'encounters') {
                    const feature: OverlayFeature = { id: key, geometry: { type: 'Point', coordinates: [0, 0] }, properties: { count: i % 3 + 1, area: i % 2 === 0 }, style: { markerSize: 7 } };
                    return { key, x, y, paint: ctx => drawEncounterPoint(ctx, feature, [0, 0], false) };
                }
                const kind = i % 3 === 0 ? 'house' : i % 3 === 1 ? 'center' : 'gym';
                return { key, x, y, paint: ctx => { ctx.save(); ctx.scale(3.5, 3.5); paintRoof(ctx, { kind, center: [0, 0], size: [5, 4] }, false); ctx.restore(); } };
            });
            const paint = () => { ctx.clearRect(0, 0, 1000, 700); for (const item of items) {
                ctx.save();
                ctx.translate(item.x, item.y);
                item.paint(ctx);
                ctx.restore();
            } };
            paint();
            await new Promise(resolve => requestAnimationFrame(resolve));
            const canvasTimes: number[] = [];
            for (let i = 0; i < 20; i++) {
                const t = performance.now();
                paint();
                canvasTimes.push(performance.now() - t);
            }
            // Exact painter reference for a visual check of the composited instanced pass.
            const reference = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
            ctx.clearRect(0, 0, 1000, 700);
            if (!gpu.draw(items))
                throw new Error('Instance rendering failed');
            const gl = gpu.canvas.getContext('webgl2')!;
            const pixels = new Uint8Array(reference.length);
            gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels);
            let sum = 0;
            for (let y = 0; y < canvas.height; y++)
                for (let x = 0; x < canvas.width; x++) {
                    const a = (y * canvas.width + x) * 4, b = ((canvas.height - y - 1) * canvas.width + x) * 4;
                    const alpha = reference[a + 3] / 255;
                    for (let c = 0; c < 3; c++)
                        sum += Math.abs(reference[a + c] * alpha - pixels[b + c]);
                    sum += Math.abs(reference[a + 3] - pixels[b + 3]);
                }
            const mae = sum / reference.length;
            const before = gpu.diagnostics(), timings: number[] = [];
            for (let i = 0; i < 60; i++) {
                const t = performance.now();
                if (!gpu.draw(items))
                    throw new Error('Instance draw failed');
                timings.push(performance.now() - t);
                await new Promise(resolve => requestAnimationFrame(resolve));
            }
            const after = gpu.diagnostics();
            canvasTimes.sort((a, b) => a - b);
            timings.sort((a, b) => a - b);
            result.push({ mode, entities: items.length, canvasP95: canvasTimes[18], gpuP95: timings[56], draws: after.draws - before.draws, uploads: after.uploads - before.uploads, mae, atlasBytes: after.bytes });
        }
        gpu.destroy();
        host.remove();
        return result;
    }, assets);
    for (const result of results) {
        assert.equal(result.draws, 60);
        assert.equal(result.uploads, 0);
        assert.ok(result.mae < 5, JSON.stringify(result));
        assert.ok(result.atlasBytes <= 16 * 1024 * 1024);
        console.log(JSON.stringify(result));
    }
    console.log('Instance overlay selection and opt-out match the Canvas2D path.');
}
finally {
    await browser.close();
    server.close();
}
