import { laneElbows } from '../typescript/road-model.ts';
import { auditRoadRuns } from './audit-road-runs.ts';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import type { RendererBootstrap } from '../typescript/atlas-client.ts';
import { previewServer } from './preview.ts';
import { terrainFrame } from './terrain-frame.ts';

const live = process.argv.indexOf('--live');
const base = live < 0 ? undefined : process.argv[live+1];
async function data(file: string) {
  if (!base) return readFile('dist/' + file, 'utf8');
  const response = await fetch(new URL(file, base));
  assert.ok(response.ok, file);
  return response.text();
}
const release = JSON.parse(await data('release.json'));
if (live >= 0) {
  assert.ok(base && process.argv[live+2], 'Expected --live <url> <commit>');
  assert.equal(release.commit, process.argv[live+2]);
}
type IndexSheet = {
  id: string;
  unverified: string[];
  segments: Parameters<typeof auditRoadRuns>[0];
  berths: { door: number[]; points: number[][] }[];
  entrances: { id: string; kind: string; approach: number[][]; door: number[] }[];
};
const index: { sheets: IndexSheet[] } = JSON.parse(
  await data(release.assets + '/roads.json'),
);
assert.equal(index.sheets.length, 8);
assert.ok(index.sheets.flatMap((s) => s.segments).length >= 761);
for (const sheet of index.sheets) {
  assert.deepEqual(sheet.unverified, [], sheet.id);
  auditRoadRuns(sheet.segments);
  for (const { runs } of sheet.segments)
    for (const run of runs) {
      if (run.fallback) assert.ok(run.width === .45 && run.shoulder === 0, 'Paved unresolved crossing');
      assert.ok(run.width >= 0.45 && run.width <= 2);
      assert.ok(run.shoulder >= 0 && run.shoulder <= 0.25);
    }
}
const hgss = index.sheets.find((s) => s.id === 'hgss')!;
const entrances = index.sheets.flatMap(s => s.entrances);
const doors = entrances.filter(e => e.approach.length);
assert.ok(doors.length >= 317);
assert.deepEqual(entrances.filter(e => !e.approach.length).map(e => [e.kind,e.id]).sort(), [
  ['cave','hoenn/pokemon-league-exterior'],
  ['cave','kanto/mt-moon-northeast-cave-entrance'],
  ['cave','kanto/mt-moon-southeast-cave-entrance'],
]);
for (const door of doors) {
  const [x, y] = door.approach.at(-1)!;
  assert.ok(Math.hypot(x - door.door[0], y - door.door[1]) < 1e-9, 'Detached entrance');
}
assert.equal(hgss.berths.length, 2);
for (const {door: [x,y],points: [[a,b],[u,v]]} of hgss.berths) {
  assert.ok(x === a && x === u && b <= y && y < v, 'Door outside pier');
  assert.ok(hgss.segments.some(s => s.key.startsWith('johto/ss-aqua:walk:') &&
    s.runs.some(r => r.points.some(([px,py]) => px === x && py >= b && py < v))), 'No walking handoff');
  assert.ok(hgss.entrances.some(e => e.id.endsWith('-port-exterior') &&
    e.door[0] === x+.5 && e.door[1] === y+.5), 'Pier detached from port entrance');
}
const violet = hgss.segments.find((s) => s.key === 'johto/route-36:walk:166,187>187,211')!;
const forecourt = violet.runs.flatMap((r) => r.points).filter(([x]) => x >= 179);
assert.deepEqual(forecourt.at(-1), [187, 211]);
assert.ok(forecourt.some(([x, y]) => x >= 181 && x <= 185 && y >= 212.5));
for (let i = 1; i < forecourt.length; i++)
  assert.ok(forecourt[i][0] >= forecourt[i - 1][0], 'Route 36 doubles back');

