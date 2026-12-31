import assert from 'node:assert/strict';
import { once } from 'node:events';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { chromium, type Browser, type Page } from 'playwright';
import { terrainFrame } from './terrain-frame.ts';
import { previewServer } from './preview.ts';
import type { MapController } from '../typescript/atlas-controller.ts';
import type { Point } from '../typescript/map-gestures.ts';

declare global {
  interface Window {
    pokecoTestMap?: () => MapController | undefined;
    pokecoPaint: { towns: [number, number][]; names: string[] };
  }
}

const towns = ['johto/new-bark-town', 'kanto/viridian-city', 'hoenn/mauville-city', 'sinnoh/jubilife-city',
  'unova/castelia-city', 'kalos/lumiose-city', 'alola/hauoli-city', 'galar/motostoke', 'paldea/mesagoza'];
const scenarios = [1366, 360, 320];

async function serve(directory?: string) {
  const server = previewServer(directory ? pathToFileURL(resolve(directory) + '/') : undefined);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  return { base: `http://127.0.0.1:${address.port}/`, close: () => server.close() };
}

async function mapPage(browser: Browser, width: number) {
  return browser.newPage({ viewport: { width, height: width > 760 ? 920 : 800 },
    deviceScaleFactor: width > 760 ? 1 : 2, hasTouch: width < 760, isMobile: width < 760, reducedMotion: 'reduce' });
}

const nextDraw = (page: Page) => page.evaluate(() => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done()))));

async function checkSouthKantoCoast(page: Page) {
  const result = await page.evaluate(async () => {
    const map = window.pokecoTestMap!()!;
    const world = map.renderer.diagnostics().worldSheets.find(sheet => sheet.id === 'hgss')!;
    const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
    const ink = canvas.getContext('2d')!;
    const layers = ['terrain:ocean', 'terrain:textures', 'places', 'routes'];
    const previous = new Map(map.listLayers().map(layer => [layer.id, layer.visible]));
    for (const id of layers) map.setLayerVisibility(id, false);
    const samples: { name: string; expected: string; actual: string }[] = [];
    const frame = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
    // Sweep through the vector thresholds in both directions. Sample the
    // island interior and its open channel in the same frame, in CSS units.
    const anchor = world.project([478, 420]);
    const unit = map.renderer.fitScale * world.cell;
    const steps = [.4, .48, .5, .52, .65, .8, 1, 1.25, 1.5, 1.9, 2, 2.1, 2.5];
    for (const pixels of [...steps, ...steps.reverse()]) {
      map.setCamera({ center: anchor, scale: pixels / unit }, { animate: false });
      await frame();
      for (const [x, expected] of [[478, 'land'], [511, 'water']] as const) {
        const [sx, sy] = map.project(world.project([x, 420]));
        const [r, g, b] = ink.getImageData(Math.round(sx * canvas.width / canvas.clientWidth),
          Math.round(sy * canvas.height / canvas.clientHeight), 1, 1).data;
        const actual = r > 125 && b < r - 10 ? 'land' : r < g - 10 && b > r + 8 ? 'water' : [r,g,b].join('/');
        samples.push({ name: 'Cinnabar at ' + pixels + ' px/cell, x=' + x, expected, actual });
      }
    }
    for (const scale of [6, 12, 20]) {
      for (const [name, [x, y], expected] of [
        ['Pallet mainland', [477.5, 348.5], 'land'],
        ['Route 21 water', [477.5, 372.5], 'water'],
        ['Cycling Road bay', [518.5, 333.5], 'water'],
        ['Cycling Road bay opening', [518.5, 373.5], 'water'],
        ['Pallet-facing bank', [493.5, 333.5], 'land'],
        ['Cycling Road south gate', [548.5, 363.5], 'land'],
        ['Cinnabar volcanic terrain', [474.5, 425.5], 'land'],
        ['west Seafoam', [523.5, 430.5], 'land'],
        ['Seafoam channel', [538.5, 424.5], 'water'],
        ['east Seafoam', [550.5, 417.5], 'land'],
        ['offshore west of detail bounds', [434.5, 397.5], 'water'],
        ['offshore inside detail bounds', [438.5, 397.5], 'water'],
        ['offshore inside southern detail bounds', [475.5, 459.5], 'water'],
        ['offshore beyond southern detail bounds', [475.5, 463.5], 'water'],
      ] as const) {
        const center = world.project([x, y]);
        map.setCamera({ center, scale }, { animate: false });
        await frame();
        const [screenX, screenY] = map.project(center);
        const [r, g, b] = ink.getImageData(Math.round(screenX * canvas.width / canvas.clientWidth),
          Math.round(screenY * canvas.height / canvas.clientHeight), 1, 1).data;
        const actual = r > 125 && b < r - 10 ? 'land' : r < g - 10 && b > r + 8 ? 'water' : [r, g, b].join('/');
        samples.push({ name: name + ' at ' + scale + '×', expected, actual });
      }
    }
    for (const id of layers) map.setLayerVisibility(id, previous.get(id) !== false);
    const ferryHits = [];
    for (const at of [[478.5, 316.5], [380.5, 466.5]] as const) {
      const center = world.project(at);
      map.setCamera({ center, scale: 12 }, { animate: false });
      await frame();
      ferryHits.push(map.queryRenderedFeatures(map.project(center)).some(feature => feature.id === 'johto/ss-aqua'));
    }
    return { samples, ferryHits };
  });
  for (const { name, expected, actual } of result.samples) assert.equal(actual, expected, name);
  assert.deepEqual(result.ferryHits, [false, true], 'S.S. Aqua is hittable offshore and clear of Pallet');
}

