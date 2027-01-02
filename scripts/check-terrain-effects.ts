import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { chromium, firefox, webkit, type Page } from 'playwright';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';
import type { Point } from '../typescript/atlas-types.ts';
declare global {
    interface Window {
        terrainContextLoss?: WEBGL_lose_context;
    }
}
const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const base = process.argv.find(arg => arg.startsWith('--base='))?.slice(7) ?? `http://127.0.0.1:${address.port}/`;
const metal = process.argv.includes('--metal');
const output = process.argv.find(arg => arg.startsWith('--output='))?.slice(9);
if (output)
    await mkdir(output, { recursive: true });
const engine = process.argv.find(arg => arg.startsWith('--browser='))?.slice(10) ?? 'chromium';
const browser = engine === 'firefox' ? await firefox.launch() : engine === 'webkit' ? await webkit.launch() : await chromium.launch(metal ? { channel: 'chromium', args: ['--use-angle=metal', '--enable-gpu'] } : { args: ['--enable-unsafe-swiftshader'] });
const dist = new URL('../dist/', import.meta.url);
const release = JSON.parse(await readFile(new URL('release.json', dist), 'utf8'));
const assets = new URL(release.assets + '/', dist);
const fieldBytes = (await stat(new URL('field-hgss-new-bark.gz', assets))).size;
const l32 = Array.from({ length: 16 }, (_, i) => `terrain/hgss/closeup/32/${(288 * 32) + (i % 4) * 512}-${(288 * 32) + Math.floor(i / 4) * 512}.webp`);
const bakedBytes = (await Promise.all(l32.map(path => stat(new URL(path, assets))))).reduce((sum, item) => sum + item.size, 0);
const l8 = [2048, 2560].flatMap(x => [2048, 2560].map(y => `terrain/hgss/8/${x}-${y}.webp`));
const coarseBytes = (await Promise.all(l8.map(path => stat(new URL(path, assets))))).reduce((sum, item) => sum + item.size, 0);
console.log(JSON.stringify({ fieldBytes, bakedBytes, coarseBytes, fieldRatio: fieldBytes / bakedBytes, compactRatio: (coarseBytes + fieldBytes) / bakedBytes }));
async function open(mobile: boolean, compact = false, gpu = true) {
    const page = await browser.newPage({ viewport: { width: mobile ? 360 : 1280, height: mobile ? 800 : 900 }, deviceScaleFactor: 2, reducedMotion: 'reduce', hasTouch: mobile, isMobile: mobile && engine !== 'firefox' });
    const errors: string[] = [];
    const shell: Promise<number>[] = [];
    let initial = true;
    const fieldRequests: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    page.on('response', response => {
        const path = new URL(response.url()).pathname;
        if (path.includes('/field-'))
            fieldRequests.push(path);
        if (initial && response.ok() && !path.includes('/terrain/') && !path.includes('/field-'))
            shell.push(response.body().then(body => /\.(png|webp)$/.test(path) ? body.length : gzipSync(body, { level: 9 }).length));
    });
    await page.goto(base + `?lang=en&effects=1${gpu ? '&gpu=1' : ''}${compact ? '' : '&closeup=1'}#map`);
    await page.waitForFunction(() => !!window.pokecoTestMap?.());
    await terrainFrame(page);
    initial = false;
    const bytes = (await Promise.all(shell)).reduce((sum, n) => sum + n, 0);
    assert.ok(bytes < 250 * 1024, `effects shell ${bytes} exceeds 250 KiB`);
    return { page, errors, bytes, fieldRequests };
}
async function camera(page: Page, id: string, point: Point, scale: number) {
    await page.evaluate(({ id, point, scale }) => { const map = window.pokecoTestMap!()!; const sheet = map.renderer.diagnostics().worldSheets.find(s => s.id === id)!; map.setCamera({ center: sheet.project(point), scale }, { animate: false }); }, { id, point, scale });
    await terrainFrame(page);
}
async function fieldReady(page: Page, key: string) {
    await page.waitForFunction(key => window.pokecoTestMap!()!.renderer.diagnostics().gpu()?.effects?.fieldKeys.includes(key), key);
    await terrainFrame(page);
}
async function alignStack(page: Page) {
    // Chromium can resample a fractional CSS origin differently after
    // promoting an animated layer. Align the entire stack as one unit
    // for the pixel comparison, preserving relative plane positions.
    await page.locator('#atlas-canvas').evaluate(canvas => {
        const {x, y} = canvas.getBoundingClientRect();
        // Keep the same compositing layer before and after the first water draw.
        canvas.parentElement!.style.willChange = 'transform';
        canvas.parentElement!.style.translate = `${Math.round(x) - x}px ${Math.round(y) - y}px`;
    });
    await terrainFrame(page);
}
async function snap(page: Page, name?: string) {
    const box = await page.locator('#atlas-canvas').boundingBox();
    assert.ok(box);
    // Fractional CSS positions in separate Firefox contexts can differ by
    // less than half a device pixel. Snap to the DPR2 grid before clipping.
    const snapEdge = (n: number) => Math.round(n * 2) / 2;
    const clip = { x: snapEdge(box.x), y: snapEdge(box.y), width: snapEdge(box.width), height: snapEdge(box.height) };
    const png = await page.screenshot({ clip, scale: 'device' });
    if (output && name) await writeFile(resolve(output, name + '.png'), png);
    return png;
}
async function diff(page: Page, a: Buffer, b: Buffer) {
    return page.evaluate(async ([a, b]) => {
        async function pixels(data: string) { const image = await createImageBitmap(await (await fetch('data:image/png;base64,' + data)).blob()); const canvas = document.createElement('canvas'); canvas.width = image.width; canvas.height = image.height; const ctx = canvas.getContext('2d')!; ctx.drawImage(image, 0, 0); image.close(); return ctx.getImageData(0, 0, canvas.width, canvas.height).data; }
        const [x, y] = await Promise.all([pixels(a), pixels(b)]);
        if (x.length !== y.length)
            throw new Error('Screenshot dimensions differ');
        let total = 0, big = 0, change = 0, peak = 0, lumA = 0, lumB = 0;
        for (let i = 0; i < x.length; i += 4) {
            const delta = Math.max(Math.abs(x[i] - y[i]), Math.abs(x[i + 1] - y[i + 1]), Math.abs(x[i + 2] - y[i + 2]));
            total += delta;
            peak = Math.max(peak, delta);
            if (delta > 20)
                big++;
            if (delta > 1)
                change++;
            lumA += (x[i] + x[i + 1] + x[i + 2]) / 3;
            lumB += (y[i] + y[i + 1] + y[i + 2]) / 3;
        }
        const count = x.length / 4;
        return { peak, mean: total / count, changed: change / count, strong: big / count, luminance: [lumA / count, lumB / count] };
    }, [a.toString('base64'), b.toString('base64')]);
}
async function landAndWater(page: Page, a: Buffer, b: Buffer, [left, top]: Point = [352, 308]) {
    const mask = gunzipSync(await readFile(new URL('field-hgss-water.gz', assets)));
    const samples: { point: Point; water: boolean; waterfall: boolean; bank: boolean }[] = [];
    for (let y = top; y < top + 23; y++) for (let x = left; x < left + 29; x++) {
        const i = (y * 768 + x) * 3;
        const wet = mask[i] > 200;
        const bank = mask[i + 2] > mask[i];
        const dry = mask[i] === 0 && [-769, -768, -767, -1, 1, 767, 768, 769].every(d => mask[i + d * 3] === 0);
        if (bank || wet || dry) samples.push({ bank, point: [x + .5, y + .5], water: wet, waterfall: mask[i + 1] > 128 });
    }
    return page.evaluate(async ({samples, a, b}) => {
        const map = window.pokecoTestMap!()!, sheet = map.renderer.diagnostics().worldSheets.find(s=>s.id==='hgss')!;
        async function image(data:string){const bmp=await createImageBitmap(await(await fetch('data:image/png;base64,'+data)).blob());const c=document.createElement('canvas');c.width=bmp.width;c.height=bmp.height;const ctx=c.getContext('2d')!;ctx.drawImage(bmp,0,0);bmp.close();return {data:ctx.getImageData(0,0,c.width,c.height).data,width:c.width,height:c.height};}
        const [first,second]=await Promise.all([image(a),image(b)]);const canvas=document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
        const result={bank:0,bankChanged:0,land:0,landChanged:0,water:0,waterChanged:0,falls:0,fallsChanged:0};
        for(const sample of samples){const [x,y]=map.project(sheet.project(sample.point));const px=Math.round(x*first.width/canvas.clientWidth),py=Math.round(y*first.height/canvas.clientHeight);if(px<1||py<1||px>=first.width-1||py>=first.height-1)continue;
            const p=(py*first.width+px)*4;const delta=Math.max(...[0,1,2].map(c=>Math.abs(first.data[p+c]-second.data[p+c])));
            if(sample.bank){result.bank++;if(delta>2)result.bankChanged++;}
            else if(sample.water){result.water++;if(delta>1)result.waterChanged++;}else{result.land++;if(delta>2)result.landChanged++;}
            if(sample.waterfall){result.falls++;if(delta>1)result.fallsChanged++;}
        }return result;
    },{samples,a:a.toString('base64'),b:b.toString('base64')});
}
const stats = (page: Page) => page.evaluate(() => window.pokecoTestMap!()!.renderer.diagnostics().gpu());
try {
    for (const mobile of process.argv.includes('--narrow-only') ? [true] : [false, true]) {
        const { page, errors, bytes, fieldRequests } = await open(mobile);
        try {
            // Start from identical day/off presentation; introduce each feature independently.
            await camera(page, 'hgss', [365, 318], 38);
            await page.evaluate(() => window.pokecoTestMap!()!.renderer.redraw());
            await terrainFrame(page);
            await alignStack(page);
            const daylight = await snap(page, mobile ? 'falls-day-mobile' : 'falls-day');
            await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ water: true }));
            await fieldReady(page, 'hgss-water');
            const still = await snap(page);
            const wetDiff = await diff(page, daylight, still);
            assert.ok(wetDiff.changed > .005 && wetDiff.mean < 4 && wetDiff.strong < .015, `Water mask quality ${JSON.stringify(wetDiff)}`);
            if (!mobile) {
                const maskQuality = await landAndWater(page, daylight, still);
                assert.ok(maskQuality.land > 10 && maskQuality.landChanged / maskQuality.land < .03 && maskQuality.waterChanged > 10 && maskQuality.fallsChanged > 0, JSON.stringify(maskQuality));
                console.log(JSON.stringify({ maskQuality }));
            }
            const first = await stats(page);
            assert.ok(first?.effects);
            await page.waitForTimeout(200);
            assert.equal((await stats(page))?.effects?.animatedFrames, first.effects.animatedFrames, 'Reduced motion freezes water');
            // Separate water-only restoration from the later night-grade round trip.
            await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ water: false }));
            await terrainFrame(page);
            const dryAgain = await diff(page, daylight, await snap(page));
            console.log(JSON.stringify({waterOnlyOff:dryAgain}));
            if (engine === 'chromium') assert.equal(dryAgain.peak, 0, 'Water-only toggle must restore exact Chromium pixels');
            else assert.ok(dryAgain.mean < .5 && dryAgain.strong < .001);
            await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ water: true }));
            await fieldReady(page,'hgss-water');
            await page.emulateMedia({ reducedMotion: 'no-preference' });
            await page.waitForFunction(() => window.pokecoTestMap!()!.renderer.diagnostics().gpu()!.effects!.animatedFrames > 2);
            const warm = await stats(page);
            assert.ok(warm?.effects);
            const frameTimes = await page.evaluate(async () => { const times: number[] = []; let last = performance.now(); for (let i = 0; i < 50; i++) {
                await new Promise<void>(done => requestAnimationFrame(() => done()));
                const now = performance.now();
                if (i >= 5)
                    times.push(now - last);
                last = now;
            } return times.sort((a, b) => a - b); });
            const animated = await stats(page);
            assert.ok(animated?.effects);
            const replay = animated.effects.animatedFrames - warm.effects.animatedFrames;
            assert.ok(replay > 3);
            assert.equal(animated.renderedFrames, warm.renderedFrames, 'Water motion must reuse all Canvas foreground/backing draws');
            assert.equal(animated.uploads, warm.uploads);
            assert.equal(animated.effects.fieldUploads, warm.effects.fieldUploads);
            const motionDiff = await diff(page, still, await snap(page));
            assert.ok(motionDiff.changed > .005, 'Water should visibly animate');
            await page.emulateMedia({ reducedMotion: 'reduce' });
            await terrainFrame(page);
            await page.evaluate(() => { const map = window.pokecoTestMap!()!; map.setTerrainEffects({ water: false }); map.setTimeOfDay('night'); map.setLightingEnabled(true); });
            await terrainFrame(page);
            const night = await snap(page, mobile ? 'falls-night-mobile' : 'falls-night');
            const lightDiff = await diff(page, daylight, night);
            assert.ok(lightDiff.luminance[1] < lightDiff.luminance[0] * .84, `Night grade ${JSON.stringify(lightDiff)}`);
            await page.evaluate(() => { const map=window.pokecoTestMap!()!; map.setLightingEnabled(false); map.renderer.redraw(); });
            await terrainFrame(page);
            const disabled = await diff(page, daylight, await snap(page, mobile ? 'falls-disabled-mobile' : 'falls-disabled'));
            // The compositor can differ by a few quantization levels on mobile.
            // Check the actual GL switches as well as the displayed RGB values.
            const off = await page.evaluate(() => {
                const gl = document.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]')!.getContext('webgl2')!;
                const program = gl.getParameter(gl.CURRENT_PROGRAM)!;
                return ['grade', 'wetEnabled', 'fieldEnabled'].flatMap(name => {
                    const value = gl.getUniform(program, gl.getUniformLocation(program, name)!);
                    return typeof value === 'number' ? [value] : Array.from(value as Float32Array);
                });
            });
            assert.deepEqual(off, [0, 0, 0, 0]);
            assert.ok(disabled.mean < .5 && disabled.strong < .001, `Opt-out must restore the original terrain: ${JSON.stringify(disabled)}`);
            await camera(page, 'hgss', [316, 334], 65);
            const baked = await snap(page);
            if (!mobile) {
                await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ water: true }));
                await fieldReady(page, 'hgss-water');
                const bank = await landAndWater(page, baked, await snap(page, 'new-bark-water'), [306, 324]);
                assert.ok(bank.bankChanged > 2 && bank.landChanged / bank.land < .03, JSON.stringify(bank));
                assert.equal(fieldRequests.filter(path => path.endsWith('field-hgss-water.gz')).length, 1);
                console.log(JSON.stringify({ bank }));
                await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ water: false }));
            }
            await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ semanticFields: true }));
            await fieldReady(page, 'hgss-new-bark');
            const hybrid = await snap(page, mobile ? 'field-mobile' : 'field');
            const fieldDiff = await diff(page, baked, hybrid);
            assert.ok(fieldDiff.changed > .005 && fieldDiff.mean < 5 && fieldDiff.strong < .025, `Semantic field quality ${JSON.stringify(fieldDiff)}`);
            await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ palette: { grassInk: '#ba91e5' } }));
            await terrainFrame(page);
            assert.ok((await diff(page, hybrid, await snap(page))).changed > .02, 'Custom palette must reach the field shader');
            await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ palette: {} }));
            await terrainFrame(page);
            assert.ok((await diff(page, hybrid, await snap(page))).mean < .2, 'Resetting palette must restore field colors');
            const final = await stats(page);
            assert.ok(final?.effects && final.effects.globalFieldBytes <= 16 * 1024 * 1024);
            if (!mobile) {
                const compact = await open(false, true);
                try {
                    await camera(compact.page, 'hgss', [316, 334], 65);
                    await alignStack(compact.page);
                    await compact.page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ semanticFields: true }));
                    await fieldReady(compact.page, 'hgss-new-bark');
                    const compactDiff = await diff(compact.page, baked, await snap(compact.page, 'field-compact'));
                    console.log(JSON.stringify({ compactDiff, compactQualityGate: compactDiff.mean < 5 && compactDiff.strong < .025 }));
                    if (process.argv.includes('--audit-compact')) {
                        await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({semanticFields:false}));
                        const { compactTerrainAudit } = await import('./compact-terrain-audit.ts');
                        await compactTerrainAudit(page, compact.page, gunzipSync(await readFile(new URL('field-hgss-new-bark.gz', assets))), snap);
                        await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({semanticFields:true}));
                        await fieldReady(page, 'hgss-new-bark');
                    }
                    assert.deepEqual(compact.errors, []);
                }
                finally {
                    await compact.page.close();
                }
                await page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>('[data-terrain-plane="tiles"]')!; window.terrainContextLoss = c.getContext('webgl2')!.getExtension('WEBGL_lose_context')!; window.terrainContextLoss.loseContext(); });
                await page.waitForFunction(() => getComputedStyle(document.querySelector('[data-terrain-plane="tiles"]')!).display === 'none');
                await terrainFrame(page);
                assert.equal((await stats(page))?.effects?.fieldBytes, 0);
                await page.evaluate(() => window.terrainContextLoss!.restoreContext());
                await fieldReady(page, 'hgss-new-bark');
            }
            if (!mobile) {
                // Both Sinnoh and Unova now ship baked terrain.
                for (const [id, point] of [['platinum', [140, 403]], ['black-white', [449, 225]]] as const) {
                    await camera(page, id, [...point], 22);
                    const dry = await snap(page);
                    await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ water: true }));
                    await fieldReady(page, id + '-water');
                    const change = await diff(page, dry, await snap(page));
                    assert.ok(change.changed > .001 && change.mean < 4, id + ': ' + JSON.stringify(change));
                    await page.evaluate(() => window.pokecoTestMap!()!.setTerrainEffects({ water: false }));
                    await terrainFrame(page);
                }
            }
            await camera(page, 'platinum', [452, 311], 40);
            const summit = await snap(page);
            await page.evaluate(() => {
                const map = window.pokecoTestMap!()!;
                map.setTimeOfDay('night');
                map.setLightingEnabled(true);
            });
            await terrainFrame(page);
            assert.ok((await diff(page, summit, await snap(page))).mean > 1, 'Summit must receive night lighting');
            await page.evaluate(() => window.pokecoTestMap!()!.setLightingEnabled(false));
            await terrainFrame(page);
            assert.ok((await diff(page, summit, await snap(page))).mean < .1, 'Summit must recover daylight');
            for (const sceneId of ['platinum-underground-southeast', 'platinum-distortion-story', 'hoenn-route-124-seabed']) {
                await page.evaluate(id => window.pokecoTestMap!()!.setView({ kind: 'scene', sceneId: id }), sceneId);
                await terrainFrame(page);
                const independent = await snap(page);
                await page.evaluate(() => {
                    const map = window.pokecoTestMap!()!;
                    map.setLightingEnabled(true);
                    map.setTerrainEffects({ water: true });
                });
                await terrainFrame(page);
                assert.ok((await diff(page, independent, await snap(page))).mean < .1, sceneId + ' inherits surface effects');
                await page.evaluate(() => {
                    const map = window.pokecoTestMap!()!;
                    map.setLightingEnabled(false);
                    map.setTerrainEffects({ water: false });
                });
            }
            assert.ok(!fieldRequests.some(path => path.includes('emerald-water')));
            assert.deepEqual(errors, []);
            console.log(JSON.stringify({ engine, mobile, bytes, disabled, wetDiff, lightDiff, fieldDiff, replay, animatedCpuMeanMs: (animated.effects.animatedCpuMs - warm.effects.animatedCpuMs) / replay, rafP95Ms: frameTimes[Math.floor(frameTimes.length * .95)], residentFieldBytes: final.effects.fieldBytes, fieldRequests }));
        }
        finally {
            await page.close();
        }
    }
    const cpu = await open(false, false, false);
    try {
        await camera(cpu.page, 'hgss', [365, 318], 38);
        const day = await snap(cpu.page);
        await cpu.page.evaluate(() => { const map = window.pokecoTestMap!()!; map.setTimeOfDay('night'); map.setLightingEnabled(true); });
        await terrainFrame(cpu.page);
        assert.ok((await diff(cpu.page, day, await snap(cpu.page))).luminance[1] < (await diff(cpu.page, day, day)).luminance[0] * .84);
        assert.deepEqual(cpu.errors, []);
    }
    finally {
        await cpu.page.close();
    }
}
finally {
    await browser.close();
    server.close();
}