// A world transfer can enter a separate scene or focus an inset in place.
const { views, townBuildings }: RendererBootstrap = JSON.parse(
  await data(release.assets + '/renderer.json'),
);
const canalave = townBuildings!.find(t => t.townId === 'sinnoh/canalave-city')!;
const bend = laneElbows(canalave.townId, canalave.paths).find(([, [x,y]]) => x === -16 && y === 0)!.at(-1)!;
const port = index.sheets.find(s => s.id === canalave.sheetId)!;
assert.ok(port.segments.some(s => s.feature === 'sinnoh/canalave-port' && s.runs.some(run =>
  !run.fallback && run.points.some(([x,y]) => Math.hypot(x + .5 - canalave.center[0] - bend[0],
    y + .5 - canalave.center[1] - bend[1]) < 1e-6))), 'Canalave Library lane misses the dry bend');
// Check the emitted paths independently of the detour solver. Clip each
// centerline against the open interior, allowing exact door contacts.
for (const town of townBuildings ?? []) {
  const sheet = index.sheets.find(s => s.id === town.sheetId)!;
  for (const b of town.buildings) {
    const center = b.center.map((v,i) => v + town.center[i] - .5);
    for (const {key,runs} of sheet.segments) for (const {points} of runs)
      for (let j = 1; j < points.length; j++) {
        let lo = 0, hi = 1;
        for (const axis of [0,1]) {
          const p = points[j-1][axis] - center[axis], d = points[j][axis] - points[j-1][axis];
          const h = b.size[axis]/2 - 1e-5;
          if (!d) {
            if (Math.abs(p) >= h) hi = 0;
          } else {
            lo = Math.max(lo, (-h*Math.sign(d)-p)/d);
            hi = Math.min(hi, (h*Math.sign(d)-p)/d);
          }
        }
        assert.ok(lo >= hi, key + ' crosses ' + b.id);
      }
  }
}
const insets = new Set(
  views.flatMap((v) => (v.surfaceDetail?.kind === 'inset' && v.view.kind === 'scene' ? [v.view.sceneId] : [])),
);
const journeys = views
  .flatMap((v) => (v.view.kind === 'world' ? (v.transfers ?? []) : []))
  .flatMap(({ id, from, to, reverseId }) =>
    reverseId && to.view.kind === 'scene'
      ? [
          {
            id,
            reverseId,
            from: from.feature.id,
            to: to.feature.id,
            scene: to.view.sceneId,
            inset: insets.has(to.view.sceneId),
          },
        ]
      : [],
  );
assert.ok(journeys.length >= 49);

