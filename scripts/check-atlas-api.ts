import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { readTable } from './pokeapi-csv.ts';
import type * as Api from '../typescript/api.ts';
import type { AtlasManifestV1 } from '../typescript/atlas-types.ts';

const base = new URL('../dist/', import.meta.url);
const manifest: AtlasManifestV1 = JSON.parse(await readFile(new URL('api/v1/manifest.json', base), 'utf8'));
const release = JSON.parse(await readFile(new URL('release.json', base), 'utf8'));
const origin = 'https://example.test/Pokeco/';
const manifestUrl = new URL('api/v1/manifest.json', origin);
const assets = new URL(manifest.assetBase, manifestUrl);
assert.equal(assets.pathname, '/Pokeco/' + release.assets + '/');
const releaseDir = new URL(release.assets + '/', base);
const { createAtlasClient, loadGeometry } = await import(new URL(manifest.entry, releaseDir).href) as typeof Api;
const original = globalThis.fetch;
let delayedCatalog: (() => void) | undefined;
try {
  globalThis.fetch = async (input, options) => {
    const url = new URL(String(input));
    assert.ok(url.href.startsWith(assets.href));
    const name = url.href.slice(assets.href.length);
    if (name === manifest.catalog && !delayedCatalog) {
      await new Promise<void>(resolve => { delayedCatalog = resolve; });
      assert.equal(options?.signal?.aborted, false);
    }
    const bytes = await readFile(new URL(name, releaseDir));
    return new Response(new Uint8Array(bytes), { headers: { 'Content-Type': name.endsWith('.wasm') ? 'application/wasm' : 'application/json' } });
  };
  const client = await createAtlasClient({ manifestUrl, manifest });
  const geometry = await loadGeometry({ wasmUrl: new URL(manifest.wasm, assets) });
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
  assert.equal((await kept).items[0].ref.id, 'hoenn/route-110');
  const results = await client.search({ text: '', view, limit: 2 });
  assert.equal(results.items.length, 2);
  assert.ok(results.nextCursor);
  for (const [region, sheetId, sceneId, slug, query, width, height] of [
    ['sinnoh', 'platinum', 'platinum-lake-verity', 'route-230', 'Route 230', 896, 576],
    ['unova', 'black-white', 'bw-pinwheel-skyarrow', 'route-17', 'Route 17', 896, 576],
    ['kalos', 'x-y', 'xy-coumarine-azure-bay', 'route-22', 'Route 22', 896, 576],
    ['alola', 'sun-moon', 'sm-hauoli-iki', 'route-15', 'Route 15', 896, 576],
    ['galar', 'sword-shield', 'swsh-south-wild-area', 'route-10', 'Route 10', 640, 800],
    ['paldea', 'scarlet-violet', 'sv-poco-mesagoza', 'poco-mesagoza-corridor', 'Cabo Poco to Mesagoza South Gate', 896, 576],
  ] as const) {
    const regionalView = { kind: 'region' as const, sheetId };
    const views = await client.listViews({ regionId: region });
    assert.ok(views.some(item => item.view.kind === 'region' && item.view.sheetId === sheetId));
    assert.ok(views.some(item => item.view.kind === 'scene' && item.view.sceneId === sceneId));
    assert.deepEqual((await client.getView(regionalView)).bounds, [0, 0, width, height]);
    const match = await client.search({ text: query, view: regionalView });
    const routeFeature = match.items.find(item => item.ref.id === region + '/' + slug);
    assert.ok(routeFeature?.placements.some(({ view }) => view.kind === 'world'));
  }
  const more = await client.search({ text: '', view, limit: 2, cursor: results.nextCursor });
  assert.ok(more.items.every(item => !results.items.some(previous => previous.ref.id === item.ref.id)));
  await assert.rejects(client.search({ text: 'different', view, cursor: results.nextCursor }), { code: 'INVALID_ARGUMENT' });
  await assert.rejects(createAtlasClient({ manifestUrl, manifest: { ...manifest, geometryAbi: 2 } }), { code: 'INCOMPATIBLE_VERSION' });
  await assert.rejects(createAtlasClient({ manifestUrl, manifest: { ...manifest, catalog: '../atlas.json' } }), { code: 'INVALID_ARGUMENT' });
  await readFile(new URL(manifest.types, releaseDir), 'utf8');
  assert.match(await readFile(new URL('atlas-example.html', base), 'utf8'), /map-example\.js/);
  client.dispose();
  await assert.rejects(client.listViews(), { code: 'DISPOSED' });
  console.log('Atlas discovery, pinned subpath, ESM declarations, Wasm ABI, search and cancellation verified.');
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
