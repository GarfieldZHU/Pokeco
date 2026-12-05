import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { readTable } from './pokeapi-csv.ts';
import type { AtlasFeature } from '../typescript/atlas-types.ts';
import type { Encounter, EncounterIndex } from '../typescript/encounter-data.ts';

const dist = new URL('../dist/', import.meta.url);
const release = JSON.parse(await readFile(new URL('release.json', dist), 'utf8')) as { assets: string };
const assets = new URL(release.assets + '/', dist);
const snapshot = new URL('../data/pokeapi/', import.meta.url);
const json = async <T>(file: string): Promise<T> => JSON.parse(await readFile(new URL(file, assets), 'utf8')) as T;
const [index, atlas, encounters, areas, varieties, slots, conditions] = await Promise.all([
  json<EncounterIndex>('encounters/index.json'),
  json<AtlasFeature[]>('catalog.json'),
  ...(['encounters', 'location_areas', 'pokemon', 'encounter_slots', 'encounter_condition_value_map'] as const)
    .map(table => readTable(snapshot, table)),
] as const);
const areaLocation = new Map(areas.map(row => [+row.id, +row.location_id]));
const varietySpecies = new Map(varieties.map(row => [+row.id, +row.species_id]));
const slotMethod = new Map(slots.map(row => [+row.id, +row.encounter_method_id]));
const flags = Map.groupBy(conditions, row => +row.encounter_id);
const records = new Map(encounters.map(row => [+row.id, [
  +row.id, areaLocation.get(+row.location_area_id), +row.location_area_id, +row.version_id,
  varietySpecies.get(+row.pokemon_id), +row.pokemon_id, slotMethod.get(+row.encounter_slot_id),
  +row.min_level, +row.max_level, ...[...new Set((flags.get(+row.id) ?? []).map(flag => +flag.encounter_condition_value_id))].sort((a, b) => a - b),
]]));
const manifest = JSON.parse(await readFile(new URL('manifest.json', snapshot), 'utf8')) as { source_commit: string };
assert.equal(index.source.commit, manifest.source_commit);
assert.equal(index.recordCount, records.size);
const features = new Map(atlas.map(feature => [feature.ref.id, feature]));
const defined = new Set(index.locations.map(place => place.id));
assert.equal(index.locations.length, defined.size);
for (const location of index.locations) {
  if (!location.featureId) assert.deepEqual(location.placements, []);
  else assert.deepEqual(location.placements, features.get(location.featureId)?.placements.map(({ view, anchor, bounds }) => (
    bounds ? { view, anchor, bounds } : { view, anchor }
  )));
  for (const [id, area] of Object.entries(location.areaAnchors ?? {})) {
    assert.equal(areaLocation.get(+id), location.id);
    assert.ok(area.placements.length);
    for (const spot of area.placements) {
      assert.ok(features.get(area.featureId)?.placements.some(({ view, anchor }) => JSON.stringify({ view, anchor }) === JSON.stringify(spot)));
    }
  }
}
for (const [directory, selector] of [['places', 1], ['species', 4]] as const) {
  const observed = new Set<number>();
  const files = await readdir(new URL('encounters/' + directory + '/', assets));
  for (const filename of files) {
    assert.match(filename, /^[1-9]\d*\.json$/);
    const expected = Number(filename.split('.')[0]);
    const rows = await json<Encounter[]>('encounters/' + directory + '/' + filename);
    assert.ok(rows.length);
    for (const row of rows) {
      assert.equal(row[selector], expected);
      assert.equal(observed.has(row[0]), false);
      observed.add(row[0]);
      assert.deepEqual(row, records.get(row[0]));
      assert.ok(defined.has(row[1]));
    }
  }
  assert.equal(observed.size, records.size);
  if (directory === 'species') assert.deepEqual(files.map(file => Number(file.split('.')[0])).sort((a, b) => a - b), index.speciesAvailable);
}
const forest = index.locations.find(item => item.featureId === 'kanto/viridian-forest');
assert.ok(forest && forest.placements.some(item => item.view.kind === 'world'));
const pikachu = await json<Encounter[]>('encounters/species/25.json');
assert.ok(pikachu.some(row => row[1] === forest.id && row[4] === 25 && row[3] > 0));
for (const [location, area, scene] of [[472, 417, 'hoenn-route-124-seabed'], [474, 420, 'hoenn-route-126-layer']] as const) {
  const spot = index.locations.find(item => item.id === location)?.areaAnchors?.[area]?.placements[0];
  assert.deepEqual(spot?.view, { kind: 'scene', sceneId: scene });
  const rows = await json<Encounter[]>(`encounters/places/${location}.json`);
  assert.ok(rows.some(row => row[2] === area && row[3] === 9));
}
assert.ok(index.locations.some(item => item.versions.length > 0 && item.placements.length === 0));
assert.ok(index.locations.some(item => item.region === 'paldea' && item.versions.length === 0 && item.placements.length > 0));
console.log(`Verified ${records.size} encounters in both indices, stable mapped anchors, variety IDs, conditions and missing coverage.`);