const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const browser = await chromium.launch();
const out = 'target/roads';
await mkdir(out, { recursive: true });
const samples = [
  'johto/route-29',
  'kanto/route-1',
  'hoenn/route-113',
  'sinnoh/route-216',
  'unova/skyarrow-bridge',
  'kalos/route-1',
  'alola/route-1',
  'galar/route-1',
  'paldea/poco-mesagoza-corridor',
  'hoenn/route-119-bridge',
  'sinnoh/route-217',
  'kanto/route-17',
];
try {
  for (const width of process.argv.includes('--matrix') ? [1366, 360, 320] : [1366])
    for (const dpr of process.argv.includes('--matrix') ? [1, 2] : [1]) {
      const page = await browser.newPage({
        viewport: { width, height: 820 },
        deviceScaleFactor: dpr,
        reducedMotion: 'reduce',
      });
      const errors: string[] = [];
      page.on('pageerror', (e) => errors.push(e.message));
      const resources: string[] = [];
      page.on('request', (r) => resources.push(r.url()));
      await page.goto((base ?? 'http://127.0.0.1:' + address.port + '/') + '?lang=zh#map');
      if (base) assert.ok(resources.some(r => r.includes('/' + release.assets + '/')), 'Mixed release');
      await page.waitForFunction(() => window.pokecoTestMap?.());
      await terrainFrame(page);
      assert.ok(!resources.some((url) => /\/(road-model|road-joins|roads|atlas-frame)\.(js|json)$/.test(url)));
      const cold = await page.evaluate(() => performance.now());
      for (const mode of ['legacy', 'surface', 'schematic'] as const) {
        await page.evaluate(async (mode) => {
          const map = window.pokecoTestMap!()!;
          await map.setRoadStyle({ mode });
          document.getElementById('review-roads')?.remove();
        }, mode);
        if (width === 1366 && dpr === 1 && mode !== 'legacy') {
          const probes = index.sheets.flatMap(({id,segments}) => segments.flatMap(({feature,runs}) =>
            runs.map(({points}) => {
              const k = Math.floor(points.length / 2);
              const [x,y] = points[k], [u,v] = points[k-1];
              return { id, feature, x: (x+u+1)/2, y: (y+v+1)/2 };
            })));
          await page.evaluate(async probes => {
            const map = window.pokecoTestMap!()!, r = map.renderer;
            const sheets = r.diagnostics().worldSheets;
            for (const [i,{id,feature,x,y}] of probes.entries()) {
              const s = sheets.find(entry => entry.id === id)!;
              const center = s.project([x,y]);
              map.setCamera({ center, scale: Math.min(15/(r.fitScale*s.cell), r.maxCameraScale) }, { animate: false });
              if (!map.queryRenderedFeatures(map.project(center)).some(f => f.id === feature))
                throw Error('Missed road run ' + feature + ' at ' + [x,y]);
              if (i % 60 === 59) await new Promise(requestAnimationFrame);
            }
          }, probes);
          console.log('Verified',probes.length,mode,'run picks');
        }
        if (width !== 360) {
          await page.evaluate(() => {
            const map = window.pokecoTestMap!()!, r = map.renderer;
            const sheets = r.diagnostics().worldSheets;
            for (const [id, feature, x, y] of [
              ['hgss', 'johto/ss-aqua', 77.9, 204.5],
              ['hgss', 'johto/ss-aqua', 616.9, 318],
              ['black-white', 'unova/skyarrow-bridge', 484.5, 337.5],
              ['black-white', 'unova/driftveil-drawbridge', 348.5, 242.5],
              ['black-white', 'unova/tubeline-bridge', 357.5, 90.5],
              ['black-white', 'unova/village-bridge', 540.5, 103.5],
              ['black-white', 'unova/marvelous-bridge', 554.5, 269.5],
            ] as const) {
              const s = sheets.find((entry) => entry.id === id)!;
              const center = s.project([x, y]);
              const layer = id === 'hgss' ? 'route:ferry' : 'route:walk';
              for (const pixels of [6, 17, 32]) {
                map.setCamera({ center, scale: Math.min(pixels / (s.cell * r.fitScale), r.maxCameraScale) }, { animate: false });
                const hit = () => map.queryRenderedFeatures(map.project(center)).some((f) => f.id === feature);
                if (!hit()) throw Error('Missing crossing ' + feature);
                map.setLayerVisibility(layer, false);
                if (hit()) throw Error('Hidden crossing still active ' + feature);
                map.setLayerVisibility(layer, true);
              }
            }
          });
        }
        for (const [i, feature] of samples.entries()) {
          await page.evaluate(
            ({ feature, i }) => {
              const map = window.pokecoTestMap!()!,
                r = map.renderer;
              map.setLocale((['zh', 'ja', 'en'] as const)[i % 3]);
              const sheet = r
                .diagnostics()
                .worldSheets.find((s) => s.sheet.segments.some((v) => v.feature === feature))!;
              if (!sheet) throw Error(feature);
              const moves = sheet.sheet.segments
                .filter((s) => s.feature === feature)
                .flatMap((s) =>
                  s.points.slice(1).map(([x, y], j) => {
                    const [a, b] = s.points[j];
                    return { x: (a + x + 1) / 2, y: (b + y + 1) / 2, length: Math.hypot(x - a, y - b) };
                  }),
                );
              const { x, y } = moves.sort((a, b) => b.length - a.length)[0];
              const center = sheet.project([x, y]);
              const unit = sheet.project([x + 1, y])[0] - center[0];
              map.setCamera(
                { center, scale: Math.min(16 / (unit * r.fitScale), r.maxCameraScale) },
                { animate: false },
              );
            },
            { feature, i },
          );
          await terrainFrame(page);
          await page.evaluate((i) => {
            const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
            let card = document.querySelector<HTMLCanvasElement>('#review-roads');
            if (!card) {
              card = document.createElement('canvas');
              card.width = 960;
              card.height = 720;
              card.id = 'review-roads';
              card.style.cssText = 'position:fixed;left:0;top:0;z-index:9999;pointer-events:none';
              document.body.append(card);
            }
            const ratio = canvas.width / canvas.clientWidth;
            const w = Math.min(canvas.width, 320 * ratio),
              h = 180 * ratio;
            card
              .getContext('2d')!
              .drawImage(
                canvas,
                (canvas.width - w) / 2,
                (canvas.height - h) / 2,
                w,
                h,
                (i % 3) * 320,
                Math.floor(i / 3) * 180,
                320,
                180,
              );
          }, i);
        }
        const png = await page
          .locator('#review-roads')
          .evaluate((c) => (c as HTMLCanvasElement).toDataURL().split(',')[1]);
        await (
          await import('node:fs/promises')
        ).writeFile(out + '/' + width + '-' + dpr + '-' + mode + '.png', Buffer.from(png, 'base64'));
      }
      let original: Buffer | undefined;
      // Exercise real DOM controls and maintain a constant camera across visibility changes.
      const toggle = page.locator('#road-style');
      await toggle.selectOption('surface', { force: true });
      await page.evaluate(async () => {
        const map = window.pokecoTestMap!()!;
        map.focusTownExterior('johto/new-bark-town', { animate: false });
        await map.setRoadStyle({ mode: 'surface' });
      });
      await terrainFrame(page);
      const town = await page.evaluate(() => window.pokecoTestMap!()!.getState().camera);
      const canvas = page.locator('#atlas-canvas');
      for (const state of ['on', 'night', 'no-roofs', 'hidden', 'restored']) {
        await page.evaluate((state) => {
          const map = window.pokecoTestMap!()!;
          map.setLightingEnabled(state === 'night');
          if (state === 'night') map.setTimeOfDay('night');
          map.setLayerVisibility('routes', state !== 'hidden');
          map.setLayerVisibility('terrain:textures', state !== 'hidden');
          map.setLayerVisibility('buildings', state !== 'no-roofs');
          for (const category of map.listBuildingCategories())
            map.setBuildingCategoryVisibility(category.id, state !== 'hidden');
        }, state);
        await terrainFrame(page);
        assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.getState().camera), town);
        const shot = Buffer.from(
          await canvas.evaluate((c) => (c as HTMLCanvasElement).toDataURL().split(',')[1]),
          'base64',
        );
        await (
          await import('node:fs/promises')
        ).writeFile(out + '/' + width + '-' + dpr + '-town-' + state + '.png', shot);
        if (state === 'on') original = shot;
        if (state === 'restored') assert.ok(original?.equals(shot), 'Town changed after restoration');
        if (state === 'no-roofs') assert.ok(!original?.equals(shot), 'No building toggle');
      }
      const stats = await page.evaluate(async () => {
        document.querySelector('#review-roads')?.remove();
        const map = window.pokecoTestMap!()!,
          r = map.renderer;
        const sheet = r.diagnostics().worldSheets.find((s) => s.id === 'hgss')!;
        const center = sheet.project([275.5, 334.5]);
        const scale = Math.min(r.maxCameraScale, 18 / (r.fitScale * sheet.cell));
        map.setCamera({ center, scale }, { animate: false });
        const frame = () => new Promise<number>((resolve) => requestAnimationFrame(resolve));
        const measure = async (mode: 'legacy' | 'surface') => {
          await map.setRoadStyle({ mode });
          const times: number[] = [];
          const memory = (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory;
          const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
          let minWidth = canvas.width, heapBytes = 0;
          let checkedHit = false;
          let last = await frame();
          for (let n = 0; n < 100; n++) {
            map.setCamera(
              {
                center: [center[0] + sheet.cell * 6 * Math.sin(n / 10), center[1]],
                scale: scale * (0.87 + 0.12 * Math.cos(n / 10)),
              },
              { animate: false },
            );
            const now = await frame();
            if (n >= 20) times.push(now - last);
            minWidth = Math.min(minWidth, canvas.width);
            if (!checkedHit && n >= 5) {
              const hits = map.queryRenderedFeatures(map.project(center));
              if (!hits.some((f) => f.id === 'johto/route-29')) throw Error('Lost road hit during motion');
              checkedHit = true;
            }
            heapBytes = Math.max(heapBytes, memory?.usedJSHeapSize ?? 0);
            last = now;
          }
          times.sort((a, b) => a - b);
          return { minWidth, heapBytes, p50: times[39], p95: times[75], slow: times.filter((ms) => ms > 25).length };
        };
        const timing = { legacy: await measure('legacy'), surface: await measure('surface') };
        map.setCamera({ center, scale }, { animate: false });
        const hit = () => {
          const [x, y] = map.project(center);
          const pixels = map.project(sheet.project([276.5, 334.5]))[0] - x;
          return map.queryRenderedFeatures([x, y + 0.82 * pixels]).some((f) => f.id === 'johto/route-29');
        };
        await map.setRoadStyle({
          width: 0.5,
          sheets: { hgss: { width: 0.6 } },
          features: { 'johto/route-29': { width: 1 } },
          segments: {
            'johto/route-29:walk:258,334>289,334': { width: 1.9, material: 'stone', color: '#fedcba' },
          },
        });
        if (!hit()) throw Error('Missing outer road hit');
        try {
          await map.setRoadStyle({ width: -1 });
          throw Error('Invalid width accepted');
        } catch (e) {
          if ((e as { code: string }).code !== 'INVALID_ARGUMENT') throw e;
        }
        if (!hit()) throw Error('Mutation on invalid input');
        map.setLayerVisibility('routes', false);
        if (hit()) throw Error('Hit invisible route');
        map.setLayerVisibility('routes', true);
        await map.setRoadStyle({ mode: 'legacy' });
        if (hit()) throw Error('Wide road hit survived restoration');
        return timing;
      });
      const camera = await page.evaluate(() => window.pokecoTestMap!()!.getState().camera);
      await terrainFrame(page);
      const nativeWidth = await page.locator('#atlas-canvas').evaluate((el) => {
        const expected = Math.round(el.getBoundingClientRect().width * devicePixelRatio);
        if ((el as HTMLCanvasElement).width !== expected) throw Error('Native resolution did not return');
        return expected;
      });
      assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.getState().camera), camera);
      for (const sample of Object.values(stats)) {
        if (width === 1366 && dpr === 2) assert.ok(sample.minWidth < nativeWidth);
        else assert.equal(sample.minWidth, nativeWidth);
      }
      console.log(JSON.stringify({ width, dpr, cold, nativeWidth, stats }));

      if (width === 1366 && dpr === 1) {
        await page.evaluate(async (journeys) => {
          const map = window.pokecoTestMap!()!;
          for (const mode of ['legacy', 'surface', 'schematic'] as const) {
            await map.setRoadStyle({ mode });
            for (const trip of journeys) {
              await map.followTransfer(trip.id);
              await new Promise((resolve) => requestAnimationFrame(resolve));
              const { view, selection } = map.getState();
              const arrived = trip.inset
                ? view.kind === 'world' && selection?.id === trip.to
                : view.kind === 'scene' && view.sceneId === trip.scene;
              if (!arrived) throw Error(mode + ' failed to enter ' + trip.id);
              await map.followTransfer(trip.reverseId);
              const back = map.getState();
              if (back.view.kind !== 'world' || back.selection?.id !== trip.from) {
                throw Error(mode + ' failed to return via ' + trip.reverseId);
              }
            }
          }
        }, journeys);
        console.log('Verified', 3 * journeys.length, 'round trips across three road styles');
      }
      assert.deepEqual(errors, []);
      await page.close();
    }
} finally {
  await browser.close();
  server.close();
}