async function checkDemo(browser: Browser, base: string) {
  for (const width of scenarios) {
    const page = await mapPage(browser, width);
    try {
      const errors: string[] = [];
      const assets: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      page.on('request', request => { if (/\.(json|wasm)$/.test(request.url())) assets.push(request.url()); });
      await page.addInitScript(() => {
        const circles = new WeakMap<Path2D, [number, number]>();
        const originalArc = Path2D.prototype.arc;
        Path2D.prototype.arc = function(...args: Parameters<Path2D['arc']>) {
          circles.set(this, [args[0], args[1]]);
          originalArc.apply(this, args);
        };
        const save = CanvasRenderingContext2D.prototype.save;
        const stroke = CanvasRenderingContext2D.prototype.stroke;
        const fillText = CanvasRenderingContext2D.prototype.fillText;
        let inFrame = false;
        window.pokecoPaint = { towns: [], names: [] };
        CanvasRenderingContext2D.prototype.save = function() {
          if (this.canvas.id === 'atlas-canvas' && !inFrame) {
            inFrame = true;
            window.pokecoPaint = { towns: [], names: [] };
            queueMicrotask(() => { inFrame = false; });
          }
          save.call(this);
        };
        CanvasRenderingContext2D.prototype.stroke = function(path?: Path2D) {
          if (path) {
            const center = circles.get(path);
            if (center && this.canvas.id === 'atlas-canvas' && this.strokeStyle === '#203e3e') window.pokecoPaint.towns.push(center);
            stroke.call(this, path);
          } else (stroke as (this: CanvasRenderingContext2D) => void).call(this);
        };
        CanvasRenderingContext2D.prototype.fillText = function(...args: Parameters<CanvasRenderingContext2D['fillText']>) {
          if (this.canvas.id === 'atlas-canvas') window.pokecoPaint.names.push(args[0]);
          fillText.apply(this, args);
        };
      });
      const locale = page.locator('#map-language');
      let seen!: () => void;
      let resume!: () => void;
      const requestSeen = new Promise<void>(resolve => { seen = resolve; });
      const allowRenderer = new Promise<void>(resolve => { resume = resolve; });
      const dictionary = Promise.withResolvers<void>();
      if (!live) await page.route('**/japanese.json', async route => {
        await dictionary.promise;
        await route.continue();
      });
      await page.route('**/renderer.json', async route => { seen(); await allowRenderer; await route.continue(); }, { times: 1 });
      await page.goto(base + '#map', { waitUntil: 'domcontentloaded' });
      const timeout = setTimeout(resume, 10_000);
      try {
        await Promise.race([requestSeen, page.waitForFunction(() => window.pokecoTestMap?.(), undefined, { timeout: 10_000 })]);
        await locale.selectOption('ja');
      } finally {
        clearTimeout(timeout);
        resume();
      }
      await page.waitForFunction(() => window.pokecoTestMap?.()?.language() === 'ja');
      await nextDraw(page);
      assert.equal(await page.evaluate(() => window.pokecoPaint.towns.length), 0, `${width}px total-world town dots`);
      await page.locator('#dex-nav').focus();
      await page.keyboard.press('Tab');
      assert.equal(await page.evaluate(() => document.activeElement?.id), 'map-language');
      for (const [lang, heading, kanto, directory] of [
        ['en', 'World Atlas', 'Kanto', 'Explore underwater, underground and other worlds'],
        ['ja', '世界地図', 'カントー', '水中・地下・異世界を探索'],
        ['zh', '世界地图', '关都', '探索水下、地下与异空间'],
      ]) {
        const state = await page.evaluate(() => window.pokecoTestMap!()!.getState());
        const requests = assets.length;
        await locale.selectOption(lang);
        await nextDraw(page);
        assert.equal(await page.locator('#map-heading').textContent(), heading);
        assert.equal(await page.locator('.layer-directory summary').textContent(), directory);
        assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.getState()), state);
        assert.equal(assets.length, requests, 'Switching language should reuse loaded map data');
        const labels = await page.evaluate(() => window.pokecoPaint.names);
        assert.equal(labels.length, 9, `${width}px ${lang} overview names`);
        assert.ok(labels.includes(kanto));
        const hidden = await page.evaluate(() => {
          const canvas = document.querySelector('#atlas-canvas')!.getBoundingClientRect();
          const boxes = window.pokecoTestMap!()!.renderer.diagnostics().labelBounds();
          for (const control of document.querySelectorAll('.map-hud > *')) {
            const hud = control.getBoundingClientRect();
            if (!hud.width || !hud.height) continue;
            for (const box of boxes) {
              const x = canvas.left + box.x, y = canvas.top + box.y;
              if (x < hud.right && x + box.width > hud.left && y < hud.bottom && y + box.height > hud.top)
                return control.className;
            }
          }
          return null;
        });
        assert.equal(hidden, null, width + 'px ' + lang + ' overview labels must clear the HUD');
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      }
      dictionary.resolve();
      for (const id of towns) {
        for (const [scale, expected] of [[1.55, false], [1.76, true], [4, true], [13, true], [15, false]] as const) {
          const actual = await page.evaluate(async ({ id, scale }) => {
            const map = window.pokecoTestMap!()!;
            const center = map.renderer.featurePoint(id)!;
            map.setCamera({ center, scale }, { animate: false });
            await new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
            const [x, y] = map.project(center);
            return window.pokecoPaint.towns.some(([tx, ty]) => Math.hypot(tx - x, ty - y) < 1);
          }, { id, scale });
          assert.equal(actual, expected, `${width}px ${id} town dot at ${scale}×`);
        }
      }
      const surfaceIds = await page.evaluate(() => {
        const map = window.pokecoTestMap!()!;
        map.renderer.diagnostics();
        return map.views.flatMap(item => item.surfaceDetail && item.view.kind === 'scene' ? [item.view.sceneId] : []);
      });
      assert.equal(surfaceIds.length, 17);
      for (const sceneId of surfaceIds) {
        await page.locator(`#region-preview [data-scene-detail="${sceneId}"]`).click();
        await nextDraw(page);
        const { view, centered, painted, usesSheet } = await page.evaluate(id => {
          const map = window.pokecoTestMap!()!;
          const { camera, view } = map.getState();
          const record = map.views.find(item => item.view.kind === 'scene' && item.view.sceneId === id)!.surfaceDetail!;
          const [left, top, right, bottom] = record.bounds;
          return { view, centered: Math.hypot(camera.center[0] - (left + right) / 2, camera.center[1] - (top + bottom) / 2) < 0.01,
            painted: map.renderer.diagnostics().paintedPatches().includes(id),
            usesSheet: Boolean(map.data.surfacePatches?.find(patch => patch.sceneId === id)?.sheetAnchors) };
        }, sceneId);
        assert.deepEqual(view, { kind: 'world' });
        assert.ok(centered, `${width}px did not focus ${sceneId}`);
        assert.equal(painted, !usesSheet, `${width}px used the wrong terrain source for ${sceneId}`);
        if (usesSheet) {
          const review = await page.evaluate(async id => {
            const map = window.pokecoTestMap!()!;
            const { camera } = map.getState();
            const { bounds, sheetAnchors } = map.data.surfacePatches!.find(patch => patch.sceneId === id)!;
            const [left, top, right, bottom] = bounds;
            const span = [(right - left) * .16, (bottom - top) * .16];
            const frame = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
            for (const [factor, sign] of [[.75, -1], [1.2, 1], [1.7, 0]]) {
              const center: Point = [camera.center[0] + span[0] * sign, camera.center[1] - span[1] * sign];
              map.setCamera({ center, scale: camera.scale * factor }, { animate: false });
              await frame();
            }
            const anchors = Object.entries(sheetAnchors!).filter(([id, [x, y]]) => {
              const point = map.renderer.featurePoint(id);
              return point?.[0] !== x || point?.[1] !== y;
            }).map(([id]) => id);
            const paint = map.renderer.diagnostics().paintedPatches();
            return { anchors, painted: paint.includes(id) };
          }, sceneId);
          assert.deepEqual(review, { anchors: [], painted: false }, `${width}px shared geography drift at ${sceneId}`);
        }
        await page.evaluate(() => window.pokecoTestMap!()!.renderer.diagnostics().clearPaintedPatches());
      }
      await page.evaluate(() => {
        const map = window.pokecoTestMap!()!;
        map.focusSurfaceDetail('hgss-seafoam-crossing', { animate: false });
        const { camera: { center } } = map.getState();
        map.setCamera({ center, scale: 1.4 }, { animate: false });
      });
      await nextDraw(page);
      assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.renderer.diagnostics().paintedPatches()), []);
      for (let i = 0; i < 11; i++) {
        await page.locator('#atlas-canvas').evaluate(canvas => {
          const map = window.pokecoTestMap!()!;
          const [left, top, right, bottom] = map.views.find(({ view }) => view.kind === 'scene'
            && view.sceneId === 'hgss-seafoam-crossing')!.surfaceDetail!.bounds;
          const [x, y] = map.project([(left + right) / 2, (top + bottom) / 2]);
          const rect = canvas.getBoundingClientRect();
          canvas.dispatchEvent(new WheelEvent('wheel', { clientX: rect.left + x, clientY: rect.top + y,
            deltaY: -145, bubbles: true, cancelable: true }));
        });
        await nextDraw(page);
      }
      assert.equal(await page.evaluate(() => window.pokecoTestMap!()!.renderer.focusedSurfaceDetail()?.id), 'hgss-seafoam-crossing');
      assert.ok(!(await page.evaluate(() => window.pokecoTestMap!()!.renderer.diagnostics().paintedPatches())).includes('hgss-seafoam-crossing'));
      await checkSouthKantoCoast(page);
      assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.getState().view), { kind: 'world' });
      const pilot = [
        ['johto/new-bark-town', 'johto/elm-lab', 4, true],
        ['johto/cherrygrove-city', 'johto/cherrygrove-center', 5, false],
        ['johto/violet-city', 'johto/violet-center', 7, false],
        ['johto/azalea-town', 'johto/azalea-gym', 5, true],
        ['sinnoh/snowpoint-city', 'sinnoh/snowpoint-temple-exterior', 5, false],
      ] as const;
      for (const [index, [townId, feature, count, hasBaseMarker]] of pilot.entries()) {
        if (index >= 2) await page.locator(`#region-choices [data-region="${townId.split("/")[0]}"]`).click();
        if (index === 0) await page.evaluate(() => window.pokecoTestMap!()!.setLayerVisibility('buildings', false));
        const choice = page.locator(`[data-town-exterior="${townId}"]`);
        if (townId.startsWith('sinnoh/')) await choice.press('Enter');
        else await choice.click();
        await nextDraw(page);
        const current = await page.evaluate(({ townId, feature }) => {
          const map = window.pokecoTestMap!()!;
          const selected = map.renderer.focusedTownExterior();
          const town = map.data.townBuildings!.find(item => item.townId === townId)!;
          const allVisible = town.buildings.every(({ id }) => {
            const anchor = map.renderer.featurePoint(id)!;
            return map.queryRenderedFeatures(map.project(anchor)).some(hit => hit.id === id);
          });
          const center = map.renderer.featurePoint(feature)!;
          map.setLayerVisibility('buildings', false);
          const stillFocused = Boolean(map.renderer.focusedTownExterior());
          const baseMarker = map.queryRenderedFeatures(map.project(center)).some(hit => hit.id === feature);
          map.setLayerVisibility('buildings', true);
          return { selected, view: map.getState().view, allVisible, baseMarker, stillFocused, count: town.buildings.length };
        }, { townId, feature });
        assert.deepEqual(current, { selected: townId, view: { kind: 'world' }, allVisible: true, baseMarker: hasBaseMarker, stillFocused: false, count });
        await terrainFrame(page);
        const edge = await page.evaluate(async townId => {
          const map = window.pokecoTestMap!()!;
          const town = map.data.townBuildings!.find(item => item.townId === townId)!;
          const sample: Point = [town.world[0] - 6.7 * town.cell, town.world[1] - 4.7 * town.cell];
          const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
          const frame = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
          const pixel = () => {
            const [x, y] = map.project(sample);
            return [...canvas.getContext('2d')!.getImageData(Math.round(x * canvas.width / canvas.clientWidth),
              Math.round(y * canvas.height / canvas.clientHeight), 1, 1).data];
          };
          await frame();
          const shown = pixel();
          map.setLayerVisibility('buildings', false);
          await frame();
          const hidden = pixel();
          map.setLayerVisibility('buildings', true);
          return { shown, hidden };
        }, townId);
        assert.deepEqual(edge.shown, edge.hidden, `${width}px building layer changed terrain at ${townId}`);
      }
      await page.evaluate(() => {
        const map = window.pokecoTestMap!()!;
        const town = map.data.townBuildings!.find(item => item.townId === 'kanto/mt-moon-square')!;
        map.setCamera({ center: town.world, scale: 12 / (map.renderer.fitScale * town.cell) }, { animate: false });
      });
      await terrainFrame(page);
      const moon = await page.evaluate(async () => {
        const map = window.pokecoTestMap!()!;
        const town = map.data.townBuildings!.find(item => item.townId === 'kanto/mt-moon-square')!;
        const frame = () => new Promise<void>(done => requestAnimationFrame(() => requestAnimationFrame(() => done())));
        await frame();
        const buildings = map.listBuildings('hgss').filter(item => item.ref.id.startsWith('kanto/mt-moon-'));
        const shop = buildings.find(item => item.category === 'shop')!;
        const caves = buildings.filter(item => item.category === 'cave-entrance');
        const doors = caves.map(item => [
          Math.round((item.center[0] + item.entrances[0][0]) * 10) / 10,
          Math.round((item.center[1] + item.entrances[0][1]) * 10) / 10,
        ]);
        const anchor = (id: string) => map.renderer.featurePoint(id);
        const hit = (id: string) => {
          const point = anchor(id);
          return Boolean(point && map.queryRenderedFeatures(map.project(point)).some(item => item.id === id));
        };
        const shown = buildings.every(item => hit(item.ref.id));
        map.setBuildingCategoryVisibility('cave-entrance', false);
        await frame();
        const caveHidden = caves.every(item => !anchor(item.ref.id));
        const shopVisible = hit(shop.ref.id);
        const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
        const spurPixel = () => {
          const [x, y] = map.project([town.world[0] - 2.2 * town.cell, town.world[1]]);
          return canvas.getContext('2d')!.getImageData(Math.round(x * canvas.width / canvas.clientWidth),
            Math.round(y * canvas.height / canvas.clientHeight), 1, 1).data.join(',');
        };
        const withPath = spurPixel();
        map.setBuildingCategoryVisibility('shop', false);
        await frame();
        const shopHidden = !anchor(shop.ref.id);
        const withoutShop = spurPixel();
        map.setLayerVisibility('buildings', false);
        await frame();
        const pathHidden = withoutShop !== withPath && withoutShop === spurPixel();
        map.setLayerVisibility('buildings', true);
        map.setBuildingCategoryVisibility('shop', true);
        map.setBuildingCategoryVisibility('cave-entrance', true);
        return { count: buildings.length, caves: caves.length, doors, shown, caveHidden, shopVisible, shopHidden, shopCenter: shop.center, pathHidden };
      });
      assert.deepEqual(moon, { count: 3, caves: 2, doors: [[543.5, 155.5], [548.5, 166.5]], shown: true, caveHidden: true, shopVisible: true, shopHidden: true,
        shopCenter: [536, 155.5], pathHidden: true });
      const route = await page.evaluate(() => {
        const map = window.pokecoTestMap!()!;
        const sheet = map.renderer.diagnostics().worldSheets.find(item => item.id === 'hgss')!;
        const feature = 'kanto/route-27';
        const segment = sheet.sheet.segments.find(item => item.feature === feature && item.mode === 'surf')!;
        const [[ax, ay], [bx, by]] = segment.points;
        const center = sheet.project([(ax + bx) / 2 + 0.5, (ay + by) / 2 + 0.5]);
        map.setCamera({ center, scale: 7 }, { animate: false });
        map.setLayerVisibility('places', false);
        const screen = map.project(center);
        const hasRoute = () => map.queryRenderedFeatures(screen).some(hit => hit.id === feature);
        const visible = hasRoute();
        map.setLayerVisibility('route:' + segment.mode, false);
        return { visible, hidden: !hasRoute() };
      });
      assert.deepEqual(route, { visible: true, hidden: true });
      assert.ok(assets.every(url => !url.includes('/map-data/')), 'The default Demo must not fetch analytics tables');
      assert.deepEqual(errors, []);
      console.log(`Verified three languages, interaction state, keyboard access, 17 continuous details, town exteriors, route visibility and nine town zoom ranges at ${width}px.`);
    } finally {
      await page.close();
    }
  }
}

