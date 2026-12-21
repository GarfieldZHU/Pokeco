import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { readTable } from './pokeapi-csv.ts';
import type { AtlasFeature } from '../typescript/atlas-types.ts';
import { encounterPlacementMatches, type Encounter, type EncounterCoverage, type EncounterIndex } from '../typescript/encounter-data.ts';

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
const sourceConditions = new Map((await readTable(snapshot, 'encounter_condition_values')).map(row => [+row.id, row.identifier]));
const duskEditions = new Set<number>();
const masks = new Map<number, Record<number, number>>();
for (const row of records.values()) {
  if (row.slice(9).some(id => sourceConditions.get(id!) === 'time-dusk')) duskEditions.add(row[3]!);
}
for (const row of records.values()) {
  const [location, edition] = [row[1]!, row[3]!];
  const time = row.slice(9).map(id => sourceConditions.get(id!) ?? '').filter(slug => slug.startsWith('time-'));
  const mask = !time.length || time.some(slug => !['time-morning', 'time-day', 'time-dusk', 'time-night'].includes(slug)) ? 15
    : Number(time.includes('time-morning')) | (time.includes('time-day') ? (duskEditions.has(edition) ? 2 : 6) : 0)
      | (time.includes('time-dusk') ? 4 : 0) | (time.includes('time-night') ? 8 : 0);
  const locationMasks = masks.get(location) ?? {};
  locationMasks[edition] = (locationMasks[edition] ?? 0) | mask;
  masks.set(location, locationMasks);
}
assert.deepEqual(index.duskVersions, [...duskEditions].sort((a, b) => a - b));
for (const location of index.locations) {
  assert.deepEqual(location.timeByVersion, masks.get(location.id), `source time masks at location ${location.id}`);
  if (!location.featureId) assert.deepEqual(location.placements, []);
  else {
    const placements = features.get(location.featureId)?.placements;
    assert.ok(placements);
    for (const { versionIds, ...spot } of location.placements) {
      assert.ok(placements.some(({ view, anchor, bounds }) => JSON.stringify({ view, anchor, bounds }) === JSON.stringify(spot)));
      if (versionIds) {
        assert.equal(new URL(location.placementSource!).protocol, 'https:');
        assert.ok(versionIds.length > 0 && versionIds.every(id => location.versions.includes(id)));
      }
    }
    if (!location.placementSource) assert.equal(location.placements.length, placements.length);
  }
  for (const [id, area] of Object.entries(location.areaAnchors ?? {})) {
    assert.equal(areaLocation.get(+id), location.id);
    assert.ok(area.placements.length);
    for (const spot of area.placements) {
      assert.ok(features.get(area.featureId)?.placements.some(({ view, anchor }) => JSON.stringify({ view, anchor }) === JSON.stringify(spot)));
    }
  }
}
const coverage = await json<EncounterCoverage>('encounters/coverage.json');
assert.deepEqual(coverage.source, index.source);
assert.equal(coverage.versions.length, index.versions.length);
assert.equal(coverage.versions.reduce((total, version) => total + version.rows, 0), records.size);
assert.ok(coverage.speciesWithoutRecords.length);
const reportedMissing = new Set(coverage.speciesWithoutRecords);
const available = new Set(index.speciesAvailable);
for (const row of await readTable(snapshot, 'pokemon_species')) assert.equal(reportedMissing.has(+row.id), !available.has(+row.id));
const byVersion = Map.groupBy([...records.values()], row => row[3]);
const byLocation = new Map(index.locations.map(location => [location.id, location]));

