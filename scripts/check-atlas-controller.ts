import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import type * as Api from '../typescript/api.ts';
import type * as Controller from '../typescript/atlas-controller.ts';
import type * as Projection from '../typescript/world-projection.ts';
import type { AtlasController, AtlasManifestV1, AtlasTransfer, OverlayFeature, Point, ViewRef } from '../typescript/atlas-types.ts';

const root = new URL('../dist/', import.meta.url);
const manifest: AtlasManifestV1 = JSON.parse(await readFile(new URL('api/v1/manifest.json', root), 'utf8'));
const manifestUrl = new URL('https://atlas.test/Pokeco/api/v1/manifest.json');
const remote = new URL(manifest.assetBase, manifestUrl);
const assets = new URL('assets/' + manifest.releaseId + '/', root);
const { createAtlasClient, mountAtlas, attachAtlasFrame, AtlasError } = await import(new URL(manifest.entry, assets).href) as typeof Api;
const { atlasFrameMessage, exactFrameOrigin, exposeAtlasFrame } = await import(new URL('atlas-frame.js', assets).href);
const { attachAtlas } = await import(new URL('atlas-controller.js', assets).href) as typeof Controller;
const { worldSheetTransform } = await import(new URL('world-projection.js', assets).href) as typeof Projection;
assert.equal(AtlasError, (await import(new URL('atlas-types.js', assets).href)).AtlasError,
  'The frame bridge and the SDK must recognize the same errors');
const originalFetch = globalThis.fetch;
globalThis.fetch = async url => {
  const href = String(url);
  assert.ok(href.startsWith(remote.href));
  const file = href.slice(remote.href.length);
  return new Response(new Uint8Array(await readFile(new URL(file, assets))));
};

const noop = () => {};
const context = new Proxy({
  createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }),
  getTransform: () => ({ a: 1, d: 1, e: 0, f: 0 }),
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
  Path2D: class { moveTo() {} lineTo() {} quadraticCurveTo() {} bezierCurveTo() {} closePath() {} arc() {} rect() {} roundRect() {} addPath() {} },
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

function customPin(id: string, coordinates: Point): OverlayFeature {
  return { id, label: id, interactive: true, geometry: { type: 'Point', coordinates },
    style: { color: '#176b53', markerSize: 9 }, properties: { tags: ['demo', id] } };
}

function assertCustomHit(map: AtlasController, namespace: string, id: string, point: Point, visible = true): void {
  const screen = map.project(point);
  assert.ok(Math.hypot(...map.unproject(screen).map((coordinate, index) => coordinate - point[index])) < 1e-8);
  assert.equal(map.queryRenderedFeatures(screen).some(ref => ref.namespace === namespace && ref.id === id), visible,
    `${namespace}/${id} at ${point.join(', ')} in ${JSON.stringify(map.getState().view)}`);
}

const client = await createAtlasClient({ manifestUrl, manifest });
const container = new ElementStub();
const otherContainer = new ElementStub();
await assert.rejects(attachAtlas(new ElementStub() as unknown as HTMLCanvasElement, { client, renderer: 'invalid' as 'webgl2' }),
  { code: 'INVALID_ARGUMENT' });