async function checkEditionLayerFlows(browser: Browser, base: string) {
  for (const width of [1366, 360]) {
    const page = await mapPage(browser, width);
    try {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(base + '?lang=en#map');
      await page.waitForFunction(() => window.pokecoTestMap?.());
      const transfer = (id: string) => page.locator(`#region-preview [data-transfer="${id}"]`);
      const step = async (id: string) => {
        await transfer(id).waitFor({ state: 'visible' });
        if (width === 360) await transfer(id).tap();
        else {
          await transfer(id).focus();
          await page.keyboard.press('Enter');
        }
      };
      const showDirectory = async () => {
        await page.locator('#reset-map').click();
        await page.locator('#core-layers').click();
        const directory = page.locator('.layer-directory');
        if (await directory.getAttribute('open') === null) await directory.locator('summary').click();
      };
      const waitScene = (sceneId: string) => page.waitForFunction(id => {
        const view = window.pokecoTestMap!()!.getState().view;
        return view.kind === 'scene' && view.sceneId === id;
      }, sceneId);

      await page.locator('#region-choices [data-region="unova"]').click();
      const sequel = page.locator('[data-scene-detail="b2w2-aspertia-virbank"]');
      assert.match(await sequel.textContent() ?? '', /Aspertia to Virbank/);
      if (width === 360) await sequel.tap();
      else await sequel.press('Enter');
      await waitScene('b2w2-aspertia-virbank');
      await page.locator('#map-language').selectOption('ja');
      await waitScene('b2w2-aspertia-virbank');
      assert.equal(await page.locator('#world-legend li').first().textContent(), '地方');
      assert.equal(await page.locator('#scene-legend li').first().textContent(), '陸路');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      await page.locator('#map-language').selectOption('en');
      assert.equal(await page.locator('#world-legend li').first().textContent(), 'Region');
      assert.equal(await page.locator('#scene-legend li').first().textContent(), 'Land route');
      await page.locator('#reset-map').click();

      const waitInset = (sceneId: string) => page.waitForFunction(id => {
        const map = window.pokecoTestMap!()!;
        return map.getState().view.kind === 'world' && map.renderer.focusedSurfaceDetail()?.id === id;
      }, sceneId);

      await page.locator('#region-choices [data-region="hoenn"]').click();
      const context = page.locator('#map-context');
      await context.waitFor({ state: 'visible' });
      assert.match(await context.locator('#map-context-label').textContent() ?? '', /Emerald.*Schematic geometry/);
      const source = context.getByRole('button', { name: 'Map sources' });
      await source.press('Enter');
      await page.locator('#map-context-links a').first().waitFor({ state: 'visible' });
      await source.press('Enter');
      await context.getByRole('button', { name: 'Region index' }).press('Enter');
      assert.equal(await page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.region), 'hoenn');

      await showDirectory();
      await step('blueberry-terarium-elevator');
      await waitInset('sv-indigo-terarium');
      await step('blueberry-terarium-elevator-exit');
      await waitInset('sv-blueberry-entrance');

      await showDirectory();
      await step('za-coulant-story-distortion');
      await waitScene('za-hyperspace-coulant');
      assert.match(await context.locator('#map-context-label').textContent() ?? '', /Mega Dimension.*Otherworld layer/);

      await step('za-coulant-story-distortion-exit');
      await waitInset('za-lumiose-districts');

      for (const [id, scene, exterior] of [
        ['za-prism-newmoon', 'za-hyperspace-newmoon', 'lumiose/centrico-plaza'],
        ['za-hotel-roof-sky-pillar', 'za-hyperspace-sky-pillar', 'lumiose/hotel-z'],
        ['za-rouge-1-absol-z', 'za-hyperspace-absol-z', 'lumiose/rouge-1'],
        ['za-bleu-6-roof-staraptor', 'za-hyperspace-staraptor', 'lumiose/bleu-6-roof'],
        ['za-rouge-6-tatsugiri', 'za-hyperspace-tatsugiri', 'lumiose/rouge-6'],
        ['za-rouge-8-meowstic', 'za-hyperspace-meowstic', 'lumiose/rouge-8'],
        ['za-wild-zone-9-heatran', 'za-hyperspace-heatran', 'lumiose/wild-zone-9'],
        ['za-jaune-11-desolate-land', 'za-hyperspace-desolate-land', 'lumiose/jaune-11'],
        ['za-wild-zone-5-primordial-sea', 'za-hyperspace-primordial-sea', 'lumiose/wild-zone-5'],
        ['za-ex3-station', 'za-hyperspace-raging-lightning', 'lumiose/station-front'],
      ] as const) {
        await showDirectory();
        await step(id);
        await waitScene(scene);
        await step(id + '-exit');
        await waitInset('za-lumiose-districts');
        assert.equal(await page.evaluate(() => window.pokecoTestMap!()!.getState().selection?.id), exterior);
      }

      for (const version of ['us', 'um']) {
        await showDirectory();
        const id = `ultra-${version}-deep-sea`;
        await step(id);
        await waitScene('usum-ultra-deep-sea');
        assert.equal(await transfer(id + '-exit').count(), 1);
        assert.equal(await transfer(`ultra-${version === 'us' ? 'um' : 'us'}-deep-sea-exit`).count(), 0);
        await step(id + '-exit');
        await page.waitForFunction(edition => {
          const { view, selection } = window.pokecoTestMap!()!.getState();
          return view.kind === 'world' && selection?.id === 'alola/altar-of-the-' + (edition === 'us' ? 'sunne' : 'moone');
        }, version);
      }

      await showDirectory();
      await step('zero-gate');
      await waitScene('sv-area-zero-upper');
      await step('area-zero-lower');
      await waitScene('sv-area-zero-lower');
      assert.match(await context.locator('#map-context-label').textContent() ?? '', /Scarlet.*Underground layer/);

      await step('zero-lab-entry');
      await waitScene('sv-zero-lab');
      await step('zero-lab-time-machine');
      await waitScene('sv-zero-lab-time-machine');
      await step('zero-lab-time-machine-exit');
      await waitScene('sv-zero-lab');
      await step('area-zero-underdepths');
      await waitScene('sv-area-zero-underdepths');
      await step('underdepths-crystal-tree');
      await waitScene('sv-underdepths-crystal-tree');
      await step('underdepths-crystal-tree-descent');
      await waitScene('sv-area-zero-underdepths');
      assert.equal(await page.evaluate(() => window.pokecoTestMap!()!.getState().selection?.id), 'paldea/underdepths-terapagos-chamber');
      await step('underdepths-secret-cavern');
      await waitScene('sv-underdepths-secret-cavern');
      await step('underdepths-secret-cavern-exit');
      await waitScene('sv-area-zero-underdepths');

      assert.deepEqual(errors, []);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      console.log(`Verified Blueberry, Hyperspace Lumiose, both Ultra Warp Ride returns, and Area Zero transfers at ${width}px.`);
    } finally {
      await page.close();
    }
  }
}

