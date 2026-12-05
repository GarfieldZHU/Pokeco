import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type * as Api from '../typescript/api.ts';
import type * as Controller from '../typescript/atlas-controller.ts';
import type * as Projection from '../typescript/world-projection.ts';
import type { AtlasManifestV1, AtlasTransfer, ViewRef } from '../typescript/atlas-types.ts';

const root = new URL('../dist/', import.meta.url);
const manifest: AtlasManifestV1 = JSON.parse(await readFile(new URL('api/v1/manifest.json', root), 'utf8'));
const manifestUrl = new URL('https://atlas.test/Pokeco/api/v1/manifest.json');
const remote = new URL(manifest.assetBase, manifestUrl);
const assets = new URL('assets/' + manifest.releaseId + '/', root);
const { createAtlasClient, mountAtlas, attachAtlasFrame } = await import(new URL(manifest.entry, assets).href) as typeof Api;
const { atlasFrameMessage, exactFrameOrigin, exposeAtlasFrame } = await import(new URL('atlas-frame.js', assets).href);
const { attachAtlas } = await import(new URL('atlas-controller.js', assets).href) as typeof Controller;
const { worldSheetTransform } = await import(new URL('world-projection.js', assets).href) as typeof Projection;
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => {
  const href = String(url);
  assert.ok(href.startsWith(remote.href));
  const file = href.slice(remote.href.length);
  return new Response(new Uint8Array(await readFile(new URL(file, assets))));
};

const noop = () => {};
const context = new Proxy({
  createLinearGradient: () => ({ addColorStop: noop }),
  createRadialGradient: () => ({ addColorStop: noop }),
  measureText: (text: string) => ({ width: text.length * 8 }),
  isPointInPath: () => false,
}, { get: (obj, key) => Reflect.get(obj, key) ?? noop, set: Reflect.set });
class ElementStub extends EventTarget {
  readonly ownerDocument = documentStub;
  readonly dataset: Record<string, string> = {};
  readonly style: Record<string, string> = {};
  readonly children: ElementStub[] = [];
  parent: ElementStub | undefined;
  textContent = '';
  value = '';
  setAttribute() {}
  setPointerCapture() {}
  hasPointerCapture() { return false; }
  getBoundingClientRect() { return { width: 360, height: 430 }; }
  getContext() { return context; }
  append(...children: ElementStub[]) {
    for (const child of children) child.parent = this;
    this.children.push(...children);
  }
  replaceChildren(...children: ElementStub[]) {
    this.children.length = 0;
    this.append(...children);
  }
  remove() {
    if (this.parent) this.parent.children.splice(this.parent.children.indexOf(this), 1);
  }
}
const documentStub = { createElement: () => new ElementStub() };
const windowStub = Object.assign(new EventTarget(), { matchMedia: () => ({ matches: true }), devicePixelRatio: 2 });
Object.assign(globalThis, {
  document: documentStub, window: windowStub,
  ResizeObserver: class { observe() {} disconnect() {} },
  Path2D: class { moveTo() {} lineTo() {} quadraticCurveTo() {} closePath() {} arc() {} rect() {} roundRect() {} addPath() {} },
});
let frameId = 0;
const frames = new Map<number, (time: number) => void>();
globalThis.requestAnimationFrame = callback => { frames.set(++frameId, callback); return frameId; };
globalThis.cancelAnimationFrame = id => { frames.delete(id); };
function render() {
  const callbacks = [...frames.values()];
  frames.clear();
  for (const callback of callbacks) callback(performance.now());
}