for (const id of [531, 532, 536, 538, 539, 544, 545]) {
  const location = byLocation.get(id);
  assert.ok(location, `Missing sequel encounter location ${id}`);
  assert.ok(location.featureId?.startsWith('unova-b2w2-opening/'));
  assert.equal(location.placements.length, 1);
  const [placement] = location.placements;
  assert.deepEqual(placement.view, { kind: 'scene', sceneId: 'b2w2-aspertia-virbank' });
  assert.deepEqual(placement.versionIds, [21, 22]);
  assert.ok([17, 18].every(version => !encounterPlacementMatches(placement, version)));
}
for (const version of coverage.versions) {
  const rows = byVersion.get(version.id) ?? [];
  const locations = new Set(rows.map(row => row[1]));
  assert.equal(version.rows, rows.length);
  assert.equal(version.species, new Set(rows.map(row => row[4])).size);
  assert.equal(version.locations, locations.size);
  assert.equal(version.mappedLocations, [...locations].filter(id => byLocation.get(Number(id))?.placements.some(spot => encounterPlacementMatches(spot, version.id))).length);
  assert.equal(version.methods.reduce((count, method) => count + method.rows, 0), rows.length);
  assert.equal(version.status, rows.length ? 'source_records' : 'no_source_data');
}
for (const slug of ['scarlet', 'violet', 'the-teal-mask-scarlet', 'the-teal-mask-violet', 'the-indigo-disk-scarlet', 'the-indigo-disk-violet']) {
  assert.equal(coverage.versions.find(version => version.slug === slug)?.status, 'no_source_data');
}
type LocaleCount = Record<'en' | 'zh' | 'ja', Record<'dataset' | 'reviewed' | 'fallback', number>>;
const locales = await json<{ methods: LocaleCount; conditions: LocaleCount; areas: LocaleCount; versions: LocaleCount }>('encounters/locale-coverage.json');
for (const [category, length] of [[locales.methods, index.methods.length], [locales.conditions, index.conditions.length],
  [locales.areas, areas.length], [locales.versions, index.versions.length]] as const) {
  for (const counts of Object.values(category)) {
    assert.equal(counts.dataset + counts.reviewed + counts.fallback, length);
  }
}
for (const language of ['zh', 'ja'] as const) {
  assert.equal(locales.methods[language].fallback, 0);
  assert.equal(locales.versions[language].fallback, 0);
  assert.ok(locales.conditions[language].reviewed >= 240);
  assert.ok(locales.areas[language].reviewed >= 170);
}
assert.equal(index.methods.find(value => value.id === 5)?.names?.ja, 'なみのり');
assert.equal(index.conditions.find(value => value.id === 3)?.names?.zh, '清晨');
const condition = (slug: string) => index.conditions.find(value => value.slug === slug)?.names;
assert.equal(condition('item-adamant-orb')?.zh, '背包中有金刚宝珠');
assert.equal(condition('item-lunar-wing')?.ja, 'みかづきのはねをバッグに入れている');
assert.equal(condition('weekday-tuesday')?.zh, '星期二');
assert.equal(condition('trash-can-type-thursday')?.ja, '揺れるゴミ箱を調べる（木曜日）');
assert.equal(condition('berry-tree-type-purple')?.ja, '紫のきのみの木を調べる');
assert.ok(locales.conditions.zh.fallback <= 76);
assert.ok(locales.conditions.ja.fallback <= 76);

assert.equal(index.locations.find(location => location.id === 152)?.areaNames?.[294]?.ja, '1 階');
const expectedAliases = JSON.parse(await readFile(new URL('../data/world/encounter-location-aliases.json', import.meta.url), 'utf8')) as Record<string, string>;
for (const { id, identifier } of await readTable(snapshot, 'locations')) {
  const expected = expectedAliases[identifier];
  if (expected) assert.equal(byLocation.get(+id)?.featureId, expected);
}
const scoped = [
  [152, 15, [{ kind: 'region', sheetId: 'hgss' }, { kind: 'world' }]],
  [152, 31, []],
  [180, 14, [{ kind: 'region', sheetId: 'platinum' }]],
  [180, 12, []],
  [1050, 29, [{ kind: 'scene', sceneId: 'usum-us-megalopolis' }]],
  [1050, 30, [{ kind: 'scene', sceneId: 'usum-um-megalopolis' }]],
] as const;
for (const [location, version, views] of scoped) {
  const entry = byLocation.get(location)!;
  assert.ok(entry.versions.includes(version), 'Expected a pinned encounter at ' + location + ' / ' + version);
  assert.deepEqual(entry.placements.filter(spot => encounterPlacementMatches(spot, version)).map(spot => spot.view), views);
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