async function checkEncounterAndReadout(browser: Browser, base: string) {
  for (const width of [1366, 360, 320]) {
    const page = await mapPage(browser, width);
    try {
      const errors: string[] = [];
      page.on('pageerror', error => errors.push(error.message));
      await page.goto(base + '?lang=en#map');
      await page.waitForFunction(() => window.pokecoTestMap?.());
      const region = (id: string) => page.locator(`#region-choices [data-region="${id}"]`);
      await region('hoenn').click();
      assert.equal(await region('hoenn').getAttribute('aria-pressed'), 'true');

      await page.locator('#dex-nav').click();
      await page.locator('#dex-search').fill('Charizard');
      await page.locator('[data-species="6"]').click();
      await page.locator('#dex-detail-title').waitFor({ state: 'visible' });
      assert.match(await page.locator('#dex-detail-title').textContent() ?? '', /喷火龙/);
      assert.equal(await page.locator('.dex-results').isVisible(), width > 760);

      if (width <= 760) {
        assert.equal(await page.locator('#dex-browse').isVisible(), true);
        await page.locator('#dex-browse').focus();
        await page.keyboard.press('Enter');
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'dex-search');
        assert.equal(await page.locator('.dex-results').isVisible(), true);
        await page.locator('[data-species="6"]').tap();
        assert.equal(await page.evaluate(() => document.activeElement?.id), 'dex-detail-title');
      }

      await page.locator('#dex-tab-distribution').click();
      const routeOne = page.locator('#dex-pane-distribution a[href$="location=88"]');
      await routeOne.waitFor({ state: 'visible' });
      await routeOne.click();
      await page.waitForFunction(() => document.querySelector('#region-choices [data-region="kanto"]')
        ?.getAttribute('aria-pressed') === 'true');
      assert.equal(await region('hoenn').getAttribute('aria-pressed'), 'false');
      assert.match(await page.locator('#map-focus-title').textContent() ?? '', /Kanto.*Route 1/);
      assert.deepEqual(await page.evaluate(() => window.pokecoTestMap!()!.getState().view), { kind: 'world' });

      const ecology = page.locator('#map-ecology');
      const advanced = ecology.locator('.ecology-advanced');
      await advanced.locator('summary').focus();
      await page.keyboard.press('Enter');
      for (const [language, method, condition, surf, morning] of [
        ['zh', '方式', '条件', '冲浪', '清晨'],
        ['ja', '出現方法', '条件', 'なみのり', '朝'],
        ['en', 'Method', 'Condition', 'Surfing', 'In the morning'],
      ]) {
        await page.locator('#map-language').selectOption(language);
        const methodControl = ecology.getByRole('combobox', { name: method, exact: true });
        const conditionControl = ecology.getByRole('combobox', { name: condition, exact: true });
        await methodControl.waitFor();
        assert.equal(await methodControl.locator('option[value="5"]').textContent(), surf);
        if (language === 'en') assert.match(await conditionControl.locator('option[value="3"]').textContent() ?? '', /morning/i);
        else assert.equal(await conditionControl.locator('option[value="3"]').textContent(), morning);
        await conditionControl.focus();
        assert.equal(await conditionControl.evaluate(select => document.activeElement === select), true);
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      }
      await advanced.locator('summary').click();
      const dock = page.locator('.ecology-dock');
      await dock.waitFor({ state: 'visible' });
      const boxes = await Promise.all([dock.boundingBox(), page.locator('.map-caption').boundingBox()]);
      const [dockBox, captionBox] = boxes;
      assert.ok(dockBox && captionBox && dockBox.y >= captionBox.y + captionBox.height,
        'The encounter dock must leave the overview control clear');
      await dock.locator('button').click({ trial: true });
      await page.locator('#zoom-in').click({ trial: true });
      await page.locator('#reset-map').click();
      const directory = page.locator('.layer-directory');
      if (await directory.getAttribute('open') === null) await directory.locator('summary').click();
      await page.locator('[data-transfer="za-coulant-story-distortion"]').click();
      const exit = page.locator('[data-transfer="za-coulant-story-distortion-exit"]');
      await exit.waitFor({ state: 'visible' });
      assert.equal(await page.locator('#map-ecology').isVisible(), false);
      assert.equal(await page.locator('#ecology-toggle').isVisible(), false);
      await exit.click();
      await page.waitForFunction(() => window.pokecoTestMap!()!.getState().view.kind === 'world');
      assert.equal(await page.locator('#map-ecology').isVisible(), true);
      assert.equal(await page.locator('#ecology-toggle').getAttribute('aria-pressed'), 'true');
      assert.match(await page.locator('.ecology-active-species').textContent() ?? '', /Charizard/);

      await page.goto(base + '?lang=en#pokedex/6?tab=distribution&location=88');
      await page.locator('#dex-tab-distribution[aria-selected="true"]').waitFor();
      assert.equal(await page.locator('.dex-results').isVisible(), width > 760);
      await page.locator('#dex-tab-moves').click();
      await page.locator('.dex-move-table').waitFor();
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      for (const [location, area, floor] of [[20, 114, 'wayward-hidden'], [10, 23, 'coronet-lake']] as const) {
        await page.goto(base + '?lang=en#map/ecology?location=' + location + '&area=' + area + '&version=14');
        await page.waitForFunction(sceneId => {
          const view = window.pokecoTestMap?.()?.getState().view;
          return view?.kind === 'scene' && view.sceneId === sceneId;
        }, 'platinum-' + floor);
        await page.locator('#map-ecology .ecology-record').first().waitFor({ state: 'attached' });
        assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      }
      for (const [version, edition] of [[29, 'us'], [30, 'um']] as const) {
        await page.goto(base + '?lang=en#map/ecology?location=1050&version=' + version);
        await page.waitForFunction(sceneId => {
          const view = window.pokecoTestMap?.()?.getState().view;
          return view?.kind === 'scene' && view.sceneId === sceneId;
        }, 'usum-' + edition + '-megalopolis');
        const panel = page.locator('#map-ecology');
        await panel.waitFor({ state: 'visible' });
        await panel.getByRole('heading', { name: 'Ultra Megalopolis', exact: true }).waitFor();
      }
      await page.goto(base + '?lang=en#pokedex/52?tab=distribution&version=29&variety=10107');
      const research = page.locator('#dex-pane-distribution');
      await research.getByRole('combobox', { name: 'Compare another edition' }).selectOption('32');
      await research.locator('[data-edition-comparison="29"]').getByText('Wild or fixed encounters').waitFor();
      await research.locator('[data-edition-comparison="32"]').getByText('Special acquisition').waitFor();
      await research.locator('.ecology-source').focus();
      assert.equal(await research.locator('.ecology-source').evaluate(link => document.activeElement === link), true);
      await research.locator('li.ecology-location:has([data-encounter-location="711"]) a').click();
      assert.match(new URL(page.url()).hash, /version=29/);
      assert.match(new URL(page.url()).hash, /variety=10107/);
      await page.locator('#map-ecology a[href^="#pokedex/52?"]').first().click();
      await page.locator('#dex-tab-distribution[aria-selected="true"]').waitFor();
      await page.locator('#dex-tab-moves').press('Enter');
      await page.locator('#dex-tab-moves[aria-selected="true"]').waitFor();
      const learnsets = page.locator('#dex-pane-moves');
      await learnsets.locator('.dex-move-table').waitFor();
      assert.equal(await learnsets.getByLabel('游戏版本').inputValue(), '29');
      assert.equal(await page.locator('#variety-select').inputValue(), '10107');
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      assert.deepEqual(errors, []);
      console.log(`Verified the encounter round trip, portal panel scope and Pokédex readout at ${width}px.`);
    } finally {
      await page.close();
    }
  }
}

