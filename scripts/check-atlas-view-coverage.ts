import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import type { AtlasLayer, AtlasTransfer, ViewMetadata, ViewRef } from '../typescript/atlas-types.ts';

// This audit also accepts a live base URL and a specific published commit.
const published = process.argv[2];
const expectedCommit = process.argv[3];
const server = published ? undefined : previewServer();
if (server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}
const address = server?.address();
const base = new URL(published ?? `http://127.0.0.1:${typeof address === 'object' && address?.port}/`);
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });
try {
  for (const width of [1366, 1080, 360, 320]) {
    const page = await browser.newPage({
      viewport: { width, height: width === 1080 ? 710 : width > 760 ? 900 : 800 },
      hasTouch: width < 760, isMobile: width < 760, reducedMotion: 'reduce',
    });
    const errors: string[] = [];
    const illustrations = new Set<string>();
    page.on('response', response => {
      const url = new URL(response.url());
      if (!url.pathname.includes('/buildings/')) return;
      if (response.ok() && response.headers()['content-type']?.startsWith('image/webp')) {
        illustrations.add(url.pathname.split('/').at(-1)!);
      } else errors.push('Missing illustration ' + url.pathname);
    });
    page.on('pageerror', error => errors.push(error.message));
    try {
      await page.goto(new URL('?lang=en#map', base).href);
      await page.waitForFunction(() => window.pokecoTestMap?.());
      const result = await page.evaluate(async () => {
        const map = window.pokecoTestMap!()!;
        const { commit } = await (await fetch(new URL('release.json', window.location.href))).json() as { commit: string | null };
        const failures: string[] = [];
        const key = (view: ViewRef) => view.kind === 'world' ? 'world' : view.kind === 'region' ? view.sheetId : view.sceneId;
        const world = { kind: 'world' } as const;
        const sceneById = new Map(map.data.scenes.map(scene => [scene.id, scene]));
        const html = document.documentElement;
        const canvas = document.querySelector<HTMLCanvasElement>('#atlas-canvas')!;
        let rendered = 0;
        let transfers = 0;
        let crops = 0;
        let exteriors = 0;
        const roofsBySheet: Record<string, number> = {};
        const frame = () => new Promise<void>(done => requestAnimationFrame(() => done()));
        const area = ([a, b, c, d]: ViewMetadata['bounds']) => (c - a) * (d - b);
        const equal = (actual: unknown, expected: unknown) => JSON.stringify(actual) === JSON.stringify(expected);
        const assertLayer = (layers: readonly AtlasLayer[]) =>
          layers.some(layer => layer.id === 'terrain') && layers.some(layer => layer.id === 'places');
        for (const view of map.views) {
          const id = key(view.view);
          try {
            await map.setView(view.view);
            await frame();
            if (!equal(map.getState().view, view.view) || !assertLayer(map.listLayers()) || !canvas.width || !canvas.height || area(view.bounds) <= 0) {
              throw new Error('view, layer, or canvas unavailable');
            }
            if (view.view.kind === 'scene') {
              const scene = sceneById.get(view.view.sceneId);
              const coordinates = view.coordinates;
              if (!scene || !scene.places.every(place => {
                const point = map.renderer.featurePoint(place.location);
                return point && (!coordinates || place.cell.every((cell, axis) =>
                  Math.abs(point[axis] - (coordinates.origin[axis] + (cell + .5) * coordinates.cell)) < 1e-8));
              })) {
                throw new Error('scene anchors missing from renderer');
              }
            }
            const before = map.getState().camera;
            const camera = { center: before.center, scale: before.scale * 1.35 };
            map.setCamera(camera, { animate: false });
            await frame();
            if (!Number.isFinite(map.getState().camera.scale) || !equal(map.getState().view, view.view)) throw new Error('zoom changed view');
            rendered++;
          } catch (error) {
            failures.push(id + ' · ' + String(error));
          }
          for (const transfer of view.transfers ?? []) {
            const { id, from, to } = transfer as AtlasTransfer;
            try {
              await map.setView(from.view);
              await map.followTransfer(id);
              await frame();
              const arrival = map.getState();
              const inset = to.view.kind === 'scene' && map.views.find(view => key(view.view) === key(to.view))
                ?.surfaceDetail;
              const continuous = from.view.kind === 'world' && inset && inset.kind === 'inset';
              if (!equal(arrival.view, continuous ? world : to.view) || !equal(arrival.selection, to.feature)) {
                throw new Error('incorrect arrival ' + key(arrival.view));
              }
              if (continuous) {
                const [left, top, right, bottom] = inset.bounds;
                const [x, y] = arrival.camera.center;
                if (x < left || x > right || y < top || y > bottom) throw new Error('arrival outside destination inset');
              }
              transfers++;
            } catch (error) {
              failures.push(key(from.view) + '/' + id + ' · ' + String(error));
            }
          }
        }
        await map.setView(world);
        for (const patch of map.data.surfacePatches ?? []) {
          try {
            map.focusSurfaceDetail(patch.sceneId, { animate: false });
            await frame();
            const [left, top, right, bottom] = patch.bounds;
            const { view, camera: { center: [x, y] } } = map.getState();
            if (!equal(view, world) || x < left || x > right || y < top || y > bottom) throw new Error('wrong world crop');
            crops++;
          } catch (error) {
            failures.push(patch.sceneId + ' · ' + String(error));
          }
        }
        // Compare the whole canvas with the same camera, terrain and clock.
        // Hide text so a label cannot stand in for a missing roof.
        map.setLayerVisibility('places', false);
        // Shared landmark IDs can also identify a road endpoint. Isolate roofs.
        map.setLayerVisibility('routes', false);
        const ink = canvas.getContext('2d')!;
        const settle = async () => {
          for (let i = 0; i < 240; i++) {
            await frame();
            if (!map.renderer.diagnostics().busy()) {
              await frame();
              if (!map.renderer.diagnostics().busy()) return;
            }
          }
          throw new Error('Timed out waiting for town tiles');
        };
        const pixels = () => new Uint32Array(ink.getImageData(0, 0, canvas.width, canvas.height).data.buffer);
        for (const town of map.data.townBuildings ?? []) {
          try {
            map.focusTownExterior(town.townId, { animate: false });
            await settle();

            if (map.renderer.focusedTownExterior() !== town.townId)
              throw new Error('Town did not retain focus');
            const origin = canvas.getBoundingClientRect();
            const controls = Array.from(canvas.parentElement!.querySelectorAll(':scope > .map-hud > *, :scope > .map-caption, :scope > .atlas-minimap'),
              node => node.getBoundingClientRect()).filter(box => box.width && box.height);
            const shown = pixels();
            const roofs = town.buildings.map(building => {
              const point = map.renderer.featurePoint(building.id);
              if (!point || !equal(map.getState().view, world)) throw new Error('Missing ' + building.id);
              const [x, y] = map.project(point);
              if (!map.queryRenderedFeatures([x, y]).some(hit => hit.id === building.id))
                throw new Error('Missing hit ' + building.id);
              const scale = map.project([point[0] + town.cell, point[1]])[0] - x;
              const [w, h] = building.size.map(size => size * scale / 2);
              if (x-w < 0 || y-h < 0 || x+w > canvas.clientWidth || y+h > canvas.clientHeight)
                throw new Error('Clipped ' + building.id);
              const px = origin.left + x, py = origin.top + y;
              if (controls.some(box => px + w > box.left && px - w < box.right && py + h > box.top && py - h < box.bottom))
                throw new Error('HUD overlaps ' + building.id);
              if (document.elementFromPoint(px, py)?.closest('.map-hud'))
                throw new Error('HUD intercepts ' + building.id);
              return { id: building.id, x, y, w, h };
            });
            map.setLayerVisibility('buildings', false);
            await settle();
            for (const { id, x, y } of roofs) {
              if (map.queryRenderedFeatures([x, y]).some(hit => hit.id === id))
                throw new Error('Hidden exterior still selectable ' + id);
            }
            const hidden = pixels();
            map.setLayerVisibility('buildings', true);
            await settle();
            const restored = pixels();
            const ratio = canvas.width / canvas.clientWidth;
            for (const { id, x, y, w, h } of roofs) {
              let changed = 0;
              for (let j = Math.ceil((y-h)*ratio); j < (y+h)*ratio; j++) {
                for (let i = Math.ceil((x-w)*ratio); i < (x+w)*ratio; i++) {
                  const p = j*canvas.width+i;
                  if (shown[p] !== hidden[p]) changed++;
                  if (shown[p] !== restored[p]) throw new Error('Unstable roof ' + id);
                }
              }
              if (changed < 5) throw new Error('No painted exterior ' + id);
            }
            exteriors++;
            roofsBySheet[town.sheetId] = (roofsBySheet[town.sheetId] ?? 0) + roofs.length;
          } catch (error) {
            map.setLayerVisibility('buildings', true);
            failures.push(town.townId + ' · ' + String(error));
          }
        }
        return { commit, rendered, transfers, crops, exteriors, roofsBySheet, failures, overflows: html.scrollWidth > innerWidth };
      });
      if (expectedCommit) assert.equal(result.commit, expectedCommit, 'Demo is serving a different commit');
      assert.deepEqual(errors, [], 'Browser errors');
      assert.deepEqual(result.failures, [], `${width}px map coverage`);
      assert.ok(!result.overflows, `${width}px viewport overflow`);
      assert.ok(result.rendered >= 81 && result.transfers >= 183 && result.crops >= 17 && result.exteriors >= 80, 'Published view coverage fell below the audit baseline');
      for (const file of ['bell.webp', 'ruin.webp', 'well.webp', 'goldenrod.webp', 'celadon.webp', 'tree.webp', 'raft.webp', 'space.webp', 'tent.webp', 'gondola.webp', 'temple.webp', 'library.webp', 'tv.webp', 'beacon.webp', 'villa.webp', 'fossil-hall.webp', 'global-terminal.webp', 'veilstone-store.webp']) {
        assert.ok(illustrations.has(file), 'No image request for ' + file);
      }
      console.log(JSON.stringify({ width, ...result }));
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  server?.close();
}
