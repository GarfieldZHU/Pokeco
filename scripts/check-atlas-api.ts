import habitats from '../data/world/vegetation.json' with { type: 'json' };
import { packRenderer, unpackRenderer } from '../typescript/renderer-columns.ts';
import { checkInlandWater } from './inland-water.ts';
import { landingDecks, riverBridges } from '../typescript/map-lines.ts';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readTable } from './pokeapi-csv.ts';
import type * as Api from '../typescript/api.ts';
import type { editionInventory } from './build-edition-inventory.ts';
import type { AtlasFeature, AtlasManifestV1, AtlasTransfer, Bounds, Point, ViewRef } from '../typescript/atlas-types.ts';
import type { RegionalSheet } from '../typescript/regional.ts';

const base = new URL('../dist/', import.meta.url);
const manifest: AtlasManifestV1 = JSON.parse(await readFile(new URL('api/v1/manifest.json', base), 'utf8'));
const release = JSON.parse(await readFile(new URL('release.json', base), 'utf8'));
const origin = 'https://example.test/Pokeco/';
const manifestUrl = new URL('api/v1/manifest.json', origin);
const assets = new URL(manifest.assetBase, manifestUrl);
assert.equal(assets.pathname, '/Pokeco/' + release.assets + '/');
const releaseDir = new URL(release.assets + '/', base);
const { createAtlasClient, loadGeometry, encounterTimeConditions, encounterTime, periodMask } = await import(new URL(manifest.entry, releaseDir).href) as typeof Api;
const packed = JSON.parse(await readFile(new URL('compact/renderer.json', releaseDir), 'utf8'));
const fullRenderer = JSON.parse(await readFile(new URL('renderer.json', releaseDir), 'utf8'));
assert.deepEqual(unpackRenderer(packed), fullRenderer);
assert.deepEqual(unpackRenderer(packed), fullRenderer, 'decoding must not mutate deltas');
const varied = structuredClone(fullRenderer);
const firstSheet = varied.worldSheets[0].sheet;
firstSheet.layers[0].polygon = [[21,4],[2,4],[2,22],[21,4]];
firstSheet.segments[0].points = [[8,8],[8,3],[0,3],[0,3]];
assert.deepEqual(unpackRenderer(packRenderer(varied)), varied);
firstSheet.layers[0].polygon[0][0] = .25;
assert.throws(() => packRenderer(varied), /integer regional geometry/);
assert.throws(() => unpackRenderer({...packed, layers: []}), /row counts/);
assert.throws(() => unpackRenderer({...packed, transfers: {...packed.transfers, values: []}}), /row counts/);
assert.throws(() => unpackRenderer({...packed, sceneLayers: {...packed.sceneLayers, lengths: []}}), /row counts/);
assert.throws(() => unpackRenderer({...packed, sceneRoutes: {...packed.sceneRoutes, lengths: []}}), /row counts/);
assert.throws(() => unpackRenderer({...packed, townBuildings: {...packed.townBuildings, lengths: []}}), /row counts/);
assert.throws(() => unpackRenderer({...packed, layerTable: []}), /Unknown renderer layer/);
const original = globalThis.fetch;
let delayedCatalog: (() => void) | undefined;
const requests: string[] = [];
let legacyScenes = false;

function insidePolygon([x, y]: Point, vertices: readonly Point[]): boolean {
  let inside = false;
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const [a, b] = [vertices[j], vertices[i]];
    if ((a[1] > y) !== (b[1] > y) && x < a[0] + (y - a[1]) * (b[0] - a[0]) / (b[1] - a[1])) inside = !inside;
  }
  return inside;
}

function checkCells(points: readonly Point[], accept: (cell: Point) => boolean, feature: string): void {
  for (let index = 1; index < points.length; index++) {
    const [x, y] = points[index - 1];
    const [endX, endY] = points[index];
    const steps = Math.abs(endX - x) + Math.abs(endY - y);
    for (let tick = 0; tick <= steps; tick++) {
      const cell: Point = [x + (endX - x) * tick / steps + .5, y + (endY - y) * tick / steps + .5];
      assert.ok(accept(cell), `${feature} crosses the wrong terrain at ${cell}`);
    }
  }
}

function terrainAt(sheet: RegionalSheet, cell: Point): string {
  return sheet.layers.findLast(layer => insidePolygon(cell, layer.polygon))?.terrain ?? 'ocean';
}