async function checkNarration(browser: Browser, base: string) {
  for (const width of [1366, 320]) {
    const page = await mapPage(browser, width);
    try {
      await page.addInitScript(() => {
        const voiceTest = { spoken: 0, cancelled: 0, localVoices: true, text: '', voice: '' };
        Object.assign(window, { voiceTest });
        class Utterance {
          text: string;
          lang = '';
          voice?: { name: string };
          onstart?: () => void;
          constructor(text: string) { this.text = text; }
        }
        const cloud = { name: 'Remote matched voice', lang: 'zh-hans', localService: false };
        const local = { name: 'Local voice', lang: 'zh-CN', localService: true };
        Object.defineProperty(window, 'SpeechSynthesisUtterance', { configurable: true, value: Utterance });
        Object.defineProperty(window, 'speechSynthesis', { configurable: true, value: {
          getVoices: () => voiceTest.localVoices ? [cloud, local] : [cloud],
          speak: (request: Utterance) => {
            ++voiceTest.spoken;
            voiceTest.text = request.text;
            voiceTest.voice = request.voice?.name ?? '';
            request.onstart?.();
          },
          cancel: () => { ++voiceTest.cancelled; },
        } });
      });
      await page.goto(base + '?lang=en#pokedex/52');
      const play = page.getByRole('button', { name: 'Read Pokédex entry' });
      const stop = page.getByRole('button', { name: 'Stop narration' });
      const status = page.locator('#dex-narration-status');
      const entry = page.locator('.dex-flavor p');
      await play.waitFor();
      assert.equal(await play.getAttribute('aria-describedby'), 'dex-narration-status');
      assert.equal(await status.getAttribute('role'), 'status');
      assert.ok((await play.boundingBox())!.height >= 44);
      assert.equal(await page.evaluate('voiceTest.spoken'), 0);
      await play.press('Enter');
      await stop.waitFor();
      assert.equal(await status.textContent(), 'Reading the Pokédex entry.');
      assert.equal(await page.evaluate('voiceTest.voice'), 'Local voice');
      assert.equal(await page.evaluate('voiceTest.text'), await entry.textContent());
      assert.ok(await page.locator('.dex-flavor cite').textContent());
      await stop.press('Enter');
      assert.equal(await page.evaluate('voiceTest.cancelled'), 1);
      await play.press('Enter');
      await page.locator('#variety-select').selectOption('10107');
      assert.equal(await page.evaluate('voiceTest.cancelled'), 2);
      await play.press('Enter');
      await page.locator('#dex-tab-moves').press('Enter');
      assert.equal(await page.evaluate('voiceTest.cancelled'), 3);
      await page.locator('#dex-tab-profile').press('Enter');
      await play.press('Enter');
      await page.locator('#map-language').selectOption('ja');
      const playJapanese = page.getByRole('button', { name: '図鑑説明を読み上げる' });
      await playJapanese.waitFor();
      assert.equal(await page.evaluate('voiceTest.cancelled'), 4);
      await page.evaluate('voiceTest.localVoices = false');
      await playJapanese.press('Enter');
      assert.match(await status.textContent() ?? '', /端末の音声がありません/);
      assert.equal(await page.evaluate('voiceTest.spoken'), 4);
      assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
      console.log(`Verified opt-in local narration and keyboard controls at ${width}px.`);
    } finally {
      await page.close();
    }
  }
}