const map = await mountAtlas(container as unknown as HTMLElement, { client, activation: 'notify', locale: 'en' });
assert.deepEqual(map.getTimeOfDay(), { mode: 'day', resolved: 'day', enabled: false });
const timeEvents: string[] = [];
const unsubscribeTime = map.on('timechange', event => timeEvents.push(event.payload.resolved));
map.setTimeOfDay('night');
map.setLightingEnabled(true);
assert.deepEqual(map.getTimeOfDay(), { mode: 'night', resolved: 'night', enabled: true });
assert.deepEqual(timeEvents, ['night', 'night']);
map.setTimeOfDay('dusk', false);
assert.deepEqual(timeEvents, ['night','night','dusk']);
assert.throws(() => map.setTimeOfDay('day', 1 as unknown as boolean), { code: 'INVALID_ARGUMENT' });
assert.deepEqual(map.getTimeOfDay(), { mode:'dusk', resolved:'dusk', enabled:false });
assert.throws(() => map.setTimeOfDay('midday' as 'day'), { code: 'INVALID_ARGUMENT' });
assert.throws(() => map.setTerrainEffects({ palette: { seaInk: 'bad' } }), { code: 'INVALID_ARGUMENT' });
map.setTerrainEffects({ water: true, palette: { seaInk: '#1e89af' } });
const snapshot = map.getTerrainEffects();
assert.deepEqual(snapshot.palette, { seaInk: '#1e89af' });
map.setTerrainEffects({ water: false, palette: {} });
assert.deepEqual(snapshot.palette, { seaInk: '#1e89af' });
map.setLightingEnabled(false);
map.setTimeOfDay('day');
unsubscribeTime();
const beforeLocale = map.getState();
const locales: string[] = [];
const stopLocale = map.on('localechange', event => locales.push(event.payload.locale.locale!));
map.setLocale({ locale: 'ja', viewLocales: { scene: 'zh' }, layerLocales: { regions: 'en', 'route:dive': 'ja' } });
assert.deepEqual(map.getState(), beforeLocale);
assert.equal(map.getLocale().locale, 'ja');
assert.deepEqual(locales, ['ja']);
assert.throws(() => map.setLocale('fr' as 'ja'), { code: 'INVALID_ARGUMENT' });
map.setLocale('en');
stopLocale();
const second = await mountAtlas(otherContainer as unknown as HTMLElement, { client });
const surface: ViewRef = { kind: 'region', sheetId: 'emerald' };
const worldCanvas = new ElementStub();
const worldMap = await attachAtlas(worldCanvas as unknown as HTMLCanvasElement, { client });
try {
  // Integrate a world itinerary with independently ordered host annotations.
  const world = { kind: 'world' } as const;
  const localDetail = { kind: 'scene', sceneId: 'hgss-seafoam-crossing' } as const;
  const [a, b, c, d] = (await client.getView(localDetail)).surfaceDetail!.bounds;
  const detailCenter: Point = [(a + c) / 2, (b + d) / 2];
  const island = { namespace: 'pokeco', id: 'kanto/cinnabar-island' };
  worldMap.setSelection(island);
  worldCanvas.dispatchEvent(Object.assign(new Event('keydown'), { key: 'Enter', repeat: false }));
  render();
  assert.deepEqual(worldMap.getState().view, world);
  assert.deepEqual(worldMap.getState().camera.center, detailCenter);
  assert.deepEqual(worldMap.getState().selection, island);
  assert.throws(() => worldMap.focusSurfaceDetail('hoenn-route-124-seabed'), { code: 'NOT_MAPPED' });
  worldMap.setSelection(null);
  const worldStart: Point = [480, 420];
  const itinerary = {
    id: 'itinerary', view: world, order: 5, features: [
      customPin('start', worldStart),
      { id: 'crossing', label: 'Crossing', interactive: true,
        geometry: { type: 'LineString', coordinates: [[500, 410], [540, 410]] }, style: { color: '#005e89', strokeWidth: 6 } },
      { id: 'survey', label: 'Survey area', interactive: true,
        geometry: { type: 'Polygon', coordinates: [[500, 430], [546, 430], [546, 460], [500, 460]] }, style: { color: '#457564', alpha: 0.6 } },
    ],
  } as const;
  worldMap.setOverlay(itinerary);
  worldMap.setOverlay({ id: 'alerts', view: world, order: 10, features: [customPin('same-stop', worldStart)] });
  worldMap.fitBounds([470, 395, 557, 468], { padding: 32, animate: false });
  render();
  assert.deepEqual(worldMap.queryRenderedFeatures(worldMap.project(worldStart)).slice(0, 2), [
    { namespace: 'alerts', id: 'same-stop' }, { namespace: 'itinerary', id: 'start' },
  ]);
  assertCustomHit(worldMap, 'itinerary', 'crossing', [520, 410]);
  assertCustomHit(worldMap, 'itinerary', 'survey', [522, 445]);
  assertCustomHit(worldMap, 'itinerary', 'survey', [490, 442], false);
  second.setCamera({ center: worldStart, scale: worldMap.getState().camera.scale }, { animate: false });
  assertCustomHit(second, 'itinerary', 'start', worldStart, false);
  worldMap.removeOverlay('alerts');
  const trip = { namespace: 'itinerary', id: 'start' };
  worldMap.setSelection(trip);
  assert.deepEqual(worldMap.getState().selection, trip);
  worldMap.setLayerVisibility('annotations', false);
  assertCustomHit(worldMap, 'itinerary', 'survey', [522, 445], false);
  assert.equal(worldMap.getState().selection, null);
  worldMap.setLayerVisibility('annotations', true);

  const hgssSheet = worldMap.data.worldSheets.find(item => item.id === 'hgss')!;
  const projected = worldSheetTransform(hgssSheet.sheet, worldMap.data.atlas.regions);
  const center = projected.project([518.5, 300.5]);
  worldMap.setCamera({ center, scale: 30 }, { animate: false });
  render();
  assert.deepEqual(worldMap.getState().view, { kind: 'world' });
  assert.equal(worldMap.renderer.focusedWorldRoads(), 'hgss');
  assert.ok(worldMap.renderer.visibleWorldRoads().includes('hgss'));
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
  assert.ok(worldDive.reverseId);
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
    assert.ok(entry.reverseId);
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
  const ascent = ['coronet-south','coronet-2f','coronet-3f','coronet-alcove'];
  for (const floor of ascent) {
    await worldMap.followTransfer(floor + '-entry');
    assert.deepEqual(worldMap.getState().view, {kind:'scene',sceneId:'platinum-'+floor});
  }
  for (const floor of ascent.reverse()) await worldMap.followTransfer(floor + '-entry-exit');
  assert.deepEqual(worldMap.getState().view, {kind:'world'});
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
  assert.ok(dive.reverseId);
  await map.followTransfer(dive.reverseId);
  assert.deepEqual(map.getState().view, surface);
  assert.deepEqual(map.getState().selection, dive.from.feature);
  assert.equal((await client.getView(dive.to.view)).layer, 'underwater');

  // Host annotations in regional cells, a registered subsurface view, and an independent inset.
  const regionalPin: Point = [399.5, 300.5];
  map.setOverlay({ id: 'bike-map', view: surface, features: [customPin('checkpoint', regionalPin)] });
  map.setCamera({ center: regionalPin, scale: 2 }, { animate: false });
  assertCustomHit(map, 'bike-map', 'checkpoint', regionalPin);
  map.setLayerVisibility('route:bike', false);
  assertCustomHit(map, 'bike-map', 'checkpoint', regionalPin);
  map.updateOverlay('bike-map', { upsert: [customPin('replacement', [405.5, 305.5])], remove: ['checkpoint'] });
  assertCustomHit(map, 'bike-map', 'checkpoint', regionalPin, false);
  assertCustomHit(map, 'bike-map', 'replacement', [405.5, 305.5]);
  assert.throws(() => map.updateOverlay('bike-map', { remove: ['replacement'], upsert: [{
    id: 'invalid', geometry: { type: 'Polygon', coordinates: [[400, 300], [405, 305]] },
  }] }), { code: 'INVALID_ARGUMENT' });
  assertCustomHit(map, 'bike-map', 'replacement', [405.5, 305.5]);
  map.setLayerVisibility('route:bike', true);

  const registered = { kind: 'scene', sceneId: 'hoenn-route-124-seabed' } as const;
  const seabed = await client.getView(registered);
  assert.equal(seabed.coordinates?.kind, 'world');
  const down = (await client.getView(world)).transfers!.find(transfer => transfer.id === 'route-124-down')!;
  const placed = (await client.getFeature(down.to.feature))?.placements.find(placement =>
    placement.view.kind === 'scene' && placement.view.sceneId === registered.sceneId)?.anchor;
  assert.ok(placed);
  worldMap.setOverlay({ id: 'reef-study', view: registered, features: [customPin('sample', placed)] });
  worldMap.setCamera({ center: placed, scale: 12 }, { animate: false });
  assertCustomHit(worldMap, 'reef-study', 'sample', placed, false);
  await worldMap.followTransfer(down.id);
  assert.deepEqual(worldMap.getState().view, registered);
  assertCustomHit(worldMap, 'reef-study', 'sample', placed);
  assert.ok(down.reverseId);
  await worldMap.followTransfer(down.reverseId);
  assertCustomHit(worldMap, 'reef-study', 'sample', placed, false);

  const inset = { kind: 'scene', sceneId: 'sm-ultra-space' } as const;
  const insetBounds = (await client.getView(inset)).bounds;
  const portalPin: Point = [insetBounds[2] / 2, insetBounds[3] / 2];
  assert.throws(() => map.setOverlay({ id: 'portal-map', view: inset, features: [customPin('world-pin', placed)] }),
    { code: 'INVALID_ARGUMENT' });
  map.setOverlay({ id: 'portal-map', view: inset, features: [customPin('entry', portalPin)] });
  await map.setView(inset);
  map.setCamera({ center: portalPin, scale: 2 }, { animate: false });
  assertCustomHit(map, 'portal-map', 'entry', portalPin);
  await map.goBack();
  assert.deepEqual(map.getState().view, surface);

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
    await frame.request('setRoadStyle', {mode:'surface',sheets:{hgss:{material:'stone'}}});
    await assert.rejects(frame.request('setRoadStyle',{width:-1}),{code:'INVALID_ARGUMENT'});
    await frame.request('setRoadStyle', {mode:'legacy'});
    await frame.request('setTimeOfDay','night',true);
    assert.deepEqual(await frame.request('getTimeOfDay'), {mode:'night',resolved:'night',enabled:true});
    await assert.rejects(frame.request('setTimeOfDay','day',42 as unknown as boolean), {code:'INVALID_ARGUMENT'});
    assert.equal((await frame.request('getTimeOfDay')).mode,'night');
    await frame.request('setTimeOfDay','day',false);
    await frame.request('setLocale', 'ja');
    assert.equal((await frame.request('getLocale')).locale, 'ja');
    const categories = await frame.request('listBuildingCategories');
    assert.equal(categories.length, 12);
    await frame.request('setBuildingCategoryVisibility', 'house', false);
    assert.equal((await frame.request('listBuildingCategories')).find(item => item.id === 'house')?.visible, false);
    const hgssBuildings = await frame.request('listBuildings', 'hgss');
    assert.ok(hgssBuildings.length > 0);
    await frame.request('setBuildingCategoryVisibility', 'house', true);
    await frame.request('setView', world);
    await frame.request('focusSurfaceDetail', localDetail.sceneId, { animate: false });
    const focused = await frame.request('getState');
    assert.deepEqual(focused.view, world);
    assert.deepEqual(focused.camera.center, detailCenter);
    await frame.request('setView', surface);

    await frame.request('setOverlay', { id: 'host-route', view: surface, features: [customPin('host-stop', regionalPin)] });
    await frame.request('setCamera', { center: regionalPin, scale: 2 }, { animate: false });
    const hit = async (id: string) => (await frame.request('queryRenderedFeatures', map.project(regionalPin)))
      .some(ref => ref.namespace === 'host-route' && ref.id === id);
    assert.equal(await hit('host-stop'), true);
    await frame.request('updateOverlay', 'host-route', { remove: ['host-stop'], upsert: [customPin('host-note', regionalPin)] });
    assert.equal(await hit('host-stop'), false);
    assert.equal(await hit('host-note'), true);
    await frame.request('removeOverlay', 'host-route');
    assert.equal(await hit('host-note'), false);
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
console.log('Verified 360 CSS px controller, world itinerary, regional cycling map, registered depth and detached inset overlays, view isolation, and iframe-hosted overlay updates.');
