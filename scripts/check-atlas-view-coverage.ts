import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import type { AtlasLayer, AtlasTransfer, ViewMetadata, ViewRef } from '../typescript/atlas-types.ts';
import type { MapController } from '../typescript/atlas-controller.ts';

declare global {
  interface Window { auditMap?: () => MapController; }
}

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
  for (const width of [1366, 360]) {
    const page = await browser.newPage({
      viewport: { width, height: width > 760 ? 900 : 800 },
      hasTouch: width < 760, isMobile: width < 760, reducedMotion: 'reduce',
    });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    try {
      // Expose only the public controller of the served build. Do not substitute its renderer or data.
      await page.route('**/main.js', async route => {
        const result = await route.fetch({ maxRetries: 2 });
        await route.fulfill({ response: result, body: (await result.text()) + '\nwindow.auditMap=()=>map;' });
      });
      await page.goto(new URL('?lang=en#map', base).href);
      await page.waitForFunction('window.auditMap?.()');
      const result = await page.evaluate(async () => {
        const map = window.auditMap!();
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
        for (const town of map.data.townBuildings ?? []) {
          try {
            map.focusTownExterior(town.townId, { animate: false });
            await frame();
            if (!equal(map.getState().view, world) || !town.buildings.every(building => map.renderer.featurePoint(building.id))) {
              throw new Error('town or roof anchors missing');
            }
            exteriors++;
          } catch (error) {
            failures.push(town.townId + ' · ' + String(error));
          }
        }
        return { commit, rendered, transfers, crops, exteriors, failures, overflows: html.scrollWidth > innerWidth };
      });
      if (expectedCommit) assert.equal(result.commit, expectedCommit, 'Demo is serving a different commit');
      assert.deepEqual(errors, [], 'Browser errors');
      assert.deepEqual(result.failures, [], `${width}px map coverage`);
      assert.ok(!result.overflows, `${width}px viewport overflow`);
      assert.ok(result.rendered >= 81 && result.transfers >= 183 && result.crops >= 17 && result.exteriors >= 4, 'Published view coverage fell below the audit baseline');
      console.log(JSON.stringify({ width, ...result }));
    } finally {
      await page.close();
    }
  }
} finally {
  await browser.close();
  server?.close();
}