async function sample(browser: Browser, base: string, width: number) {
  const page = await mapPage(browser, width);
  try {
    await page.goto(base + '?lang=ja#map');
    await page.waitForFunction(() => window.pokecoTestMap?.());
    return await page.evaluate(async () => {
      const map = window.pokecoTestMap!()!;
      const renderer = map.renderer;
      const paint: number[] = [];
      const stop = renderer.diagnostics().observeDraw(milliseconds => paint.push(milliseconds));
      const frame = () => new Promise<number>(resolve => requestAnimationFrame(resolve));
      const quantile = (values: number[], p: number) => [...values].sort((a, b) => a - b)[Math.floor((values.length - 1) * p)];
      const kanto = map.renderer.featurePoint('kanto/viridian-city')!;
      const measurements = [];
      for (const [label, scale, center, span] of [
        ['overview', 1.03, [720, 465], 28], ['regional', 5.2, kanto, 45], ['close', 20, kanto, 8],
      ] as const) {
        paint.length = 0;
        let previous = await frame();
        let signature = 0;
        let totalQueries = 0;
        const queries: number[] = [];
        const frames: number[] = [];
        for (let i = 0; i < 100; i++) {
          map.setCamera({ center: [center[0] + Math.sin(i / 9) * span, center[1] + Math.cos(i / 12) * span / 2], scale }, { animate: false });
          const now = await frame();
          if (i >= 20) frames.push(now - previous);
          previous = now;
          const [w, h] = renderer.viewportSize;
          const start = performance.now();
          for (let j = 0; j < 40; j++) {
            const x = w * (0.15 + 0.7 * (j % 8) / 7);
            const y = h * (0.15 + 0.7 * Math.floor(j / 8) / 4);
            const hits = map.queryRenderedFeatures([x, y]);
            if (i >= 20) for (const { id } of hits) {
              for (let k = 0; k < id.length; k++) signature = (Math.imul(signature, 31) + id.charCodeAt(k)) | 0;
            }
          }
          if (i >= 20) {
            queries.push(performance.now() - start);
            totalQueries += 40;
          }
        }
        const draws = paint.slice(-80);
        measurements.push({ label, frames: frames.length, queries: totalQueries, signature,
          meanDrawMs: +(draws.reduce((sum, item) => sum + item, 0) / draws.length).toFixed(3),
          p95DrawMs: +quantile(draws, .95).toFixed(3), p95FrameMs: +quantile(frames, .95).toFixed(3),
          meanQueriesMs: +(queries.reduce((sum, item) => sum + item, 0) / queries.length).toFixed(3),
          p95QueriesMs: +quantile(queries, .95).toFixed(3) });
      }
      stop();
      return measurements;
    });
  } finally {
    await page.close();
  }
}