const client = await createAtlasClient({ manifestUrl, manifest });
const container = new ElementStub();
const otherContainer = new ElementStub();
const map = await mountAtlas(container as unknown as HTMLElement, { client, activation: 'notify', locale: 'en' });
const second = await mountAtlas(otherContainer as unknown as HTMLElement, { client });
const surface: ViewRef = { kind: 'region', sheetId: 'emerald' };
const worldCanvas = new ElementStub();
const worldMap = await attachAtlas(worldCanvas as unknown as HTMLCanvasElement, { client });
try {
  const hgssSheet = worldMap.data.worldSheets.find(item => item.id === 'hgss')!;
  const projected = worldSheetTransform(hgssSheet.sheet, worldMap.data.atlas.regions);
  const center = projected.project([518.5, 300.5]);
  worldMap.setCamera({ center, scale: 30 }, { animate: false });
  render();
  assert.deepEqual(worldMap.getState().view, { kind: 'world' });
  assert.equal(worldMap.renderer.focusedWorldRoads(), 'hgss');
  const routeHit = () => worldMap.queryRenderedFeatures(worldMap.project(center)).some(item => item.id === 'kanto/route-17');
  assert.equal(routeHit(), true);
  worldMap.setLayerVisibility('route:bike', false);
  assert.equal(routeHit(), false);
  worldMap.setLayerVisibility('route:bike', true);

  const crossing = 'kanto/route-27';
  const atlasCrossing = await client.getFeature({ namespace: 'pokeco', id: crossing });
  assert.deepEqual(worldMap.renderer.featurePoint(crossing),
    atlasCrossing?.placements.find(placement => placement.view.kind === 'world')?.anchor);
  const seam = hgssSheet.cuts[0];
  const routeAtSeam = projected.project([seam, 333.5]);
  worldMap.setCamera({ center: routeAtSeam, scale: worldMap.renderer.maxCameraScale }, { animate: false });
  render();
  for (const x of [seam - 0.75, seam + 0.75]) {
    const position = projected.project([x, 333.5]);
    assert.ok(worldMap.queryRenderedFeatures(worldMap.project(position)).some(item => item.id === crossing));
  }
  assert.deepEqual(worldMap.getState().view, { kind: 'world' });

  const oceanId = 'terrain:ocean';
  const oceanChanges: boolean[] = [];
  const stopOcean = worldMap.on('layerchange', ({ payload: { layerId, visible } }) => {
    if (layerId === oceanId) oceanChanges.push(visible);
  });
  worldMap.setLayerVisibility(oceanId, false);
  render();
  assert.equal(worldMap.listLayers().find(layer => layer.id === oceanId)?.visible, false);
  assert.equal(second.listLayers().find(layer => layer.id === oceanId)?.visible, true);
  assert.equal(worldMap.listLayers().find(layer => layer.id === 'terrain:textures')?.visible, true);
  worldMap.setLayerVisibility(oceanId, true);
  assert.deepEqual(oceanChanges, [false, true]);
  stopOcean();

  for (const [sheetId, id, mode, sceneId, spot] of [
    ['platinum', 'sinnoh/route-230', 'surf', 'platinum-lake-verity', 'sinnoh/twinleaf-town'],
    ['black-white', 'unova/route-18', 'walk', 'bw-pinwheel-skyarrow', 'unova/skyarrow-bridge'],
    ['x-y', 'kalos/route-22', 'walk', 'xy-coumarine-azure-bay', 'kalos/azure-bay'],
    ['sun-moon', 'alola/melemele-akala-ferry', 'ferry', 'sm-hauoli-iki', 'alola/iki-town'],
    ['sword-shield', 'galar/route-10', 'walk', 'swsh-south-wild-area', 'galar/rolling-fields'],
    ['scarlet-violet', 'paldea/poco-mesagoza-corridor', 'walk', 'sv-poco-mesagoza', 'paldea/los-platos'],
  ] as const) {
    const ref = { namespace: 'pokeco', id };
    const layer = 'route:' + mode;
    const feature = await client.getFeature(ref);
    const at = feature?.placements.find(placement => placement.view.kind === 'world')?.anchor;
    assert.ok(at, id);
    worldMap.setCamera({ center: at, scale: 20 }, { animate: false });
    render();
    assert.deepEqual(worldMap.renderer.featurePoint(id), at);
    assert.ok(worldMap.queryRenderedFeatures(worldMap.project(at)).some(item => item.id === id), id);
    worldMap.setLayerVisibility(layer, false);
    assert.equal(worldMap.queryRenderedFeatures(worldMap.project(at)).some(item => item.id === id), false, id);
    worldMap.setLayerVisibility(layer, true);
    const sheetView = { kind: 'region', sheetId } as const;
    await worldMap.setView(sheetView);
    assert.throws(() => worldMap.setLayerVisibility(oceanId, false), { code: 'INVALID_ARGUMENT' });
    const local = feature?.placements.find(({ view }) => view.kind === 'region' && view.sheetId === sheetId)?.anchor;
    assert.ok(local);
    worldMap.focusFeature(ref, { animate: false });
    const [x, y] = worldMap.unproject(worldMap.project(local));
    assert.ok(Math.hypot(x - local[0], y - local[1]) < 1e-9, id);
    const view = { kind: 'scene', sceneId } as const;
    await worldMap.setView(view);
    worldMap.setSelection({ namespace: 'pokeco', id: spot });
    assert.equal(worldMap.getState().selection?.id, spot);
    await worldMap.goBack();
    assert.deepEqual(worldMap.getState().view, sheetView);
    await worldMap.goBack();
    assert.deepEqual(worldMap.getState().view, { kind: 'world' });
    assert.equal(worldMap.listLayers().find(item => item.id === oceanId)?.visible, true);
  }

  const worldDive = (await client.getView(surface)).transfers!.find(transfer => transfer.id === 'route-126-down')!;
  const diveCenter = worldMap.renderer.featurePoint(worldDive.from.feature.id)!;
  worldMap.setCamera({ center: diveCenter, scale: 8 }, { animate: false });
  await worldMap.followTransfer(worldDive.id);
  assert.deepEqual(worldMap.getState().view, worldDive.to.view);
  await worldMap.followTransfer(worldDive.reverseId);
  assert.deepEqual(worldMap.getState(), {
    view: { kind: 'world' }, selection: worldDive.from.feature, camera: { center: diveCenter, scale: 8 },
  });
  await worldMap.goBack();
  assert.deepEqual(worldMap.getState().view, { kind: 'world' });
  await worldMap.followTransfer(worldDive.id);
  await worldMap.followTransfer('sootopolis-up');
  const sootopolis = 'hoenn/sootopolis-city';
  assert.deepEqual(worldMap.getState(), {
    view: { kind: 'world' }, selection: { namespace: 'pokeco', id: sootopolis },
    camera: { center: worldMap.renderer.featurePoint(sootopolis), scale: 8 },
  });

  async function verifyLayerEntry(id: string, sceneId: string, aligned: boolean) {
    const entry = worldMap.availableTransfers().find(item => item.id === id)!;
    const center = worldMap.renderer.featurePoint(entry.from.feature.id)!;
    worldMap.setCamera({ center, scale: Math.min(worldMap.renderer.maxCameraScale, 95) }, { animate: false });
    const start = worldMap.getState().camera;
    await worldMap.followTransfer(id);
    assert.deepEqual(worldMap.getState().view, { kind: 'scene', sceneId });
    if (aligned) {
      const at = worldMap.renderer.featurePoint(entry.to.feature.id)!;
      assert.ok(Math.hypot(at[0] - center[0], at[1] - center[1]) < 1e-8, id);
      assert.deepEqual(worldMap.getState().camera, start, id);
      const screen = worldMap.project(center);
      assert.ok(worldMap.queryRenderedFeatures(screen).some(ref => ref.id === entry.to.feature.id), id);
      assert.ok(Math.hypot(...worldMap.unproject(screen).map((value, axis) => value - center[axis])) < 1e-8, id);
    }
    await worldMap.followTransfer(entry.reverseId);
    assert.equal(worldMap.getState().view.kind, 'world', id);
    assert.equal(worldMap.getState().selection?.id, entry.from.feature.id, id);
  }
  await verifyLayerEntry('slowpoke-well', 'hgss-slowpoke-well-b1', true);
  await verifyLayerEntry('route-126-layer', 'hoenn-route-126-layer', true);
  await verifyLayerEntry('undella-abyssal', 'bw-abyssal-ruins-1f', true);
  await verifyLayerEntry('sun-ultra-space', 'sm-ultra-space', false);
  await verifyLayerEntry('moon-ultra-space', 'sm-ultra-space', false);
  await worldMap.followTransfer('route-128-down');
  await worldMap.followTransfer('seafloor-cavern-entry');
  assert.deepEqual(worldMap.getState().view, { kind: 'scene', sceneId: 'hoenn-seafloor-cavern-entry' });
  await worldMap.followTransfer('seafloor-cavern-entry-exit');
  await worldMap.followTransfer('route-128-up');
  assert.deepEqual(worldMap.getState().view, { kind: 'world' });
  await worldMap.followTransfer('turnback-cave-entry');
  await worldMap.followTransfer('turnback-distortion');
  assert.deepEqual(worldMap.getState().view, { kind: 'scene', sceneId: 'platinum-distortion-world' });
  await worldMap.followTransfer('turnback-distortion-exit');
  await worldMap.followTransfer('turnback-cave-entry-exit');
  assert.deepEqual(worldMap.getState().view, { kind: 'world' });
  await worldMap.followTransfer('zero-gate');
  const station = worldMap.renderer.featurePoint('paldea/research-station-3')!;
  await worldMap.followTransfer('area-zero-lower');
  assert.deepEqual(worldMap.getState().view, { kind: 'scene', sceneId: 'sv-area-zero-lower' });
  const lowerStation = worldMap.renderer.featurePoint('paldea/research-station-3')!;
  assert.ok(Math.hypot(station[0] - lowerStation[0], station[1] - lowerStation[1]) < 1e-8);
  await worldMap.followTransfer('area-zero-lower-exit');
  await worldMap.followTransfer('zero-gate-exit');
  assert.deepEqual(worldMap.getState().view, { kind: 'world' });

  const events: string[] = [];
  const stop = map.on('viewchange', ({ view }) => events.push(view.kind));
  const cancelled = assert.rejects(map.setView({ kind: 'region', sheetId: 'hgss' }), { code: 'ABORTED' });
  await map.setView(surface);
  await cancelled;
  assert.deepEqual(events, ['region']);
  assert.deepEqual(second.getState().view, { kind: 'world' });

  const group = { id: 'test', view: surface, features: [{
    id: 'note', label: 'Test point', interactive: true,
    geometry: { type: 'Point' as const, coordinates: [370, 350] as const },
  }] };
  const note = { namespace: 'test', id: 'note' };
  map.setOverlay(group);
  map.setCamera({ center: [370, 350], scale: 2 }, { animate: false });
  render();
  const screen = map.project([370, 350]);
  assert.deepEqual(map.unproject(screen), [370, 350]);
  assert.deepEqual(map.queryRenderedFeatures(screen)[0], note);
  map.setSelection(note);
  assert.deepEqual(map.getState().selection, note);
  let keyboardActivation = false;
  const off = map.on('featureactivate', event => { keyboardActivation = event.source === 'keyboard'; });
  const canvas = container.children[0].children[0];
  canvas.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter', repeat: false }));
  off();
  assert.equal(keyboardActivation, true);
  map.setLayerVisibility('annotations', false);
  assert.equal(map.queryRenderedFeatures(screen).some(item => item.namespace === 'test'), false);
  assert.equal(map.getState().selection, null);
  map.setLayerVisibility('annotations', true);
  assert.throws(() => map.updateOverlay('test', { upsert: [{ ...group.features[0], geometry: { type: 'Point', coordinates: [9999, 0] } }] }),
    { code: 'INVALID_ARGUMENT' });
  assert.deepEqual(map.queryRenderedFeatures(screen)[0], note);
  map.updateOverlay('test', { remove: ['note'] });
  assert.equal(map.queryRenderedFeatures(screen).some(item => item.namespace === 'test'), false);

  const cycle = await client.queryFeatures({ view: surface, bounds: [350, 245, 420, 350], layerIds: ['route:bike'] });
  assert.ok(cycle.items.some(item => item.ref.id === 'hoenn/seaside-cycling-road'));
  const cyclePath = map.project([399.5, 300.5]);
  const cyclingRoad = () => map.queryRenderedFeatures(cyclePath).some(item => item.id === 'hoenn/seaside-cycling-road');
  assert.equal(cyclingRoad(), true);
  map.setLayerVisibility('route:bike', false);
  assert.equal(cyclingRoad(), false);
  map.setLayerVisibility('route:bike', true);

  const metadata = await client.getView(surface);
  const dive: AtlasTransfer = metadata.transfers!.find(item => item.id === 'route-126-down')!;
  assert.deepEqual(dive.requires, ['surf', 'dive']);
  await map.followTransfer(dive.id);
  assert.deepEqual(map.getState().view, dive.to.view);
  assert.deepEqual(map.getState().selection, dive.to.feature);
  await map.followTransfer(dive.reverseId);
  assert.deepEqual(map.getState().view, surface);
  assert.deepEqual(map.getState().selection, dive.from.feature);
  assert.equal((await client.getView(dive.to.view)).layer, 'underwater');

  const hgss: ViewRef = { kind: 'region', sheetId: 'hgss' };
  await map.setView(hgss);
  map.setCamera({ center: [518.5, 300.5], scale: 1000 }, { animate: false });
  render();
  const [left, top] = map.unproject([0, 0]);
  const [right, bottom] = map.unproject([360, 430]);
  assert.ok(Math.abs(right - left - 16) < 1e-8);
  assert.ok(bottom - top >= 12);
  const [routeX, routeY] = map.project([518.5, 300.5]);
  assert.ok(map.queryRenderedFeatures([routeX + 5, routeY]).some(item => item.id === 'kanto/route-17'));
  canvas.dispatchEvent(Object.assign(new Event('keydown'), { key: '+', repeat: false }));
  assert.ok(Math.abs(map.unproject([360, 430])[0] - map.unproject([0, 0])[0] - 16) < 1e-8);

  const cyclingScene: ViewRef = { kind: 'scene', sceneId: 'hgss-cycling-road' };
  assert.equal((await client.getView(cyclingScene)).layers?.some(layer => layer.id === 'route:bike'), true);
  await map.setView(cyclingScene);
  render();
  assert.ok(map.queryRenderedFeatures(map.project([39.5, 64.5])).some(item => item.id === 'kanto/route-17'));
  await map.setView(surface);
  stop();

  const sender = {} as Window;
  const origin = exactFrameOrigin('https://example.test');
  const event = { origin, source: sender, data: { channel: 'pokeco-atlas', version: 1, session: 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', kind: 'hello' } };
  const message = (changes: Partial<MessageEvent>) => atlasFrameMessage({ ...event, ...changes } as MessageEvent, origin, sender);
  assert.equal(message({})?.kind, 'hello');
  assert.equal(message({ origin: 'https://another.test' }), undefined);
  assert.equal(message({ source: {} as Window }), undefined);
  assert.equal(message({ data: { ...event.data, version: 2 } }), undefined);
  assert.throws(() => exactFrameOrigin('*'), { code: 'INVALID_ARGUMENT' });

  const parentWindow = new EventTarget();
  const childWindow = new EventTarget();
  const childOrigin = 'https://atlas.test';
  const makeMessage = (data: unknown, origin: string, source: object) => Object.assign(new Event('message'), { data, origin, source });
  const childProxy = { postMessage(data: unknown, target: string) {
    assert.equal(target, childOrigin);
    queueMicrotask(() => childWindow.dispatchEvent(makeMessage(data, origin, parentProxy)));
  } };
  const parentProxy = { postMessage(data: unknown, target: string) {
    assert.equal(target, origin);
    queueMicrotask(() => parentWindow.dispatchEvent(makeMessage(data, childOrigin, childProxy)));
  } };
  const iframe = Object.assign(new EventTarget(), { contentWindow: childProxy }) as unknown as HTMLIFrameElement;
  Object.assign(globalThis, { window: Object.assign(childWindow, { parent: parentProxy }) });
  const close = exposeAtlasFrame(map, origin);
  Object.assign(globalThis, { window: parentWindow });
  const frame = await attachAtlasFrame(iframe, { origin: childOrigin });
  try {
    assert.deepEqual((await frame.request('getState')).view, surface);
    await frame.request('followTransfer', 'route-126-down');
    assert.deepEqual((await frame.request('getState')).view, dive.to.view);
    await assert.rejects(frame.request('followTransfer', 'not-a-transfer'), { code: 'NOT_FOUND' });
    await frame.request('followTransfer', 'route-126-up');
    assert.deepEqual((await frame.request('getState')).view, surface);
  } finally {
    frame.destroy();
    close();
    Object.assign(globalThis, { window: windowStub });
  }

} finally {
  worldMap.destroy();
  map.destroy();
  assert.equal(container.children.length, 0);
  assert.throws(() => map.getState(), { code: 'DISPOSED' });
  assert.deepEqual(second.getState().view, { kind: 'world' });
  second.destroy();
  assert.equal(frames.size, 0);
  client.dispose();
  globalThis.fetch = originalFetch;
}
console.log('Verified independent controllers at 360 CSS px, continuous-world projection and route hits, layers, Hoenn Dive, overlays, spatial queries, and iframe validation.');