try {
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    if (url.href === manifestUrl.href) return Response.json(manifest);
    assert.ok(url.href.startsWith(assets.href));
    const name = url.href.slice(assets.href.length);
    requests.push(name);
    if (name === manifest.catalog && !delayedCatalog) {
      await new Promise<void>(resolve => { delayedCatalog = resolve; });
      assert.equal(options?.signal?.aborted, false);
    }
    const bytes = await readFile(new URL(name, releaseDir));
    if (legacyScenes && name === 'scenes.json') {
      return Response.json(JSON.parse(bytes.toString()).map((scene: Record<string, unknown>) => {
        const { featureLabels: _, ...legacy } = scene;
        return legacy;
      }));
    }
    return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': name.endsWith('.wasm') ? 'application/wasm' : 'application/json' } });
  };
  const client = await createAtlasClient({ manifestUrl, manifest });
  const world: ViewRef = { kind: 'world' };
  assert.equal(manifest.apiVersion, '1.14.0');
  const timeIndex = JSON.parse(await readFile(new URL('encounters/index.json', releaseDir),'utf8')) as Api.EncounterIndex;
  const ids = encounterTimeConditions(timeIndex.conditions);
  const route29 = JSON.parse(await readFile(new URL('encounters/places/108.json',releaseDir),'utf8')) as Api.Encounter[];
  assert.ok(timeIndex.dayFallbackVersions?.includes(15));
  assert.ok(!timeIndex.timedVersions?.includes(1));
  for (const species of [163,16]) {
    const rows = route29.filter(row => row[3] === 15 && row[4] === species && row[6] === 1);
    assert.ok(rows.length);
    const available = rows.reduce((mask,row) => mask | encounterTime(row,ids).mask,0);
    assert.equal(Boolean(available & periodMask('night')),species === 163);
    assert.equal(Boolean(available & periodMask('dusk')),species === 16);
  }
  assert.ok(manifest.capabilities.includes('gpu-terrain.v1'));
  assert.ok(manifest.capabilities.includes('terrain-effects.v1') && manifest.capabilities.includes('time-of-day.v1'));
  assert.equal(manifest.data, 'map-data/index.json');
  await assert.rejects(createAtlasClient({ manifestUrl, manifest: { ...manifest, data: undefined } }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(createAtlasClient({ manifestUrl, manifest: { ...manifest, data: '../map-data/index.json' } }), { code: 'INVALID_ARGUMENT' });
  const indexResponse = await fetch(new URL(manifest.data, assets));
  const index = await indexResponse.json();
  assert.equal(index.schemaVersion, 1);
  const inventoryResponse = await fetch(new URL(index.assets.editionInventory, assets));
  const inventory = await inventoryResponse.json() as {
    schemaVersion: number;
    editions: ReturnType<typeof editionInventory>[];
  };
  assert.equal(inventory.schemaVersion, 1);
  assert.equal(inventory.editions.length, 8);
  for (const edition of inventory.editions) {
    assert.ok(edition.versionGroupId > 0 && edition.versionIds.length && edition.regions.length);
    assert.ok(edition.viewKeys.includes('region/' + edition.id));
    assert.ok(edition.places.length > 0 && edition.ways.length > 0, edition.id);
    const placeIds = new Set(edition.places.map(place => place.id));
    for (const place of edition.places) {
      assert.equal(new URL(place.source).protocol, 'https:');
      assert.equal(place.status, place.viewKeys.length ? 'mapped' : 'indexed', place.id);
      assert.ok(place.viewKeys.every(view => edition.viewKeys.includes(view)), place.id);
    }
    for (const way of edition.ways) {
      assert.ok(placeIds.has(way.id) && way.paths.length > 0, way.id);
      assert.equal(new URL(way.source).protocol, 'https:');
      assert.ok(way.paths.every(path => path.nodes.length > 1), way.id);
    }
  }
  assert.ok(inventory.editions.some(edition => edition.places.some(place => place.status === 'indexed')));
  const coverageResponse = await fetch(new URL(index.tables.coverage.path, assets));
  const provenance = (await coverageResponse.text()).trim().split('\n').map(row => JSON.parse(row));
  const marine = provenance.find(item => item.id === 'hoenn-emerald-marine-cave-entrances');
  assert.equal(marine.status, 'dynamic');
  assert.deepEqual(marine.views, []);
  assert.ok(provenance.some(item => item.id === 'za-coulant-distortion' && item.status === 'mapped'));
  assert.ok(provenance.some(item => item.id === 'za-repeatable-distortions' && item.status === 'dynamic'));
  for (const capability of ['encounter-time.v1', 'exterior-lights.v1', 'road-style.v1','continuous-world.v1', 'world-ocean.v1', 'renderer-bootstrap.v1', 'registered-layers.v1', 'map-locales.v1', 'surface-details.v1', 'town-buildings.v1', 'atlas-data.v1']) {
    assert.ok(manifest.capabilities.includes(capability));
  }
  const bundled = await createAtlasClient({ manifestUrl });
  const bootstrapStart = requests.length;
  const { worldSheets, regionNamesJa, japanese, surfacePatches, scenes, views: bundledViews } = await bundled.rendererAssets();
  assert.equal(worldSheets.length, 8);
  for (const {sheet, patches, route} of habitats) {
    const surface = worldSheets.find(s => s.id === sheet)!.sheet;
    for (const patch of patches) {
      const [x,y,w,h] = patch.slice(2).map(Number);
      for (let u=x-w; u<=x+w; u++) for (let v=y-h; v<=y+h; v++) {
        assert.ok(['land','forest'].includes(terrainAt(surface,[u+.5,v+.5])), route+' habitat off land');
      }
    }
  }
  for (const {view,layers} of bundledViews) {
    const layer = layers?.find(l => l.id === 'terrain:vegetation');
    const supported = view.kind === 'world' || view.kind === 'region' && habitats.some(h => h.sheet === view.sheetId);
    assert.equal(!!layer, supported);
    if (layer) {
      assert.equal(layer.visible, false);
      assert.equal(layer.parent, 'terrain');
    }
  }
  assert.ok(surfacePatches);
  assert.deepEqual(requests.slice(bootstrapStart).sort(), ['renderer.json', manifest.wasm].sort());
  const patches = new Map(surfacePatches.map(patch => [patch.sceneId, patch]));
  for (const claimId of ['hisui-obsidian-heights-grandtree', 'lumiose-vert-southern-corridor']) {
    const claim = provenance.find(item => item.id === claimId);
    assert.equal(claim.status, 'mapped');
    const scene = scenes.find(item => 'scene/' + item.id === claim.views[0])!;
    const locations = new Map(scene.places.map(place => [place.location, place.cell]));
    const onRoute = (point: Point) => scene.routes.some(route => route.points.slice(1).some(([x, y], i) => {
      const [startX, startY] = route.points[i];
      return point[0] >= Math.min(startX, x) && point[0] <= Math.max(startX, x)
        && point[1] >= Math.min(startY, y) && point[1] <= Math.max(startY, y);
    }));
    for (const feature of claim.features) {
      const cell = locations.get(feature);
      assert.ok(cell && onRoute(cell), feature);
      assert.ok(scene.sources.includes(claim.source), claimId);
    }
  }
  assert.equal(patches.size, 17);
  assert.equal(surfacePatches.filter(patch => patch.kind === 'surface').length, 11);
  assert.equal(surfacePatches.filter(patch => patch.kind === 'inset').length, 6);
  const project = await import(new URL('surface-detail.js', releaseDir).href) as typeof import('../typescript/surface-detail.ts');
  const surfaceRegistrations = JSON.parse(await readFile(new URL('../data/world/surface-details.json', import.meta.url), 'utf8')) as
    Record<string, { detached?: true }>;
  for (const scene of scenes) {
    const patch = patches.get(scene.id);
    assert.equal(Boolean(patch), !scene.layer && !surfaceRegistrations[scene.id]?.detached, scene.id);
    const view = bundledViews.find(item => item.view.kind === 'scene' && item.view.sceneId === scene.id)!;
    if (!patch) {
      assert.equal(view.surfaceDetail, undefined);
      continue;
    }
    assert.deepEqual(view.surfaceDetail, { kind: patch.kind, bounds: patch.bounds, ...(patch.sheetId ? { sheetId: patch.sheetId } : {}) });
    const [left, top, right, bottom] = patch.bounds;
    assert.deepEqual(project.projectSurfacePatch(patch, [0, 0]), [left, top]);
    assert.deepEqual(project.projectSurfacePatch(patch, [1, 1]), [right, bottom]);
    assert.deepEqual(view.bounds, [0, 0, ...scene.size], 'Standalone scene API must keep cell coordinates');

  }

  assert.equal(new Set(worldSheets.flatMap(item => item.sheet.regions)).size, 9);
  const worldLayers = (await bundled.getView(world)).layers!;
  assert.deepEqual(worldLayers.find(layer => layer.id === 'terrain:ocean'), {
    id: 'terrain:ocean', parent: 'terrain', names: { en: 'Ocean texture', zh: '海洋纹理', ja: '海の質感' },
  });
  let loadedFullScenes = false;
  for (const entry of bundledViews) {
    const { view } = entry;
    const winter = entry.layers?.find(layer => layer.id === 'terrain:unova-winter');
    if (view.kind === 'world' || (view.kind === 'region' && view.sheetId === 'black-white')) {
      assert.equal(winter?.visible,false);
      assert.equal(winter?.parent,'terrain');
    } else assert.equal(winter,undefined);
    if (view.kind !== 'world') assert.ok(entry.layers?.every(layer => layer.id !== 'terrain:ocean'));
    if (view.kind !== 'scene') continue;
    const start = requests.length;
    const data = await bundled.loadView(view);
    assert.equal(data.kind, 'scene');
    assert.equal(data.features.size, data.scene.places.length);
    assert.ok([...data.features.values()].every(({ name, en, kind }) => name && en && kind));
    const added = requests.slice(start);
    if (!loadedFullScenes && added.length === 1 && added[0] === 'scenes.json') {
      loadedFullScenes = true;
    } else {
      assert.deepEqual(added, [], 'Mounted scenes reuse their bootstrap or cached scene labels');
    }
  }
  const jaNames = japanese ?? await bundled.japaneseNames();
  assert.ok(regionNamesJa);
  for (const id of ['johto', 'kanto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea']) {
    assert.ok(regionNamesJa[id], id);
    assert.equal(regionNamesJa[id], jaNames[id]);
  }
  for (const feature of ['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea']) {
    assert.ok(jaNames[feature], feature);
  }
  assert.ok(bundledViews.every(view => view.names.ja && view.layers?.every(layer => layer.names.ja)));
  const coverage = JSON.parse(await readFile(new URL('map-language-coverage.json', releaseDir), 'utf8'));
  assert.deepEqual(coverage.unresolvedViews, []);
  assert.deepEqual(coverage.unresolved, []);
  assert.equal(jaNames['terrain:silver-range'], 'シロガネ山地');
  assert.ok(coverage.nameSources.pokeapi > 0 && coverage.nameSources.reviewed > 0);
  for (const { sheet } of worldSheets) for (const place of sheet.places.filter(item => item.kind === 'settlement')) {
    assert.ok(jaNames[place.id], place.id);
  }
  bundled.dispose();
  const headless = await createAtlasClient({ manifestUrl, manifest });
  const headlessStart = requests.length;
  const paldeaScene = { kind: 'scene', sceneId: 'sv-poco-mesagoza' } as const;
  assert.equal((await headless.loadView(paldeaScene)).kind, 'scene');
  assert.deepEqual(requests.slice(headlessStart), [manifest.views, 'scenes.json']);
  headless.dispose();

  const legacy = await createAtlasClient({ manifestUrl, manifest: {
    ...manifest, apiVersion: '1.3.0', capabilities: manifest.capabilities.filter(id => id !== 'renderer-bootstrap.v1'),
  } });
  legacyScenes = true;
  const oldStart = requests.length;
  await legacy.rendererAssets();
  assert.deepEqual(requests.slice(oldStart).sort(),
    ['atlas.json', 'scenes.json', 'terrain-style.json', 'terrain.json', manifest.views, manifest.wasm, 'world-sheets.json'].sort());
  legacyScenes = false;
  const geometry = await loadGeometry({ wasmUrl: new URL(manifest.wasm, assets) });
  assert.ok(geometry.render, 'The current release enables the Wasm renderer kernels');
  assert.equal(geometry.project_axis(10, 100, 0.42), 52);
  assert.equal(geometry.snapped(-0.5, 1), -1);
  const wasmBytes = new Uint8Array(await readFile(new URL(manifest.wasm, releaseDir)));
  assert.equal((await loadGeometry({ wasmBytes })).snapped(5.9, 2), 6);
  const rawModule = await WebAssembly.compile(wasmBytes);
  assert.deepEqual(WebAssembly.Module.imports(rawModule), []);
  const raw = (await WebAssembly.instantiate(rawModule)).exports;
  assert.equal((raw.pokeco_abi_version as () => number)(), 1);
  assert.equal((raw.project_axis as (origin: number, extent: number, local: number) => number)(10, 100, 0.42), 52);
  const view = { kind: 'region', sheetId: 'emerald' } as const;
  assert.deepEqual((await client.getView(view)).bounds, [0, 0, 896, 576]);
  assert.ok((await client.listViews()).some(item => item.view.kind === 'scene'));
  const controller = new AbortController();
  const cancelled = client.search({ text: '110', view, signal: controller.signal });
  const kept = client.search({ text: '110', view });
  controller.abort();
  await assert.rejects(cancelled, { code: 'ABORTED' });
  delayedCatalog!();
  const townCoverage = JSON.parse(await readFile(new URL('town-building-coverage.json', releaseDir), 'utf8')) as
    { townId: string; mappedExteriors: number }[];
  assert.equal(townCoverage.length, 116);
  const buildingInventory = JSON.parse(await readFile(new URL('../data/world/town-buildings.json', import.meta.url), 'utf8')) as
    { towns: { townId: string; buildings: { id: string }[] }[] };
  const audit = JSON.parse(await readFile(new URL('exterior-audit.json', releaseDir), 'utf8')) as {
    unmappedSettlements: string[];
    sites: {townId: string; buildings: {id: string; source: string; schematicThreshold: number[]}[]}[];
  };
  assert.equal(audit.unmappedSettlements.length, townCoverage.filter(row => !row.mappedExteriors).length);
  assert.deepEqual(audit.sites.map(t => [t.townId, ...t.buildings.map(b => b.id)]),
    buildingInventory.towns.map(t => [t.townId, ...t.buildings.map(b => b.id)]));
  for (const building of audit.sites.flatMap(site => site.buildings)) {
    assert.ok(building.schematicThreshold.every(Number.isFinite) && building.source, building.id);
  }
  for (const row of townCoverage) {
    const town = buildingInventory.towns.find(t => t.townId === row.townId);
    if (/^(johto|kanto|hoenn|sinnoh)\//.test(row.townId)) assert.ok(town, row.townId);
    assert.equal(row.mappedExteriors, town?.buildings.length ?? 0, row.townId);
  }
  for (const { id } of buildingInventory.towns.flatMap(t => t.buildings)) {
    const place = await client.getFeature({ namespace: 'pokeco', id });
    for (const kind of ['world', 'region']) assert.ok(place?.placements.some(p =>
      p.view.kind === kind && p.layers?.includes('buildings')), id + ' ' + kind);
  }
  for (const id of ['kanto/mt-moon-square-shop', 'kanto/mt-moon-northeast-cave-entrance', 'kanto/mt-moon-southeast-cave-entrance']) {
    const building = await client.getFeature({ namespace: 'pokeco', id });
    assert.equal(building?.kind, 'building', id);
    assert.ok(building?.placements.some(item => item.view.kind === 'region' && item.view.sheetId === 'hgss'), id);
    assert.ok(building?.placements.some(item => item.view.kind === 'world'), id);
  }
  const clinic = await client.getFeature({ namespace: 'pokeco', id: 'johto/cherrygrove-center' });
  assert.equal(clinic?.kind, 'building');
  assert.equal(clinic?.names.ja, 'ポケモンセンター');
  const clinicFootprint = clinic?.placements.find(item => item.view.kind === 'world')?.bounds;
  assert.ok(clinicFootprint);
  const townHits = await client.queryFeatures({ view: world, bounds: clinicFootprint, layerIds: ['buildings'] });
  assert.ok(townHits.items.some(item => item.ref.id === clinic?.ref.id));

  for (const patch of surfacePatches.filter(item => item.kind === 'inset')) {
    const scene = scenes.find(item => item.id === patch.sceneId)!;
    const feature = await client.getFeature({ namespace: 'pokeco', id: scene.places[0].location });
    assert.ok(feature?.placements.some(item => item.view.kind === 'world'));
  }
  const sharedDetails = surfacePatches.filter(patch => patch.kind === 'surface');
  let checkedAnchors = 0;
  for (const patch of sharedDetails) {
    const scene = scenes.find(item => item.id === patch.sceneId)!;
    const anchors = patch.sheetAnchors;
    assert.ok(anchors && scene.places.every(place => anchors[place.location]), 'All scene places must be matched');
    for (const [id, anchor] of Object.entries(anchors)) {
      const feature = (await client.getFeature({ namespace: 'pokeco', id }))!;
      assert.deepEqual(feature.placements.find(item => item.view.kind === 'world')?.anchor, anchor, id);
      checkedAnchors++;
    }
  }
  assert.equal(checkedAnchors, 71);
  const hoenn = worldSheets.find(item => item.id === 'emerald')!.sheet;
  const isWater = (sheet: RegionalSheet, cell: Point) =>
    ['ocean', 'shallows', 'water', 'deep_sea', 'lake', 'lagoon', 'waterfall'].includes(terrainAt(sheet, cell));
  for (const segment of hoenn.segments.filter(item => item.mode === 'surf' || item.mode === 'ferry')) {
    const points = segment.offshore_only ? segment.points.slice(1, -1) : segment.points;
    const cells: boolean[] = [];
    let previous = '';
    checkCells(points, cell => {
      const key = cell.join(',');
      if (key !== previous) cells.push(isWater(hoenn, cell));
      previous = key;
      return true;
    }, segment.feature);
    const first = cells.indexOf(true), last = cells.lastIndexOf(true);
    // A shoreline marker may sit a few cells inland on a schematic sheet.
    // Require uninterrupted water between the two shore approaches.
    assert.ok(first >= 0 && cells.slice(first, last + 1).every(Boolean), segment.feature + ' crosses land');
    assert.ok(first <= 5 && cells.length - 1 - last <= 5, segment.feature + ' landing exceeds five cells');
    if (segment.mode === 'ferry' || segment.feature === 'hoenn/route-126') {
      assert.ok(cells.every(Boolean), segment.feature + ' must stay offshore');
    }
  }
  const hgss = worldSheets.find(item => item.id === 'hgss')!.sheet;
  // The whirlpools sit on four distinct gated legs, clear of the Surf-only channel.
  const approaches = hgss.segments.filter(segment => segment.feature === 'johto/route-41' && segment.mode === 'surf');
  for (const [x, y, caveX, caveY] of [[94,264,90,270], [101,261,104,267], [95,282,92,288], [105,283,111,283]]) {
    assert.ok(isWater(hgss, [x + .5, y + .5]));
    const branches = approaches.filter(({ points }) => points.slice(1).some(([u, v], i) => {
      const [a, b] = points[i];
      return x >= Math.min(a, u) && x <= Math.max(a, u) && y >= Math.min(b, v) && y <= Math.max(b, v);
    }));
    assert.equal(branches.length, 1, 'Whirlpool must gate exactly one branch at ' + [x, y]);
    assert.deepEqual(branches[0].points.at(-1), [caveX, caveY]);
  }
  // Each entrance needs its own enclosing water ring in the vector fallback.
  for (const [x, y] of [[90,270], [104,267], [92,288], [111,283]]) {
    assert.ok(!isWater(hgss, [x + .5, y + .5]));
    const east = x === 111 ? 113 : x + 5;
    checkCells([[x-5,y-5], [east,y-5], [east,y+5], [x-5,y+5], [x-5,y-5]],
      cell => isWater(hgss, cell), 'Whirl Islands ' + [x, y]);
  }
  for (const { feature, points, mode } of hgss.segments) {
    if (['johto/route-40', 'johto/route-36', 'kanto/route-14', 'johto/battle-frontier'].includes(feature) && mode === 'walk')
      checkCells(points, cell => !isWater(hgss, cell), feature);
    if (feature === 'johto/ss-aqua' && mode === 'ferry') checkCells(points.slice(1,-1), cell => isWater(hgss, cell), feature);
    if (['johto/route-48', 'kanto/route-25', 'johto/route-41', 'johto/route-47'].includes(feature) &&
        ['walk', 'trail'].includes(mode) && points[0][1] < 285)
      checkCells(points, cell => !isWater(hgss, cell), feature);
  }
  assert.equal(terrainAt(hgss, [669,120]), 'lake');
  assert.ok(!isWater(hgss, [677,92]));
  // Lock the two bends, dry bridge heads, flared mouth and open tidal outlets.
  for (const [x, y] of [[210,236], [198,270], [207,315], [185,353], [218,353],
    [16,301], [49,312], [644,339], [657,383], [689,361]]) {
    assert.ok(isWater(hgss, [x + .5, y + .5]), 'Missing water at ' + [x, y]);
  }
  for (const [x, y] of [[198,236], [192,265], [190,290], [616,316], [637,369], [704,302]]) {
    assert.ok(!isWater(hgss, [x + .5, y + .5]), 'Lost landing at ' + [x, y]);
  }
  const onLand = (point: Point) => hgss.layers.some(layer => layer.terrain === 'land' && insidePolygon(point, layer.polygon));
  assert.ok(!onLand([538.5, 424.5]), 'Seafoam Islands must have a water gap');
  for (const y of [272.5, 308.5, 345.5, 373.5]) assert.ok(!onLand([518.5, y]), 'Cycling Road must span an open inlet');
  assert.ok(onLand([518.5, 250.5]) && onLand([548.5, 363.5]), 'The Cycling Road gates stay on land');
  assert.ok(onLand([316.5, 334.5]) && onLand([320.5, 334.5]), 'New Bark and the walking approach stay on land');
  const falls = hgss.segments.find(item => item.feature === 'kanto/route-27' && item.mode === 'surf')!;
  checkCells(falls.points, cell => !onLand(cell), 'Route 27 west of Tohjo Falls');
  const unova = worldSheets.find(item => item.id === 'black-white')!.sheet;
  for (const [x,y] of [[552,104], [331,242], [531,250]]) {
    assert.equal(terrainAt(unova, [x+.5,y+.5]), 'water', 'Dry bridge at ' + [x,y]);
  }
  for (const segment of unova.segments) {
    if (segment.mode !== 'walk' || /-(bridge|drawbridge)$/.test(segment.feature)) continue;
    checkCells(segment.points, p => !isWater(unova,p), segment.feature);
  }
  for (const x of [476.5, 484.5]) {
    assert.equal(terrainAt(unova, [x, 337.5]), 'water', 'Skyarrow Bridge needs a water channel between its approaches');
  }
  // Route 21 is the only surface landing on Cinnabar. Route 20 starts
  // underground at the crater, reached by the inland trail from the town.
  const cinnabar = hgss.places.find(place => place.id === 'kanto/cinnabar-island')!.cell;
  const sameCell = (a: Point, b: Point) => a[0] === b[0] && a[1] === b[1];
  const walk = hgss.segments.find(segment => segment.feature === 'kanto/route-21' && segment.mode === 'walk' &&
    sameCell(segment.points[0], cinnabar))!;
  assert.ok(walk);
  checkCells(walk.points, onLand, 'Route 21 Cinnabar walk');
  const shore = walk.points.at(-1)!;
  assert.equal(hgss.segments.filter(segment => segment.feature === 'kanto/route-21' && segment.mode === 'surf' &&
    sameCell(segment.points[0], shore)).length, 1);
  const trail = hgss.segments.find(segment => segment.feature === 'kanto/cinnabar-island' && segment.mode === 'trail');
  assert.ok(trail);
  assert.deepEqual(trail.points, [cinnabar, [470, 423], [482, 423], [482, 417]]);
  checkCells(trail.points, onLand, 'Cinnabar crater trail');
  const crater = trail.points.at(-1)!;
  assert.equal(terrainAt(hgss, [crater[0] + .5, crater[1] + .5]), 'volcanic');
  const tunnel = hgss.segments.find(segment => segment.feature === 'kanto/route-20' && segment.mode === 'cave');
  assert.ok(tunnel);
  const seafoamPassage = hgss.segments.find(segment => segment.feature === 'kanto/seafoam-passage')!;
  const westernWalk = hgss.segments.find(segment => segment.feature === 'kanto/route-20' &&
    segment.mode === 'walk' && sameCell(segment.points[0], [537, 431]))!;
  const islandSurf = hgss.segments.find(segment => segment.feature === 'kanto/route-20' &&
    segment.mode === 'surf' && sameCell(segment.points[0], [553, 427]))!;
  const approach = hgss.segments.find(segment => segment.feature === 'kanto/route-20' &&
    segment.mode === 'walk' && sameCell(segment.points[0], [553, 425]))!;
  const road = hgss.segments.find(segment => segment.feature === 'kanto/route-20' &&
    segment.mode === 'walk' && sameCell(segment.points[0], [543, 417]))!;
  const surf = hgss.segments.find(segment => segment.feature === 'kanto/route-20' &&
    segment.mode === 'surf' && sameCell(segment.points[0], [560, 417]))!;
  assert.deepEqual(tunnel.points, [crater, [537, 417], [537, 425], [553, 425]]);
  assert.deepEqual(westernWalk.points, [[537, 431], [507, 431]]);
  assert.deepEqual(islandSurf.points, [[553, 427], [553, 431], [537, 431]]);
  assert.deepEqual(approach.points, [[553, 425], [553, 427]]);
  assert.deepEqual(seafoamPassage.points, [[553, 425], [553, 420], [543, 420], [543, 417]]);
  assert.deepEqual(road.points, [[543, 417], [560, 417]]);
  assert.deepEqual(surf.points, [[560, 417], [596, 417]]);
  for (const leg of [westernWalk, approach, road]) {
    checkCells(leg.points, cell => terrainAt(hgss, cell) === 'land', 'Seafoam surface walk');
  }
  assert.equal(hgss.segments.filter(segment => segment.feature === 'kanto/route-20' && segment.mode === 'surf').length, 2);
  for (const segment of hgss.segments.filter(item => item.offshore_only ||
    item.mode === 'surf' && ['johto/route-40', 'johto/route-47', 'kanto/route-19', 'kanto/route-20', 'kanto/route-21'].includes(item.feature))) {
    const points = segment.offshore_only ? segment.points.slice(1, -1) : segment.points;
    const permitted = segment.feature === 'johto/route-40' ? [[80,205]] as Point[] : segment.feature === 'kanto/route-21' ? [shore] :
      segment.feature === 'kanto/route-20' ? [[537, 431], [553, 427], [560, 417]] as Point[] : [];
    const landfalls: Point[] = permitted.filter(cell => sameCell(points[0], cell) || sameCell(points.at(-1)!, cell))
      .map(([x, y]) => [x + .5, y + .5]);
    checkCells(points, cell => isWater(hgss, cell) || landfalls.some(landing => sameCell(cell, landing)), segment.feature);
  }
  const moonCaves = hgss.segments.filter(segment => segment.feature === 'kanto/mt-moon' && segment.mode === 'cave');
  const moonTrails = hgss.segments.filter(segment => segment.feature === 'kanto/mt-moon-square' && segment.mode === 'trail');
  assert.ok(moonCaves.some(segment => sameCell(segment.points[0], [511, 183]) && sameCell(segment.points.at(-1)!, [543, 155])));
  assert.ok(moonCaves.some(segment => sameCell(segment.points[0], [548, 166]) && sameCell(segment.points.at(-1)!, [555, 173])));
  assert.deepEqual(moonTrails.map(segment => segment.points), [
    [[543, 155], [543, 158], [540, 158]], [[540, 158], [540, 166], [548, 166]],
  ]);
  for (const segment of moonTrails) {
    checkCells(segment.points, cell => terrainAt(hgss, cell) === 'land', 'Mt. Moon Square trail');
  }
  for (const feature of ['kanto/route-3', 'kanto/route-4']) {
    const walk = hgss.segments.find(segment => segment.feature === feature && segment.mode === 'walk')!;
    checkCells(walk.points, cell => terrainAt(hgss, cell) === 'land', feature + ' surface approach');
  }
  assert.equal(terrainAt(hgss, [527.5, 158.5]), 'lake');
  assert.equal(terrainAt(hgss, [536, 155.5]), 'land');
  // The spur behind the southeast mouth must meet the outer mountain.
  for (let x = 548.5; x <= 556.5; x++) {
    assert.ok(['cliff', 'mountain'].includes(terrainAt(hgss, [x, 162.5])), 'Gap east of the summit cave at ' + x);
  }
  assert.equal(terrainAt(hgss, [515.5, 156.5]), 'mountain');
  const rage = hgss.places.find(place => place.id === 'johto/lake-of-rage')!;
  const approach43 = hgss.segments.find(s => s.feature === 'johto/route-43' && s.mode === 'walk')!;
  assert.deepEqual(approach43.points.at(-1), rage.cell);
  checkCells(approach43.points, cell => !isWater(hgss, cell), approach43.feature);
  assert.equal(terrainAt(hgss, [rage.cell[0] + .5, rage.cell[1] - 4]), 'lake');
  const sinnoh = worldSheets.find(item => item.id === 'platinum')!.sheet;
  // Preserve channels on both sides of the Route 114 bridge and Route 218 Surf path.
  for (const [sheet, x, y, r] of [[hoenn, 180, 123, 3], [sinnoh, 188, 349, 5]] as const) {
    assert.equal(terrainAt(sheet, [x, y]), 'land');
    for (const [dx, dy] of [[r, 0], [-r, 0], [0, r], [0, -r]]) {
      assert.ok(isWater(sheet, [x + dx, y + dy]), 'Missing channel at ' + [x + dx, y + dy]);
    }
  }
  // Keep every authored water polygon visible after compositing, even at the
  // far end of the layer stack. A highland viaduct need not cross a river.
  const anchors: [RegionalSheet, Point[]][] = [
    [hgss, [[176,205], [471,281], [542,234]]],
    [hoenn, [[161,339], [137,352]]],
    [sinnoh, [[158,473]]],
  ];
  for (const [sheet, ponds] of anchors) {
    checkInlandWater(sheet, 1, (x, y) => isWater(sheet, [x + .5, y + .5]));
    for (const p of ponds) assert.equal(terrainAt(sheet, p), 'lake', 'Missing pond at ' + p);
    for (const { terrain, polygon } of sheet.layers) {
      if (!['water', 'lake', 'waterfall', 'lagoon'].includes(terrain)) continue;
      const xs = polygon.map(p => p[0]), ys = polygon.map(p => p[1]);
      const right = Math.max(...xs), bottom = Math.max(...ys);
      let visible = false;
      for (let y = Math.min(...ys) + .5; !visible && y < bottom; y++) {
        for (let x = Math.min(...xs) + .5; x < right; x++) {
          if (insidePolygon([x, y], polygon) && terrainAt(sheet, [x, y]) === terrain) {
            visible = true;
            break;
          }
        }
      }
      assert.ok(visible, 'Occluded ' + terrain + ' near ' + polygon[0]);
    }
  }
  for (const deck of [...riverBridges, ...landingDecks]) {
    const { feature, points } = deck;
    const {sheet} = worldSheets.find(({sheet}) => sheet.segments.some(r => r.feature === feature))!;
    const roads = sheet.segments.filter(r => r.feature === feature && r.mode === 'walk');
    const wet = ([x, y]: Point) => isWater(sheet, [x + .5, y + .5]);
    assert.ok(!wet(points[0]), 'Wet approach ' + feature);
    assert.equal(wet(points.at(-1)!), landingDecks.includes(deck), 'Wrong landing ' + feature);
    let crossesWater = false;
    checkCells(points, cell => {
      crossesWater ||= isWater(sheet, cell);
      return roads.some(road => road.points.slice(1).some(([x, y], i) => {
        const [u, v] = road.points[i];
        const between = (n: number, a: number, b: number) => n >= Math.min(a,b) && n <= Math.max(a,b);
        return between(cell[0] - .5, x, u) && between(cell[1] - .5, y, v);
      }));
    }, feature);
    if (!['sinnoh/route-215', 'sinnoh/route-222'].includes(feature)) assert.ok(crossesWater, feature);
  }
  const review = JSON.parse(await readFile(new URL('platinum-review.json', releaseDir), 'utf8'));
  assert.equal(review.towns.length, 17);
  const platinumTowns = unpackRenderer(packed).townBuildings!.filter(t => t.sheetId === 'platinum');
  assert.equal(platinumTowns.length, review.towns.length);
  for (const town of platinumTowns) {
    const diagram = review.towns.find((t: {townId: string}) => t.townId === town.townId);
    assert.deepEqual(diagram.center, town.center);
    assert.deepEqual(diagram.paths, town.paths);
    assert.equal(diagram.buildings.length, town.buildings.length);
    const ledger = audit.sites.find(site => site.townId === town.townId)!;
    for (const [i,b] of town.buildings.entries()) {
      const {door, label, ...facade} = diagram.buildings[i];
      assert.deepEqual(facade, b, b.id);
      assert.equal(label, b.names.zh);
      const threshold = ledger.buildings.find(item => item.id === b.id)!.schematicThreshold;
      assert.ok(threshold.every((v,k) => Math.abs(town.center[k]+door[k]-v) < 1e-8), b.id);
    }
  }
  assert.equal(review.entrances.length, 18);
  assert.equal(review.landings.length, 5);
  for (const { points } of review.landings as { points: Point[] }[]) {
    const [x, y] = points[0], [u, v] = points.at(-1)!;
    assert.ok(!isWater(sinnoh, [x + .5, y + .5]), 'Pier must start on land');
    assert.ok(isWater(sinnoh, [u + .5, v + .5]), 'Pier must reach water');
    assert.ok(sinnoh.segments.some(s => ['surf', 'ferry'].includes(s.mode) &&
      [s.points[0], s.points.at(-1)!].some(p => p[0] === u && p[1] === v)));
  }
  assert.equal(review.places.length, sinnoh.places.length);
  assert.deepEqual(review.segments, sinnoh.segments);
  const terrainChecks = [
    [135, 402, 'land'], [676, 361, 'land'], [368, 98, 'land'],
    [105, 345, 'water'], [256, 259, 'water'], [465, 362, 'water'],
    [549, 233, 'water'], [549, 246, 'water'], [452, 311, 'snow'],
    [371, 414, 'cliff'], [358, 285, 'cliff'], [595, 262, 'foothill'],
  ] as const;
  for (const [x, y, surface] of terrainChecks) {
    assert.equal(terrainAt(sinnoh, [x + .5, y + .5]), surface, 'Platinum survey ' + [x, y]);
  }
  for (const [id, x, y, arrival] of [
    ['fuego-ironworks', 226, 196, 206], ['iron-island', 95, 244, 253],
  ] as const) {
    const feature = 'sinnoh/' + id;
    assert.deepEqual(sinnoh.places.find(place => place.id === feature)?.cell, [x, y]);
    assert.ok(['land', 'cliff'].includes(terrainAt(sinnoh, [x + .5, y + .5])), feature);
    assert.equal(terrainAt(sinnoh, [x + .5, arrival + .5]), 'water');
    const walk = sinnoh.segments.find(s => s.feature === feature && s.mode === 'walk')!;
    assert.deepEqual(walk.points, [[x, arrival], [x, y]]);
    assert.ok(sinnoh.segments.some(s => ['surf', 'ferry'].includes(s.mode) &&
      s.points.at(-1)?.join() === walk.points[0].join()));
  }
  for (const [x, y, kind] of [[380,514,'land'], [390,510,'lake'], [767,99,'land'],
    [747,161,'land'], [521,219,'land'], [463,429,'land']] as const) {
    assert.equal(terrainAt(sinnoh, [x + .5, y + .5]), kind, 'Sinnoh habitat at ' + [x, y]);
  }
  const snowRoad = sinnoh.segments.find(s => s.feature === 'sinnoh/route-217')!;
  assert.deepEqual(snowRoad.points[0], [353, 162]);
  assert.equal(snowRoad.points[1][0], 353, 'Route 217 should leave north without retracing Route 216');
  const wayward = sinnoh.segments.filter(s => s.feature === 'sinnoh/route-206');
  assert.ok(wayward.some(s => s.mode === 'bike'));
  for (const id of ['wayward-hidden', 'wayward-cave']) {
    const { cell } = sinnoh.places.find(p => p.id === 'sinnoh/' + id)!;
    assert.ok(wayward.some(s => s.mode === 'walk' && String(s.points.at(-1)) === String(cell)));
    assert.ok(!wayward.some(s => s.mode === 'bike' && s.points.some(p => String(p) === String(cell))));
  }
  for (const [x, y, surface] of [
    [452, 311, 'snow'], [410, 178, 'snow'], [353, 162, 'snow'], [369, 102, 'lake'],
    [675, 365, 'lake'], [761, 292, 'lake'], [579, 415, 'marsh'], [781, 59, 'volcanic'],
    [792, 246, 'waterfall'], [802, 113, 'sand'], [208, 238, 'land'], [286, 237, 'forest'],
  ] as const) assert.equal(terrainAt(sinnoh, [x + .5, y + .5]), surface, 'Platinum ' + [x, y]);
  for (const id of ['lake-valor', 'lake-acuity', 'sendoff-spring']) {
    const place = sinnoh.places.find(place => place.id === 'sinnoh/' + id)!;
    assert.ok(!isWater(sinnoh, place.cell), id + ' walk must reach the bank');
  }
  for (const [sheetId, feature] of [['platinum', 'sinnoh/lake-verity'], ['x-y', 'kalos/azure-bay']]) {
    const { sheet } = worldSheets.find(item => item.id === sheetId)!;
    const segments = sheet.segments.filter(segment => segment.feature === feature && segment.mode === 'surf');
    assert.ok(segments.length > 0, feature);
    for (const segment of segments) {
      checkCells(segment.points, cell => ['lake', 'shallows', 'ocean'].includes(terrainAt(sheet, cell)), feature);
    }
  }

  assert.deepEqual((await client.getFeature({ namespace: 'pokeco', id: 'kanto/cerulean-city' }))?.names, {
    zh: '华蓝市', en: 'Cerulean City', ja: 'ハナダシティ',
  });
  assert.deepEqual((await client.search({ text: 'はなだしてぃ', view: world })).items[0]?.ref,
    { namespace: 'pokeco', id: 'kanto/cerulean-city' });
  assert.equal((await kept).items[0].ref.id, 'hoenn/route-110');
  const legacyScene = await legacy.loadView(paldeaScene);
  assert.equal(legacyScene.kind, 'scene');
  assert.equal(legacyScene.features.get('paldea/los-platos')?.en, 'Los Platos');
  legacy.dispose();
  const results = await client.search({ text: '', view, limit: 2 });
  assert.equal(results.items.length, 2);
  assert.ok(results.nextCursor);
  const cityTerrain = {
    kanto: ['viridian-city', 'land'], johto: ['new-bark-town', 'land'], hoenn: ['sootopolis-city', 'lagoon'],
    sinnoh: ['snowpoint-city', 'snow'], unova: ['castelia-city', 'land'], kalos: ['lumiose-city', 'city'],
    alola: ['hauoli-city', 'land'], galar: ['motostoke', 'land'], paldea: ['mesagoza', 'city'],
  } as const;
  for (const [region, sheetId, sceneId, slug, query, width, height, mode, localId] of [
    ['kanto', 'hgss', 'johto-kanto-border', 'route-27', 'Route 27', 768, 512, 'surf', 'route-27'],
    ['johto', 'hgss', 'hgss-route-29-towns', 'route-29', 'Route 29', 768, 512, 'walk', 'new-bark-town'],
    ['hoenn', 'emerald', 'hoenn-route-126-seabed', 'route-110', 'Route 110', 896, 576, 'walk', 'sootopolis-city'],
    ['sinnoh', 'platinum', 'platinum-lake-verity', 'route-230', 'Route 230', 896, 576, 'surf', 'twinleaf-town'],
    ['unova', 'black-white', 'bw-pinwheel-skyarrow', 'route-17', 'Route 17', 896, 576, 'surf', 'skyarrow-bridge'],
    ['kalos', 'x-y', 'xy-coumarine-azure-bay', 'route-22', 'Route 22', 896, 576, 'walk', 'azure-bay'],
    ['alola', 'sun-moon', 'sm-hauoli-iki', 'route-15', 'Route 15', 896, 576, 'surf', 'iki-town'],
    ['galar', 'sword-shield', 'swsh-south-wild-area', 'route-10', 'Route 10', 640, 800, 'walk', 'rolling-fields'],
    ['paldea', 'scarlet-violet', 'sv-poco-mesagoza', 'poco-mesagoza-corridor', 'Cabo Poco to Mesagoza South Gate', 896, 576, 'walk', 'los-platos'],
  ] as const) {
    const regionalView = { kind: 'region' as const, sheetId };
    const views = await client.listViews({ regionId: region });
    assert.ok(views.some(item => item.view.kind === 'region' && item.view.sheetId === sheetId));
    assert.ok(views.some(item => item.view.kind === 'scene' && item.view.sceneId === sceneId));
    const metadata = await client.getView(regionalView);
    assert.deepEqual(metadata.bounds, [0, 0, width, height]);
    const surface = worldSheets.find(item => item.id === sheetId)?.sheet;
    assert.ok(surface);
    assert.ok(surface.regions.includes(region));
    assert.ok(surface.layers.some(layer => layer.terrain === 'land'));
    assert.ok(surface.layers.some(layer => layer.terrain === 'shallows'));
    for (const { polygon, terrain } of surface.layers) {
      assert.ok(polygon.length >= 3 && polygon.every(([x, y]) => Number.isInteger(x) && Number.isInteger(y)
        && x >= 0 && x <= width && y >= 0 && y <= height), `${sheetId}/${terrain} polygon`);
    }
    const [cityId, expectedTerrain] = cityTerrain[region];
    const city = surface.places.find(place => place.id === `${region}/${cityId}`);
    assert.equal(city?.kind, 'settlement');
    assert.ok(city);
    const cityCenter: Point = [city.cell[0] + 0.5, city.cell[1] + 0.5];
    assert.equal(surface.layers.findLast(({ polygon }) => insidePolygon(cityCenter, polygon))?.terrain, expectedTerrain, city.id);
    const anchor = (await client.getFeature({ namespace: 'pokeco', id: city.id }))?.placements.find(placement =>
      placement.view.kind === 'region' && placement.view.sheetId === sheetId)?.anchor;
    assert.deepEqual(anchor, cityCenter, city.id);
    const onRoad = surface.segments.some(segment => segment.points.some(([x, y]) => x === city.cell[0] && y === city.cell[1]));
    assert.ok(onRoad || metadata.transfers?.some(transfer => transfer.from.feature.id === city.id), city.id);
    for (const segment of surface.segments.filter(item => item.feature.startsWith(region + '/'))) {
      assert.ok(segment.points.length >= 2, segment.feature);
      for (const [[x, y], [nextX, nextY]] of segment.points.slice(1).map((point, index) => [segment.points[index], point] as const)) {
        assert.ok(x === nextX || y === nextY, segment.feature);
        assert.ok(nextX >= 0 && nextY >= 0 && nextX < width && nextY < height, segment.feature);
      }
    }
    assert.equal((await client.listViews({ regionId: region, edition: metadata.edition }))
      .some(item => item.view.kind === 'region' && item.view.sheetId === sheetId), true);
    const match = await client.search({ text: query, view: regionalView });
    const routeFeature = match.items.find(item => item.ref.id === region + '/' + slug);
    assert.ok(routeFeature, region);
    assert.ok(routeFeature.sources.length && routeFeature.sources.every(source => source.startsWith('https://')));
    const layerId = 'route:' + mode;
    assert.ok(worldLayers.some(layer => layer.id === layerId));
    for (const target of [world, regionalView]) {
      const key = JSON.stringify(target);
      const placement = routeFeature.placements.find(({ view }) => JSON.stringify(view) === key);
      assert.ok(placement?.bounds && placement.layers?.includes(layerId), `${region} missing ${layerId} in ${key}`);
      const anchor = placement.anchor;
      const [minX, minY, maxX, maxY] = placement.bounds;
      assert.ok(anchor[0] >= minX && anchor[0] <= maxX && anchor[1] >= minY && anchor[1] <= maxY);
      const queryBounds: Bounds = [...anchor, ...anchor];
      const hits = await client.queryFeatures({ view: target, bounds: queryBounds, layerIds: [layerId] });
      assert.ok(hits.items.some(item => item.ref.id === routeFeature.ref.id));
      const inOtherLayer = await client.queryFeatures({ view: target, bounds: queryBounds, layerIds: ['terrain:ocean'] });
      assert.deepEqual(inOtherLayer.items, []);
    }
    const localView = { kind: 'scene', sceneId } as const;
    const local = await client.getFeature({ namespace: 'pokeco', id: region + '/' + localId });
    const detail = await client.loadView(localView);
    assert.equal(detail.kind, 'scene');
    const cell = detail.scene.places.find(place => place.location === local?.ref.id)?.cell;
    assert.ok(cell);
    const point: Point = [cell[0] + 0.5, cell[1] + 0.5];
    assert.deepEqual(local?.placements.find(({ view }) => view.kind === 'scene' && view.sceneId === sceneId)?.anchor, point);
  }
  const galar = await client.getFeature({ namespace: 'pokeco', id: 'galar' });
  const galarBounds = galar?.placements[0].bounds;
  assert.deepEqual(galarBounds && [galarBounds[2] - galarBounds[0], galarBounds[3] - galarBounds[1]], [168, 210]);
  const worldTransfers = (await client.getView(world)).transfers!;
  const layeredRegions = new Set<string>();
  for (const entry of worldTransfers) {
    assert.deepEqual(entry.from.view, world);
    const target = await client.getView(entry.to.view);
    if (entry.reverseId) assert.ok(target.transfers?.some(transfer => transfer.id === entry.reverseId && transfer.reverseId === entry.id), entry.id);
    else assert.equal(entry.id, 'spear-pillar-distortion-story');
    if (entry.names) layeredRegions.add(entry.from.feature.id.split('/')[0]);
    if (target.coordinates && entry.mode !== 'portal') {
      const [surface, detail] = await Promise.all([client.getFeature(entry.from.feature), client.getFeature(entry.to.feature)]);
      const a = surface?.placements.find(({ view }) => view.kind === 'world')?.anchor;
      const b = detail?.placements.find(({ view }) => JSON.stringify(view) === JSON.stringify(entry.to.view))?.anchor;
      assert.ok(a && b && Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-8, entry.id);
      const here = await client.queryFeatures({ view: entry.to.view, bounds: [...b, ...b] });
      assert.ok(here.items.some(item => item.ref.id === entry.to.feature.id));
    }
    if (target.layer === 'otherworld') {
      assert.equal(entry.mode, 'portal');
      assert.equal(target.coordinates, undefined);
      assert.deepEqual(target.bounds.slice(0, 2), [0, 0]);
    }
  }
  assert.deepEqual([...layeredRegions].sort(), ['alola', 'blueberry', 'galar', 'hoenn', 'johto', 'kalos', 'kanto', 'lumiose', 'paldea', 'sinnoh', 'terarium', 'unova']);
  for (const number of [124, 127, 134]) {
    const prefix = 'route-' + number;
    const entry = worldTransfers.find(transfer => transfer.id === prefix + '-down');
    assert.ok(entry);
    assert.ok(entry.names?.en.includes(String(number)));
    assert.deepEqual(entry.requires, ['surf', 'dive']);
    assert.equal((await client.getView(entry.to.view)).layer, 'underwater');
    const dive = await client.planRoute({ edition: 'emerald', from: `hoenn/${prefix}/dive-entry`, to: `hoenn/${prefix}/seabed`,
      prerequisites: entry.requires });
    assert.equal(dive.status, 'verified');
    assert.equal(dive.legs[0]?.transferId, entry.id);
  }
  for (const fixture of [
    { view: 'hgss-slowpoke-well-b1', passage: 'slowpoke-well-lower', to: 'hgss-slowpoke-well-b2', requirements: ['surf', 'strength'] },
    { view: 'hoenn-route-134-seabed', passage: 'sealed-chamber-entry', to: 'hoenn-sealed-chamber-entry', requirements: ['dive'] },
  ]) {
    const from = { kind: 'scene', sceneId: fixture.view } as const;
    const to = { kind: 'scene', sceneId: fixture.to } as const;
    const entry = (await client.getView(from)).transfers?.find(link => link.id === fixture.passage);
    assert.ok(entry);
    assert.deepEqual(entry.to.view, to);
    assert.deepEqual(entry.requires, fixture.requirements);
    const target = await client.getView(to);
    assert.ok(target.coordinates && target.layer === 'underground');
    const exit = target.transfers?.find(link => link.id === entry.reverseId);
    assert.deepEqual(exit?.to.view, from);
  }
  const upper = await client.getView({ kind: 'scene', sceneId: 'sv-area-zero-upper' });
  const lower = await client.getView({ kind: 'scene', sceneId: 'sv-area-zero-lower' });
  assert.equal(upper.layer, 'crater');
  assert.equal(lower.layer, 'underground');
  assert.equal(upper.coordinates?.sheetId, 'scarlet-violet');
  assert.equal(lower.coordinates?.cell, upper.coordinates?.cell);
  assert.equal(upper.transfers?.find(link => link.id === 'zero-gate-exit')?.from.feature.id, 'paldea/research-station-1');
  assert.deepEqual(upper.transfers?.find(link => link.id === 'zero-gate-exit')?.requires, ['visited-research-station']);
  for (const [id, from, to, requirements] of [
    ['abandoned-ship-board', 'emerald', 'hoenn-abandoned-ship-b1', ['surf']],
    ['abandoned-ship-dive', 'hoenn-abandoned-ship-b1', 'hoenn-abandoned-ship-flooded', ['surf', 'dive']],
    ['abandoned-ship-hidden-cabins', 'hoenn-abandoned-ship-flooded', 'hoenn-abandoned-ship-cabins', ['dive']],
    ['sealed-chamber-dig', 'hoenn-sealed-chamber-entry', 'hoenn-sealed-chamber-inner', ['dig']],
    ['seafloor-depths', 'hoenn-seafloor-cavern-entry', 'hoenn-seafloor-cavern-depths', ['surf', 'rock-smash', 'strength']],
    ['zero-lab-entry', 'sv-area-zero-lower', 'sv-zero-lab', ['disable-four-locks']],
    ['area-zero-underdepths', 'sv-zero-lab', 'sv-area-zero-underdepths', ['indigo-disk']],
    ['zero-lab-time-machine', 'sv-zero-lab', 'sv-zero-lab-time-machine', ['base-game-elevator-route', 'before-indigo-disk-redirect']],
    ['underdepths-crystal-tree', 'sv-area-zero-underdepths', 'sv-underdepths-crystal-tree', ['indigo-disk']],
    ['underdepths-secret-cavern', 'sv-area-zero-underdepths', 'sv-underdepths-secret-cavern', ['indigo-disk', 'defeat-stellar-garchomp']],
  ] as const) {
    const fromView = from === 'emerald' ? { kind: 'world' } as const : { kind: 'scene', sceneId: from } as const;
    const entry: AtlasTransfer | undefined = (await client.getView(fromView)).transfers?.find(link => link.id === id);
    assert.ok(entry, id);
    assert.deepEqual(entry.requires, requirements);
    const destination = { kind: 'scene', sceneId: to } as const;
    assert.deepEqual(entry.to.view, destination);
    const record = await client.getView(destination);
    assert.equal(record.coordinates?.sheetId, from.startsWith('sv-') ? 'scarlet-violet' : 'emerald');
    const exit = record.transfers?.find(link => link.id === entry.reverseId);
    assert.equal(exit?.reverseId, id);
    const feature = await client.getFeature(entry.from.feature);
    const start = feature?.placements.find(placement => JSON.stringify(placement.view) === JSON.stringify(fromView))?.anchor;
    const end = feature?.placements.find(placement => JSON.stringify(placement.view) === JSON.stringify(destination))?.anchor;
    assert.ok(start && end && Math.hypot(start[0] - end[0], start[1] - end[1]) < 1e-8, id);
  }
  const crystal = await client.getView({ kind: 'scene', sceneId: 'sv-underdepths-crystal-tree' });
  const continueDown = crystal.transfers!.find(link => link.id === 'underdepths-crystal-tree-descent')!;
  assert.deepEqual(continueDown.requires, ['indigo-disk', 'defeat-stellar-garganacl']);
  assert.equal(continueDown.to.feature.id, 'paldea/underdepths-terapagos-chamber');
  for (const route of [107,124,126,127,128,129,130,134]) {
    const record = provenance.find(item => item.id === 'oras-dive-route-' + route);
    assert.equal(record.edition, 'Omega Ruby / Alpha Sapphire');
    assert.equal(record.status, 'indexed');
    assert.deepEqual(record.views, []);
  }
  for (const id of ['emerald-ship-keys','emerald-seafloor-forks','zero-lab-rooms','underdepths-stellar-forks']) {
    const evidence = provenance.find(item => item.id === id);
    assert.equal(evidence.status, 'mapped');
    for (const key of evidence.features) {
      const place = await client.getFeature({namespace:'pokeco',id:key});
      assert.ok(place?.placements.some(p => p.view.kind === 'scene' &&
        evidence.views.includes('scene/' + p.view.sceneId)), key);
    }
  }
  for (const route of [105, 125, 127, 129]) {
    const record = provenance.find(item => item.id === 'emerald-marine-cave-route-' + route);
    assert.equal(record.status, 'dynamic');
    assert.deepEqual(record.views, []);
  }
  for (const [a, b] of [[1, 4], [2, 3], [2, 4]]) {
    const target = { kind: 'scene', sceneId: 'sv-area-zero-lower' } as const;
    const warp: AtlasTransfer | undefined = upper.transfers?.find(link => link.id === `area-zero-warp-${a}-${b}`);
    assert.ok(warp);
    assert.equal(warp.mode, 'portal');
    assert.equal(warp.from.feature.id, `paldea/research-station-${a}`);
    assert.deepEqual(warp.to.view, target);
    assert.deepEqual(warp.requires, [`visited-research-station-${b}`]);
    assert.deepEqual(lower.transfers?.find(link => link.id === warp.reverseId)?.requires, [`visited-research-station-${a}`]);
  }
  const story = { kind: 'scene', sceneId: 'platinum-distortion-story' } as const;
  const storyEntry = worldTransfers.find(link => link.id === 'spear-pillar-distortion-story');
  assert.deepEqual(storyEntry?.to.view, story);
  assert.deepEqual(storyEntry?.requires, ['spear-pillar-story-portal']);
  assert.equal(storyEntry?.reverseId, undefined);
  const storyMap = await client.getView(story);
  assert.equal(storyMap.coordinates, undefined);
  assert.equal(storyMap.layer, 'otherworld');
  assert.deepEqual(storyMap.transfers?.map(link => [link.id, link.to.feature.id, link.reverseId, link.requires]),
    [['distortion-story-sendoff-spring', 'sinnoh/sendoff-spring', undefined, ['distortion-story-resolved']]]);
  assert.ok(manifest.capabilities.includes('directed-layer-transfers.v1'));

  const sceneView = (sceneId: string) => ({ kind: 'scene' as const, sceneId });
  async function checkRegisteredPassage(fromView: ViewRef, id: string, destination: ViewRef, requirements: readonly string[]) {
    const entry = (await client.getView(fromView)).transfers?.find(link => link.id === id);
    assert.ok(entry && entry.reverseId, id);
    assert.deepEqual(entry.requires, requirements);
    assert.deepEqual(entry.to.view, destination);
    const detail = await client.getView(destination);
    assert.equal(detail.layer, 'underground');
    assert.ok(detail.coordinates);
    const reverse = detail.transfers?.find(link => link.id === entry.reverseId);
    assert.equal(reverse?.reverseId, id);
    const a = await client.getFeature(entry.from.feature);
    const b = await client.getFeature(entry.to.feature);
    const anchor = (feature: AtlasFeature | null, view: ViewRef) =>
      feature?.placements.find(spot => JSON.stringify(spot.view) === JSON.stringify(view))?.anchor;
    const start = anchor(a, fromView);
    const end = anchor(b, destination);
    assert.ok(start && end && Math.hypot(start[0] - end[0], start[1] - end[1]) < 1e-8, id);
  }
  const turnback = sceneView('platinum-turnback-approach');
  await checkRegisteredPassage({kind:'world'}, 'turnback-cave-entry', turnback, ['hall-of-fame']);
  const links = (await client.getView(turnback)).transfers!;
  assert.deepEqual(links.find(t => t.id === 'turnback-cave-entry-exit')?.requires, []);
  assert.deepEqual(links.find(t => t.id === 'turnback-distortion')?.requires, ['postgame-turnback-portal']);
  const side = await client.getView(sceneView('platinum-distortion-world'));
  assert.deepEqual(side.transfers?.find(t => t.id === 'turnback-distortion-exit')?.requires, []);
  for (const [id, target, gates] of [
    ['oreburgh-east', 'oreburgh-gate', []],
    ['ravaged-south', 'ravaged-path', []], ['ravaged-exit', 'ravaged-path', ['rock-smash']],
    ['coronet-west-mouth', 'coronet-south', []], ['coronet-east-mouth', 'coronet-south', []],
    ['coronet-north-west', 'coronet-north', ['rock-smash','strength']],
    ['coronet-snow', 'coronet-snow-exit', ['verity-mars']],
    ['victory-224', 'victory-east', ['hall-of-fame','national-dex']],
  ] as const) {
    await checkRegisteredPassage({kind: 'world'}, id.endsWith('-mouth') ? id : id + '-mouth', sceneView('platinum-' + target), gates);
  }
  const victory = {edition: 'platinum', from: 'sinnoh/r223-cave', to: 'sinnoh/victory-road', modes: ['cave']} as const;
  const skills = ['rock-climb','strength','rock-smash','surf','waterfall'];
  for (const skill of skills) {
    const route = await client.planRoute({...victory, prerequisites: skills.filter(id => id !== skill)});
    assert.deepEqual(route.missing, [skill]);
  }
  assert.equal((await client.planRoute({...victory, prerequisites: skills})).status, 'verified');
  const mineExit = (await client.getView(sceneView('platinum-iron-depths'))).transfers?.find(t => t.id === 'iron-island-ledge-exit');
  assert.ok(mineExit);
  assert.equal(mineExit.reverseId, undefined);
  assert.deepEqual(mineExit.to.view, { kind: 'region', sheetId: 'platinum' });
  assert.ok(!worldTransfers.some(t => t.to.view.kind === 'scene' && t.to.view.sceneId === 'platinum-iron-depths'));
  for (const [cave, previous, requires] of [
    ['wayward-main', null, ['cut']], ['wayward-hidden', null, ['cut']],
    ['ravaged-path', null, []], ['oreburgh-gate', null, []],
    ['oreburgh-b1f', 'oreburgh-gate', ['rock-smash']],
    ['coronet-2f', 'coronet-south', ['surf','rock-climb']],
    ['coronet-3f', 'coronet-2f', ['strength']],
    ['coronet-alcove', 'coronet-3f', []],
    ['coronet-north', null, []],
    ['coronet-lake', 'coronet-north', ['strength', 'verity-mars']],
    ['coronet-snow-exit', 'coronet-lake', []],
    ['victory-south', null, []],
    ['victory-2f', 'victory-south', ['rock-climb']],
    ['victory-middle', 'victory-2f', ['rock-smash', 'strength']],
    ['victory-b1f', 'victory-middle', ['rock-climb']],
    ['victory-north', 'victory-b1f', ['surf', 'waterfall']],
    ['coronet-south', null, []], ['victory-east', null, ['hall-of-fame', 'national-dex']],
    ['iron-upper', null, []], ['iron-lower', 'iron-upper', []],
    ['iron-depths', 'iron-lower', ['iron-island-galactic-cleared']],
    ...Array.from({length: 7}, (_, i) => ['ruins-' + (i+1), i ? 'ruins-' + i : null, []] as const),
  ] as const) {
    const target = sceneView('platinum-' + cave);
    const source = previous ? sceneView('platinum-' + previous) : {kind: 'world'} as const;
    await checkRegisteredPassage(source, cave + '-entry', target, requires);
    const exit = (await client.getView(target)).transfers?.find(t => t.reverseId === cave + '-entry');
    assert.deepEqual(exit?.requires, []);
  }
  for (const [from, id, to, requirements] of [
    ['hgss-cerulean-cave-1f', 'cerulean-cave-2f', 'hgss-cerulean-cave-2f', []],
    ['hgss-cerulean-cave-2f', 'cerulean-cave-northwest-ladder', 'hgss-cerulean-cave-1f', []],
    ['hgss-cerulean-cave-1f', 'cerulean-cave-b1f', 'hgss-cerulean-cave-b1f', []],
    ['world', 'galar-mine-2-hulbury', 'swsh-galar-mine-2', []],
    ['world', 'galar-mine-2-outskirts', 'swsh-galar-mine-2', []],
    ['world', 'shoal-high-tide', 'emerald-shoal-high', ['high-tide']],
    ['world', 'shoal-low-tide', 'emerald-shoal-low', ['low-tide']],
    ['emerald-shoal-low', 'shoal-ice-room', 'emerald-shoal-ice', ['low-tide', 'strength']],
    ['xy-terminus-cave-b1', 'terminus-cave-deep', 'xy-terminus-deep', []],
    ['xy-terminus-deep', 'terminus-zygarde-chamber', 'xy-terminus-zygarde', ['hall-of-fame']],
    ['world', 'eterna-underground', 'platinum-eterna-underground', ['explorer-kit']],
    ['world', 'sinnoh-underground-northwest', 'platinum-underground-northwest', ['explorer-kit']],
    ['world', 'sinnoh-underground-northeast', 'platinum-underground-northeast', ['explorer-kit']],
    ['world', 'sinnoh-underground-southwest', 'platinum-underground-southwest', ['explorer-kit']],
    ['world', 'sinnoh-underground-southeast', 'platinum-underground-southeast', ['explorer-kit']],
    ['world', 'sinnoh-underground-small-center', 'platinum-underground-small-center', ['explorer-kit']],
  ] as const) {
    await checkRegisteredPassage(from === 'world' ? world : sceneView(from), id, sceneView(to), requirements);
  }
  for (const [id, origin, destination, party, time] of [
    ['sun', 'sunne', 'moone', 'solgaleo-in-party', 'night'],
    ['moon', 'moone', 'sunne', 'lunala-in-party', 'day'],
  ] as const) {
    const key = id + '-reverse-alola';
    const entry = worldTransfers.find(link => link.id === key);
    assert.equal(entry?.from.feature.id, 'alola/altar-of-the-' + origin);
    assert.deepEqual(entry?.requires, [id + '-only', 'alola-champion', party, time]);
    assert.deepEqual(entry?.to.view, sceneView(key));
    const detail = await client.getView(sceneView(key));
    assert.equal(detail.edition, id === 'sun' ? 'Sun' : 'Moon');
    assert.equal(detail.coordinates, undefined);
    const exit = detail.transfers?.find(link => link.id === entry?.reverseId);
    assert.deepEqual(exit?.requires, []);
    assert.equal(exit?.to.feature.id, 'alola/altar-of-the-' + origin);
    const counterpart = await client.getFeature({ namespace: 'pokeco', id: 'alola/altar-of-the-' + destination });
    assert.ok(counterpart?.placements.some(spot => JSON.stringify(spot.view) === JSON.stringify(sceneView(key))));
  }
  for (const [edition, altar, habitats] of [
    ['us', 'sunne', ['jungle', 'forest', 'deep-sea', 'plant', 'ruin']],
    ['um', 'moone', ['desert', 'crater', 'deep-sea', 'plant', 'ruin']],
  ] as const) {
    const prefix = 'ultra-' + edition + '-';
    const version = edition === 'us' ? 'ultra-sun' : 'ultra-moon';
    assert.deepEqual(worldTransfers.filter(entry => entry.id.startsWith(prefix)).map(entry => entry.id.slice(prefix.length)).sort(),
      ['megalopolis', ...habitats].sort());
    for (const destination of ['megalopolis', ...habitats]) {
      const transfer = worldTransfers.find(link => link.id === prefix + destination)!;
      const detail = await client.getView(transfer.to.view);
      assert.equal(detail.coordinates, undefined);
      assert.ok(detail.names.ja);
      assert.equal(transfer.from.feature.id, 'alola/altar-of-the-' + altar);
      assert.deepEqual(transfer.requires, destination === 'megalopolis' ? [version, 'ultra-warp-ride-unlocked']
        : [version, 'ultra-necrozma-defeated', 'white-wormhole']);
      const back = detail.transfers!.find(item => item.id === transfer.reverseId);
      assert.equal(back?.to.feature.id, transfer.from.feature.id);
      assert.deepEqual(back?.requires, destination === 'megalopolis' ? [] : [version]);
    }
  }
  const distortion = worldTransfers.find(item => item.id === 'za-coulant-story-distortion')!;
  assert.equal(distortion.from.feature.id, 'lumiose/coulant-waterway');
  assert.deepEqual(distortion.requires, ['mega-dimension', 'ansha-first-donut', 'hoopa']);
  const mirrorCity = await client.getView(distortion.to.view);
  assert.equal(mirrorCity.edition, 'Pokémon Legends: Z-A · Mega Dimension');
  assert.equal(mirrorCity.coordinates, undefined);
  assert.deepEqual(mirrorCity.transfers?.[0].to.view, sceneView('za-lumiose-districts'));
  for (const [id, exterior, scene, state] of [
    ['za-prism-newmoon', 'lumiose/centrico-plaza', 'za-hyperspace-newmoon', 'hyperspace-mission-11'],
    ['za-hotel-roof-sky-pillar', 'lumiose/hotel-z', 'za-hyperspace-sky-pillar', 'delta-old-fashioned-donut'],
    ['za-rouge-1-absol-z', 'lumiose/rouge-1', 'za-hyperspace-absol-z', 'survey-1-signal'],
    ['za-bleu-6-roof-staraptor', 'lumiose/bleu-6-roof', 'za-hyperspace-staraptor', 'survey-10000'],
    ['za-rouge-6-tatsugiri', 'lumiose/rouge-6', 'za-hyperspace-tatsugiri', 'survey-15000'],
    ['za-rouge-8-meowstic', 'lumiose/rouge-8', 'za-hyperspace-meowstic', 'survey-23000'],
    ['za-wild-zone-9-heatran', 'lumiose/wild-zone-9', 'za-hyperspace-heatran', 'survey-28000'],
    ['za-jaune-11-desolate-land', 'lumiose/jaune-11', 'za-hyperspace-desolate-land', 'omega-old-fashioned-donut'],
    ['za-wild-zone-5-primordial-sea', 'lumiose/wild-zone-5', 'za-hyperspace-primordial-sea', 'alpha-old-fashioned-donut'],
    ['za-ex3-station', 'lumiose/station-front', 'za-hyperspace-raging-lightning', 'plasma-glazed-donut'],
  ] as const) {
    const entry = worldTransfers.find(item => item.id === id)!;
    assert.equal(entry.from.feature.id, exterior);
    assert.deepEqual(entry.to.view, sceneView(scene));
    assert.ok(entry.requires.includes('mega-dimension') && entry.requires.includes(state));
    const target = await client.getView(entry.to.view);
    assert.equal(target.edition, 'Pokémon Legends: Z-A · Mega Dimension');
    assert.equal(target.coordinates, undefined);
    assert.ok(target.names.ja);
    const exit = target.transfers?.find(item => item.id === entry.reverseId);
    assert.equal(exit?.to.feature.id, exterior);
    assert.deepEqual(exit?.to.view, sceneView('za-lumiose-districts'));
  }
  for (const id of ['za-desolate-land-mission-13', 'za-primordial-sea-mission-14']) {
    const location = provenance.find(row => row.id === id);
    assert.equal(location?.status, 'mapped');
    assert.ok(location.views.includes('scene/za-lumiose-districts'));
    assert.equal(location.features.length, 3);
  }
  for (const color of ['red', 'blue', 'green', 'yellow']) {
    for (const edition of ['Ultra Sun', 'Ultra Moon']) {
      const suffix = edition === 'Ultra Sun' ? 'us' : 'um';
      const wild = provenance.find(row => row.id === 'usum-' + suffix + '-wilds-' + color);
      assert.equal(wild.edition, edition);
      assert.equal(wild.status, 'dynamic');
      assert.deepEqual(wild.views, []);
      assert.deepEqual(wild.features, []);
    }
  }
  assert.ok(!(await client.getView({ kind: 'region', sheetId: 'x-y' })).transfers?.some(item => item.id.startsWith('za-')));
  const lift = worldTransfers.find(item => item.id === 'blueberry-terarium-elevator')!;
  assert.equal(lift.mode, 'elevator');
  assert.equal(lift.from.feature.id, 'blueberry/elevator');
  assert.deepEqual(lift.to.view, sceneView('sv-indigo-terarium'));
  for (const [id, representative] of [
    ['orre-colosseum-opening', 'orre/phenac-city'],
    ['sv-indigo-terarium', 'terarium/central-plaza'],
    ['pla-hisui-overview', 'hisui/jubilife-village'],
    ['sv-kitakami-opening', 'kitakami/mossui-town'],
    ['za-lumiose-districts', 'lumiose/centrico-plaza'],
  ] as const) {
    const view = sceneView(id);
    const map = await client.getView(view);
    assert.equal(map.coordinates, undefined);
    assert.equal(map.coverage, 'schematic');
    const landmark = await client.getFeature({ namespace: 'pokeco', id: representative });
    assert.deepEqual(landmark?.placements.map(spot => spot.view), [view, world]);
    assert.ok(landmark?.sources.length);
  }
  const sequelView = sceneView('b2w2-aspertia-virbank');
  const sequel = await client.getView(sequelView);
  assert.equal(sequel.edition, 'Black 2 / White 2');
  assert.equal(sequel.coverage, 'schematic');
  assert.equal(sequel.coordinates, undefined);
  assert.equal(sequel.surfaceDetail, undefined);
  assert.deepEqual(sequel.bounds, [0, 0, 148, 98]);
  const sequelRoute = await client.getFeature({ namespace: 'pokeco', id: 'unova-b2w2-opening/route-20' });
  assert.deepEqual(sequelRoute?.placements.map(spot => spot.view), [sequelView]);
  assert.equal(sequelRoute?.names.ja, '20ばんどうろ');
  assert.ok(sequelRoute?.sources.some(url => url.endsWith('/Part_2')));
  const legacyDive = await client.getView({ kind: 'scene', sceneId: 'hoenn-route-126-seabed' });
  assert.deepEqual(legacyDive.bounds, [0, 0, 96, 64]);
  assert.equal(legacyDive.coordinates, undefined);
  assert.ok(manifest.capabilities.includes('route-planning.v1'));
  assert.equal((await client.listRoutingEditions()).length, 8);
  const towerTrip = { edition: 'sword-shield', from: 'galar/wyndon', to: 'galar/battle-tower' };
  assert.deepEqual((await client.planRoute(towerTrip)).missing, ['tower-access']);
  assert.equal((await client.planRoute({ ...towerTrip, prerequisites: ['tower-access'] })).status, 'verified');
  assert.equal((await client.planRoute({ ...towerTrip, to: 'galar/wyndon-stadium' })).status, 'verified');
  await assert.rejects(createAtlasClient({manifestUrl,manifest,wyndon:'invalid' as never}),{code:'INVALID_ARGUMENT'});
  for (const wyndon of ['locked','key','postgame'] as const) {
    const staged = await createAtlasClient({manifestUrl,manifest,wyndon});
    const ref = { namespace:'pokeco', id:towerTrip.to };
    const title = wyndon === 'postgame' ? 'Battle Tower' : 'Rose Tower';
    assert.equal((await staged.getFeature(ref))?.names.en,title);
    assert.ok((await staged.search({text:title})).items.some(f=>f.ref.id===ref.id));
    const platform = await staged.getFeature({...ref,id:'galar/tower-platform'});
    assert.equal(platform?.names.en,title+' Platform');
    const view = await staged.loadView({kind:'region',sheetId:'sword-shield'});
    assert.ok(view.kind === 'region');
    assert.equal(view.sheet.places.find(p=>p.id===ref.id)?.en,title);
    for (const prerequisites of [[],['tower-access']]) {
      const trip = await staged.planRoute({...towerTrip,prerequisites});
      assert.equal(trip.status,wyndon === 'locked' ? 'blocked' : 'verified');
      assert.ok(trip.legs.some(leg=>leg.featureId==='galar/wyndon-monorail' && leg.mode==='rail'));
    }
    assert.equal((await staged.planRoute({...towerTrip,to:'galar/wyndon-stadium'})).status,'verified');
    staged.dispose();
  }
  assert.equal((await client.getFeature({namespace:'pokeco',id:towerTrip.to}))?.names.en,'Battle Tower');
  const boundary = {
    edition: 'hgss', from: 'johto/violet-city', to: 'johto/route-32-cave-junction', modes: ['walk'],
  } as const;
  const ruins = await client.planRoute({ ...boundary, to: 'johto/ruins-of-alph' });
  assert.equal(ruins.status, 'verified');
  assert.deepEqual(ruins.missing, []);
  const guard = await client.planRoute(boundary);
  assert.equal(guard.status, 'blocked');
  assert.deepEqual(guard.missing, ['route-32-egg']);
  const cleared = await client.planRoute({ ...boundary, prerequisites: guard.missing });
  assert.equal(cleared.status, 'verified');
  assert.equal((await client.planRoute({ ...boundary, from: 'johto/route-30-31-junction', to: boundary.from })).status, 'verified');

  const forest = {
    edition: 'hgss', from: 'johto/azalea-town', to: 'johto/route-34-forest-junction', modes: ['walk'],
  } as const;
  const tree = await client.planRoute(forest);
  assert.equal(tree.status, 'blocked');
  assert.deepEqual(tree.missing, ['ilex-cut']);
  const crossing = await client.planRoute({ ...forest, prerequisites: tree.missing });
  assert.equal(crossing.status, 'verified');
  assert.equal(crossing.legs[0]?.featureId, 'johto/ilex-forest');
  assert.equal((await client.planRoute({ ...forest, to: 'johto/route-33-cave-junction' })).status, 'verified');
  assert.equal((await client.planRoute({ ...forest, from: forest.to, to: forest.from,
    prerequisites: tree.missing })).status, 'verified');

  const johto = { edition: 'hgss', from: 'johto/new-bark-town', to: 'kanto/league-reception-gate' };
  const blocked = await client.planRoute(johto);
  assert.equal(blocked.status, 'blocked');
  assert.deepEqual(blocked.missing, ['surf', 'waterfall']);
  assert.ok(blocked.conditions.waterfall?.source.startsWith('https://'));
  const passage = await client.planRoute({ ...johto, prerequisites: blocked.missing });
  assert.equal(passage.status, 'verified');
  assert.ok(passage.legs.some(leg => leg.featureId === 'kanto/tohjo-passage' && leg.mode === 'cave'));
  assert.ok(passage.legs.every(leg => leg.source.startsWith('https://')));
  await assert.rejects(client.planRoute({ ...johto, to: 'kanto/tohjo-falls' }), { code: 'INVALID_ARGUMENT' });
  const seafoamRoute = { edition: 'hgss', from: 'kanto/cinnabar-island/crater', to: 'kanto/route-20/seafoam-east-shore' };
  const completeSeafoam = await client.planRoute({ ...seafoamRoute, prerequisites: ['surf'] });
  assert.equal(completeSeafoam.status, 'verified');
  assert.deepEqual(completeSeafoam.legs.map(leg => leg.mode), ['cave', 'cave', 'walk']);
  const isletRoute = { edition: 'hgss', from: 'kanto/seafoam-islands/east', to: 'kanto/route-20/islet-west' };
  assert.equal((await client.planRoute(isletRoute)).status, 'blocked');
  const visitIslet = await client.planRoute({ ...isletRoute, prerequisites: ['surf'] });
  assert.equal(visitIslet.status, 'verified');
  assert.deepEqual(visitIslet.legs.map(leg => leg.mode), ['walk', 'surf', 'walk']);
  const fromIslet = await client.planRoute({ ...isletRoute, from: isletRoute.to, to: isletRoute.from, prerequisites: ['surf'] });
  assert.equal(fromIslet.status, 'verified');
  assert.deepEqual(fromIslet.legs.map(leg => leg.mode), ['walk', 'surf', 'walk']);
  const moonRoute = { edition: 'hgss', from: 'kanto/route-3-east-junction', to: 'kanto/mt-moon/square-northeast-mouth' };
  assert.equal((await client.planRoute(moonRoute)).status, 'verified');
  const acrossSquare = await client.planRoute({
    edition: 'hgss', from: moonRoute.to, to: 'kanto/mt-moon/square-southeast-mouth', modes: ['trail'],
  });
  assert.equal(acrossSquare.status, 'verified');
  assert.deepEqual(acrossSquare.legs.map(leg => leg.mode), ['trail', 'trail']);
  assert.equal((await client.planRoute({
    edition: 'hgss', from: 'kanto/mt-moon/square-southeast-mouth', to: 'kanto/route-4-west-junction',
  })).status, 'verified');
  const channel = { edition: 'hgss', from: 'johto/route-40-41-junction', to: 'johto/cianwood-shore',
    prerequisites: ['surf'], modes: ['surf'] as const };
  for (const route of [channel, { ...channel, from: channel.to, to: channel.from }]) {
    const result = await client.planRoute(route);
    assert.equal(result.status, 'verified');
    assert.deepEqual(result.legs.map(leg => leg.featureId), ['johto/route-41', 'johto/route-41']);
  }
  for (const corner of ['nw', 'ne', 'sw', 'se']) {
    const branch = { ...channel, from: 'johto/route-41-island-junction', to: 'johto/whirl-islands/' + corner };
    assert.deepEqual((await client.planRoute(branch)).missing, ['whirlpool']);
    const entry = await client.planRoute({ ...branch, prerequisites: ['surf', 'whirlpool'] });
    assert.equal(entry.status, 'verified');
    assert.equal(entry.legs.length, 1);
  }
  const ferry = await client.planRoute({ edition: 'hgss', from: 'johto/olivine-port', to: 'kanto/vermilion-port',
    prerequisites: ['aqua-ticket'], modes: ['ferry'] });
  assert.equal(ferry.status, 'verified');
  assert.deepEqual(ferry.legs.map(leg => leg.featureId), ['johto/ss-aqua']);
  const currentRoute = { edition: 'emerald', from: 'hoenn/pacifidlog-town', to: 'hoenn/r109-slateport-shore',
    modes: ['surf'] as const, prerequisites: ['surf'] };
  const downstream = await client.planRoute(currentRoute);
  assert.equal(downstream.status, 'verified');
  assert.deepEqual(downstream.legs.map(leg => leg.to),
    ['hoenn/r132-133', 'hoenn/r133-134', 'hoenn/route-134/dive-entry', currentRoute.to]);
  for (const leg of downstream.legs) {
    const upstream = await client.planRoute({ ...currentRoute, from: leg.to, to: leg.from });
    assert.ok(!upstream.legs.some(other => other.featureId === leg.featureId && other.to === leg.from));
  }
  const climb = { edition: 'emerald', from: 'hoenn/ever-grande-waterfall-base', to: 'hoenn/ever-grande-waterfall-top' };
  const blockedClimb = await client.planRoute({ ...climb, prerequisites: ['surf'] });
  assert.equal(blockedClimb.status, 'blocked');
  assert.deepEqual(blockedClimb.missing, ['waterfall']);
  assert.equal((await client.planRoute({ ...climb, prerequisites: ['surf', 'waterfall'] })).status, 'verified');
  const pyreRoute = { edition: 'emerald', from: 'hoenn/r121-122', to: 'hoenn/mt-pyre' };
  assert.equal((await client.planRoute(pyreRoute)).status, 'blocked');
  const summit = await client.planRoute({ ...pyreRoute, prerequisites: ['surf'] });
  assert.equal(summit.status, 'verified');
  assert.deepEqual(summit.legs.map(leg => leg.mode), ['surf', 'surf', 'trail']);
  assert.equal(summit.legs.at(-1)?.from, 'hoenn/r122-pyre');
  const throughPyre = await client.planRoute({ ...pyreRoute, to: 'hoenn/r122-123', prerequisites: ['surf'] });
  assert.equal(throughPyre.status, 'verified');
  assert.ok(throughPyre.legs.every(leg => leg.mode === 'surf' && leg.to !== 'hoenn/r122-pyre'));
  const through108 = await client.planRoute({
    edition: 'emerald', from: 'hoenn/r107-108', to: 'hoenn/r108-109', prerequisites: ['surf'],
  });
  assert.equal(through108.status, 'verified');
  assert.ok(through108.legs.every(leg => leg.mode === 'surf' && leg.to !== 'hoenn/r108-ship'));
  const islandCave = await client.planRoute({
    edition: 'emerald', from: 'hoenn/r104-105', to: 'hoenn/island-cave', prerequisites: ['surf'],
  });
  assert.equal(islandCave.status, 'verified');
  assert.ok(islandCave.legs.some(leg => leg.mode === 'walk' && leg.from === 'hoenn/r105-sand-east'));
  const diveRoute = await client.planRoute({ edition: 'emerald', from: 'hoenn/route-126/dive-entry', to: 'hoenn/sootopolis-city',
    prerequisites: ['surf', 'dive'] });
  assert.deepEqual(diveRoute.legs.map(leg => [leg.mode, leg.fromLayer, leg.toLayer, leg.transferId]), [
    ['dive', 'surface', 'underwater', 'route-126-down'],
    ['underwater', 'underwater', 'underwater', undefined],
    ['dive', 'underwater', 'surface', 'sootopolis-up'],
  ]);
  const diveReturn = await client.planRoute({ edition: 'emerald', from: 'hoenn/sootopolis-city', to: 'hoenn/route-126/dive-entry',
    prerequisites: ['surf', 'dive'] });
  assert.equal(diveReturn.status, 'verified');
  assert.deepEqual(diveReturn.legs.map(leg => [leg.mode, leg.fromLayer, leg.toLayer, leg.transferId]), [
    ['dive', 'surface', 'underwater', 'sootopolis-down'],
    ['underwater', 'underwater', 'underwater', undefined],
    ['dive', 'underwater', 'surface', 'route-126-up'],
  ]);
  const cycle = { edition: 'emerald', from: 'hoenn/cycling-south-gate', to: 'hoenn/cycling-north-gate', modes: ['bike'] as const };
  assert.equal((await client.planRoute(cycle)).status, 'blocked');
  const groundRoute = await client.planRoute({ ...cycle, modes: ['walk'] });
  assert.equal(groundRoute.status, 'verified');
  assert.ok(groundRoute.legs.some(leg => leg.featureId === 'hoenn/route-110'));
  assert.ok(groundRoute.legs.every(leg => leg.mode === 'walk' && leg.featureId !== 'hoenn/cycling-road'));
  assert.equal((await client.planRoute({ ...cycle, prerequisites: ['bicycle'] })).status, 'verified');
  const acro = { edition: 'emerald', from: 'hoenn/r112-pass', to: 'hoenn/mt-chimney', modes: ['trail'] as const };
  assert.equal((await client.planRoute(acro)).status, 'unknown');
  assert.equal((await client.planRoute({ ...acro, from: acro.to, to: acro.from })).status, 'verified');
  await assert.rejects(client.planRoute({ ...johto, edition: 'not-a-game' }), { code: 'NOT_FOUND' });
  const unplaced = await client.getFeature({ namespace: 'pokeco', id: 'paldea/area-zero-interior' });
  assert.equal(unplaced?.placements.length, 0);
  assert.deepEqual((await client.search({ text: 'paldea/area-zero-interior', view: world })).items, []);
  await assert.rejects(client.queryFeatures({ view: world, bounds: [2, 0, 1, 2] }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(client.getView({ kind: 'region', sheetId: 'unknown' }), { code: 'NOT_FOUND' });
  assert.equal(await client.getFeature({ namespace: 'pokeco', id: 'paldea/unknown' }), null);
  const more = await client.search({ text: '', view, limit: 2, cursor: results.nextCursor });
  assert.ok(more.items.every(item => !results.items.some(previous => previous.ref.id === item.ref.id)));
  await assert.rejects(client.search({ text: 'different', view, cursor: results.nextCursor }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(createAtlasClient({ manifestUrl, manifest: { ...manifest, geometryAbi: 2 } }), { code: 'INCOMPATIBLE_VERSION' });
  await assert.rejects(createAtlasClient({ manifestUrl, manifest: { ...manifest, catalog: '../atlas.json' } }), { code: 'INVALID_ARGUMENT' });
  await readFile(new URL(manifest.types, releaseDir), 'utf8');
  assert.match(await readFile(new URL('atlas-example.html', base), 'utf8'), /map-example\.js/);
  const html = await readFile(new URL('index.html', base), 'utf8');
  const preloads = [...html.matchAll(/rel="modulepreload" href="\.\/([^"]+)"/g)].map(match => match[1]);
  assert.ok(preloads.length > 1);
  assert.equal(preloads.length, new Set(preloads).size);
  for (const preload of preloads) {
    assert.ok(preload.startsWith(release.assets + '/'), preload);
    assert.doesNotMatch(preload, /\/(?:gpu-terrain|gpu-sprites|terrain-effects|pokedex-app|encounters|route-planning)\.js$/);
    await readFile(new URL(preload, base));
  }
  client.dispose();
  await assert.rejects(client.listViews(), { code: 'DISPOSED' });
  console.log('Atlas discovery, bootstrap and legacy loading, Wasm, search, spatial queries, and all nine world/region/scene placements verified.');
} finally {
  globalThis.fetch = original;
}

const snapshot = new URL('../data/pokeapi/', import.meta.url);
const inventory = JSON.parse(await readFile(new URL('map-inventory.json', releaseDir), 'utf8')) as {
  source: { commit: string };
  regions: { core: boolean; locations: { id: number; areas: { id: number }[] }[] }[];
  unassignedLocations: { id: number; areas: { id: number }[] }[];
};
const dataset = JSON.parse(await readFile(new URL('manifest.json', snapshot), 'utf8'));
const places = [...inventory.regions.flatMap(region => region.locations), ...inventory.unassignedLocations];
const ids = (values: number[]) => values.sort((a, b) => a - b);
assert.equal(inventory.source.commit, dataset.source_commit);
assert.equal(inventory.regions.filter(region => region.core).length, 9);
assert.deepEqual(ids(places.map(place => place.id)), ids((await readTable(snapshot, 'locations')).map(row => Number(row.id))));
assert.deepEqual(ids(places.flatMap(place => place.areas.map(area => area.id))),
  ids((await readTable(snapshot, 'location_areas')).map(row => Number(row.id))));
console.log('Published map inventory contains every PokéAPI location and area from the pinned snapshot.');