async function checkEmbeds(browser: Browser, base: string) {
  for (const width of [1366, 360]) {
    const page = await mapPage(browser, width);
    try {
      await page.goto(base + '?embed=map&lang=en#map');
      await page.locator('#atlas-canvas[tabindex]').waitFor();
      assert.equal(await page.locator('.site-header, .site-footer, .map-caption, .map-hud, .region-panel, .map-key, .workspace-top').evaluateAll(
        nodes => nodes.some(node => node.getClientRects().length > 0)), false);
      assert.deepEqual(await page.locator('#atlas-canvas').boundingBox(), { x: 0, y: 0, ...page.viewportSize() });
      await page.goto(base + '?embed=pokedex&theme=dark');
      await page.locator('#dex-search:enabled').fill('pikachu');
      await page.locator('.pokemon-result[data-species="25"]').click();
      await page.locator('#dex-detail-title').waitFor();
      assert.equal(await page.locator('html').getAttribute('data-theme'), 'dark');
      assert.equal(await page.locator('.site-header').isVisible(), false);
      if (width < 760) {
        const back = page.locator('#dex-browse');
        assert.ok((await back.boundingBox())!.y >= 0);
        await back.click();
        await page.locator('#dex-search').waitFor();
      }
    } finally {
      await page.close();
    }
  }
}

const live = process.argv[2] === '--live' ? new URL(process.argv[3]).href : undefined;
const actual = live ? { base: live, close: () => {} } : await serve();
const baselineArgument = live ? undefined : process.argv[2];
const baseline = baselineArgument && await serve(baselineArgument);
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });
try {
  if (baseline) {
    for (const [round, reverse] of [false, true, false].entries()) for (const width of [1366, 360]) {
      const [first, second] = reverse ? [actual.base, baseline.base] : [baseline.base, actual.base];
      const a = await sample(browser, first, width);
      const b = await sample(browser, second, width);
      const [previous, current] = reverse ? [b, a] : [a, b];
      assert.deepEqual(current.map(row => row.signature), previous.map(row => row.signature), 'Rendered hit results changed');
      console.log(JSON.stringify({ round: round + 1, width, baseline: previous, current }));
    }
  } else {
    await checkEmbeds(browser, actual.base);
    await checkDemo(browser, actual.base);
    await checkEditionLayerFlows(browser, actual.base);
    await checkEncounterAndReadout(browser, actual.base);
    if (!live) await checkNarration(browser, actual.base);
  }
} finally {
  await browser.close();
  if (baseline) baseline.close();
  actual.close();
}
