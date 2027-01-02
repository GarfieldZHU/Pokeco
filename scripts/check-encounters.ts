import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { readTable } from './pokeapi-csv.ts';
import { readSupplementalEncounters } from './build-pkhex-encounters.ts';
import { readReviewedEncounters } from './build-reviewed-encounters.ts';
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
// Encounter methods establish the habitat type, never its exact footprint.
const vegetation = JSON.parse(await readFile(new URL('../data/world/vegetation.json', import.meta.url), 'utf8')) as {
  sheet: string; route: string; area: number; versions: number[]; source: string;
  patches: [string,number | null,number,number,number,number][];
}[];
const sheets = await json<import('../typescript/world-sheets.js').WorldSheetData[]>('world-sheets.json');
const evidence = new Set(Array.from(records.values(), row => [row[2],row[3],row[6]].join('/')));
const methods = new Map(Object.entries({grass:1, long:1, dark:8, yellow:14, purple:15, red:16, shrub:null}));
const seen = new Set<string>();
for (const row of vegetation) {
  const sheet = sheets.find(s => s.id === row.sheet)?.sheet;
  assert.ok(sheet && row.versions.length && row.patches.length, row.route);
  assert.equal(new URL(row.source).protocol, 'https:');
  const place = index.locations.find(l => l.id === areaLocation.get(row.area));
  assert.equal(place?.featureId, row.route);
  for (const [kind,method,x,y,w,h] of row.patches) {
    seen.add(kind);
    assert.equal(methods.get(kind), method, row.route);
    for (const v of row.versions) {
      assert.ok(place?.placements.some(p => p.view.kind === 'region' && p.view.sheetId === row.sheet && encounterPlacementMatches(p,v)));
      if (method !== null) assert.ok(evidence.has([row.area,v,method].join('/')), row.route);
    }
    assert.ok(w > 0 && h > 0 && x >= w && y >= h && x+w < sheet.size[0] && y+h < sheet.size[1]);
    let distance = Infinity;
    for (const line of sheet.segments) for (let i=1; i<line.points.length; i++) {
      const [a,b] = line.points[i-1], [c,d] = line.points[i];
      const dx = Math.max(0, Math.min(a,c)-x, x-Math.max(a,c));
      const dy = Math.max(0, Math.min(b,d)-y, y-Math.max(b,d));
      assert.ok(dx > w || dy > h, row.route+' overlaps '+line.feature+' at '+[x,y]);
      if (line.feature === row.route) distance = Math.min(distance, Math.hypot(dx,dy));
    }
    assert.ok(distance <= 16, row.route+' patch too far from route');
  }
}
assert.deepEqual(seen, new Set(methods.keys()));

const upstreamCount = records.size;
const supplemental = await readSupplementalEncounters(varieties, await readTable(snapshot, 'locations'));
const events = await readReviewedEncounters(varieties, await readTable(snapshot, 'versions'));
assert.deepEqual(index.supplementalSources, [supplemental.source, events.source]);
assert.ok(supplemental.rows.length > 10_000);
for (const row of [...supplemental.rows, ...events.rows]) {
  assert.equal(records.has(row[0]), false);
  assert.equal(varietySpecies.get(row[5]), row[4]);
  records.set(row[0], row);
}
const manifest = JSON.parse(await readFile(new URL('manifest.json', snapshot), 'utf8')) as { source_commit: string };
assert.equal(index.source.commit, manifest.source_commit);
assert.equal(index.recordCount, records.size);
const features = new Map(atlas.map(feature => [feature.ref.id, feature]));
const defined = new Set(index.locations.map(place => place.id));
assert.equal(index.locations.length, defined.size);
const sourceConditions = new Map((await readTable(snapshot, 'encounter_condition_values')).map(row => [+row.id, row.identifier]));
for (const option of supplemental.conditions) if (option.slug) sourceConditions.set(option.id, option.slug);
const timedEditions = new Set<number>();
const duskEditions = new Set<number>();
const masks = new Map<number, Record<number, number>>();
for (const row of records.values()) {
  if (row.slice(9).some(id => sourceConditions.get(id!) === 'time-dusk')) duskEditions.add(row[3]!);
}
for (const row of records.values()) {
  const [location, edition] = [row[1]!, row[3]!];
  const time = row.slice(9).map(id => sourceConditions.get(id!) ?? '').filter(slug => slug.startsWith('time-'));
  if (time.length) timedEditions.add(edition);
  const mask = time.reduce((bits, slug) => {
    if (slug.startsWith('time-pkhex-sv-mask-')) {
      const excluded = Number(slug.split('-').at(-1));
      return bits | ([8,1,4,2].reduce((n, flag, i) => n + (excluded & flag ? 0 : 1 << i), 0) || 15);
    }
    switch (slug) {
      case 'time-morning': return bits | 1;
      case 'time-day': return bits | (duskEditions.has(edition) ? 2 : 6);
      case 'time-dusk': return bits | 4;
      case 'time-04-00-to-19-59': return bits | 7;
      case 'time-night':
      case 'time-20-00-to-21-59':
      case 'time-21-00-to-03-59': return bits | 8;
      default: return 15;
    }
  }, 0) || 15;
  const locationMasks = masks.get(location) ?? {};
  locationMasks[edition] = (locationMasks[edition] ?? 0) | mask;
  masks.set(location, locationMasks);
}
assert.deepEqual(index.timedVersions, [...timedEditions].sort((a,b) => a-b));
assert.deepEqual(index.duskVersions, [...duskEditions].sort((a, b) => a - b));
for (const location of index.locations) {
  assert.deepEqual(location.timeByVersion, masks.get(location.id), `source time masks at location ${location.id}`);
  if (!location.featureId) assert.deepEqual(location.placements, []);
  else {
    const placements = features.get(location.featureId)?.placements;
    assert.ok(placements);
    for (const { versionIds, ...spot } of location.placements) {
      const room = [180,387,415,416,543,675,690].includes(location.id);
      if (room) assert.equal(spot.bounds,undefined);
      assert.ok(placements.some(({ view, anchor, bounds }) =>
        JSON.stringify({ view, anchor, bounds: room ? undefined : bounds }) === JSON.stringify(spot)));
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
assert.deepEqual(coverage.supplementalSources, index.supplementalSources);
assert.equal(coverage.versions.length, index.versions.length);
assert.equal(coverage.versions.reduce((total, version) => total + version.rows, 0), records.size);
assert.ok(coverage.speciesWithoutRecords.length);
// The catalogue also contains landmarks with no encounter records.
const recorded = index.locations.filter(location => location.versions.length > 0);
const mapped = recorded.filter(location => location.placements.length > 0).length;
const gaps = coverage.missingPlacements ?? [];
const missingPairs = gaps.reduce((sum, gap) => sum + gap.versions.length, 0);
const placementRow = `| ${recorded.length} | ${mapped} | ${recorded.length - mapped} | ${gaps.length} | ${missingPairs} |`;
for (const path of ['docs/pokedex-ecology.md', 'zh_CN/docs/pokedex-ecology.md']) {
  const guide = await readFile(new URL('../' + path, import.meta.url), 'utf8');
  assert.ok(guide.split(/\r?\n/).includes(placementRow), `Update placement counts in ${path} to ${placementRow}`);
}

const reportedMissing = new Set(coverage.speciesWithoutRecords);
assert.deepEqual(coverage.missingSpeciesEvidence, index.missingSpeciesEvidence);
assert.deepEqual(new Set(coverage.missingSpeciesEvidence?.map(item => item.id)), reportedMissing);
assert.ok(!reportedMissing.has(1009) && !reportedMissing.has(1010));
assert.equal(coverage.missingSpeciesEvidence?.find(item => item.id === 908)?.predecessor, 907);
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
  assert.equal(Object.values(version.sourceRows ?? {}).reduce((total, count) => total + count, 0), rows.length);
  assert.equal(version.status, rows.length ? 'source_records' : 'no_source_data');
}
for (const slug of ['scarlet', 'violet', 'the-teal-mask-scarlet', 'the-teal-mask-violet', 'the-indigo-disk-scarlet', 'the-indigo-disk-violet']) {
  assert.equal(coverage.versions.find(version => version.slug === slug)?.status, 'source_records');
}
for (const group of supplemental.versions) {
  const coverageGroup = coverage.versions.find(version => version.id === group.id)!;
  assert.equal(coverageGroup.scope, 'edition-family');
  assert.deepEqual(coverageGroup.versionIds, group.versionIds);
  assert.ok(coverageGroup.rows > 500);
}
type LocaleCount = Record<'en' | 'zh' | 'ja', Record<'dataset' | 'reviewed' | 'fallback', number>>;
const locales = await json<{ methods: LocaleCount; conditions: LocaleCount; areas: LocaleCount; versions: LocaleCount }>('encounters/locale-coverage.json');
for (const [category, length] of [[locales.methods, index.methods.length - supplemental.methods.length - 1], [locales.conditions, index.conditions.length - supplemental.conditions.length - 1],
  [locales.areas, areas.length], [locales.versions, index.versions.length - supplemental.versions.length]] as const) {
  for (const counts of Object.values(category)) {
    assert.equal(counts.dataset + counts.reviewed + counts.fallback, length);
  }
}
for (const language of ['zh', 'ja'] as const) {
  assert.equal(locales.methods[language].fallback, 0);
  assert.equal(locales.versions[language].fallback, 0);
  assert.ok(locales.conditions[language].reviewed >= 240);
  assert.ok(locales.areas[language].fallback <= 499);
}
assert.equal(index.methods.find(value => value.id === 5)?.names?.ja, 'なみのり');
assert.equal(index.conditions.find(value => value.id === 3)?.names?.zh, '清晨');
const condition = (slug: string) => index.conditions.find(value => value.slug === slug)?.names;
assert.equal(condition('item-adamant-orb')?.zh, '背包中有金刚宝珠');
assert.equal(condition('item-lunar-wing')?.ja, 'みかづきのはねをバッグに入れている');
assert.equal(condition('weekday-tuesday')?.zh, '星期二');
assert.equal(condition('trash-can-type-thursday')?.ja, '揺れるゴミ箱を調べる（木曜日）');
assert.equal(condition('berry-tree-type-purple')?.ja, '紫のきのみの木を調べる');
for (const locale of ['en', 'zh', 'ja'] as const) assert.equal(locales.conditions[locale].fallback, 0);
assert.equal(condition('other-caught-articuno')?.en, 'Caught Articuno');
assert.equal(condition('story-progress-beat-team-galactic-iron-island')?.zh, '在钢铁岛击败银河队');
assert.match(condition('other-dialga-or-palkia-in-party')?.ja ?? '', /ディアルガかパルキア/);
assert.match(condition('other-dialga-palkia-in-party')?.ja ?? '', /ディアルガとパルキア/);

// The monorail station name must not displace the reviewed Battle Tower encounter label.
assert.deepEqual(index.locations.find(location => location.id === 881)?.areaNames?.[861],
  { en: 'Battle Tower', zh: '对战塔', ja: 'バトルタワー' });
assert.equal(index.locations.find(location => location.id === 152)?.areaNames?.[294]?.ja, '1 階');
const expectedAliases = JSON.parse(await readFile(new URL('../data/world/encounter-location-aliases.json', import.meta.url), 'utf8')) as Record<string, string>;
for (const { id, identifier } of await readTable(snapshot, 'locations')) {
  const expected = expectedAliases[identifier];
  if (expected) assert.equal(byLocation.get(+id)?.featureId, expected);
}
assert.equal(byLocation.get(34)?.areaNames?.[144]?.zh, '南段 · 往祝庆市');
assert.equal(byLocation.get(698)?.areaNames?.[1309]?.ja, '129番道路の南東側');
assert.equal(byLocation.get(680)?.areaNames?.[1325]?.zh, '水属性');
assert.equal(byLocation.get(680)?.areaNames?.[1325]?.ja, 'みずタイプ');
assert.equal(byLocation.get(387)?.areaNames?.[1170]?.zh, '王座之间');
assert.equal(byLocation.get(387)?.areaNames?.[1170]?.ja, '玉座の間');
for (const [id, anchor, room] of [[387,'pokemon-league', "N's Castle"], [415,'victory-road','Trial Chamber'],
  [416,'mistralton-cave','Guidance Chamber']] as const) {
  const location = byLocation.get(id)!;
  assert.equal(location.featureId, 'unova/'+anchor);
  assert.equal(location.names?.en,room);
  assert.notEqual(location.names?.zh,room);
  assert.notEqual(location.names?.ja,room);
  assert.deepEqual(location.placements.map(p=>p.view),[{kind:'region',sheetId:'black-white'},{kind:'world'}]);
  for (const spot of location.placements) assert.deepEqual(spot.versionIds,
    id === 416 && spot.view.kind === 'world' ? [17,18,21,22] : [17,18]);
}
for (const place of index.locations.filter(l=>l.region==='unova')) {
  for (const id of place.versions.filter(v=>v===17 || v===18))
    assert.ok(place.placements.some(spot=>encounterPlacementMatches(spot,id)), 'Missing BW entrance '+place.id);
}

assert.deepEqual(byLocation.get(180)?.names, {en:'Maniac Tunnel', zh:'遗迹迷隧道', ja:'マニアトンネル'});
assert.ok(byLocation.get(180)?.placements.every(p => !p.bounds));
assert.match(byLocation.get(180)!.areaNames![117].ja!, /26 種類以上/);
assert.match(byLocation.get(22)!.areaNames![116].zh, /10–25/);
const scoped = [
  ...[416,543].flatMap(id => [21,22].map(version => [id,version,[{kind:'world'}]] as const)),
  ...[675,690].flatMap(id => [23,24].map(version =>
    [id,version,[{kind:'region',sheetId:'x-y'},{kind:'world'}]] as const)),
  [675,17,[]], [675,18,[]],
  [152, 15, [{ kind: 'region', sheetId: 'hgss' }, { kind: 'world' }]],
  ...[4,5,6,31,32].map(version => [152, version, [{ kind: 'world' }]] as const),
  [180, 14, [{ kind: 'region', sheetId: 'platinum' }, {kind:'world'}]],
  ...[12,13].map(version => [180, version, [{ kind: 'world' }]] as const),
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
for (const [location, area, sceneId] of [
  [10, 11, 'platinum-coronet-south'],
  [10, 12, 'platinum-coronet-2f'],
  [10, 13, 'platinum-coronet-3f'],
  [10, 21, 'platinum-coronet-snow-exit'],
  [10, 22, 'platinum-coronet-north'],
  [10, 23, 'platinum-coronet-lake'],
  [13, 49, 'platinum-victory-2f'],
  [13, 50, 'platinum-victory-b1f'],
  [15, 55, 'platinum-oreburgh-gate'],
  [15, 56, 'platinum-oreburgh-b1f'],
  [20, 113, 'platinum-wayward-main'],
  [20, 114, 'platinum-wayward-hidden'],
  [24, 125, 'platinum-iron-depths'],
] as const) {
  const item = byLocation.get(location)!;
  const anchor = item.areaAnchors?.[area];
  assert.deepEqual(anchor?.placements.map(p => p.view), [{ kind: 'scene', sceneId }]);
  assert.ok(item.areaNames?.[area]?.zh && item.areaNames[area].ja && item.areaNames[area].en);
  const rows = await json<Encounter[]>(`encounters/places/${location}.json`);
  assert.deepEqual(new Set(rows.filter(row => row[2] === area).map(row => row[3])), new Set([12, 13, 14]));
}
assert.ok(index.locations.some(item => item.versions.length > 0 && item.placements.length === 0));
for (const gap of coverage.missingPlacements ?? []) {
  const location = byLocation.get(gap.location)!;
  assert.deepEqual(gap.versions, location.versions.filter(version => !location.placements.some(spot => encounterPlacementMatches(spot, version))));
}
assert.ok(index.locations.some(item => item.region === 'paldea' && item.versions.length === 0 && item.placements.length > 0));
assert.ok((await json<Encounter[]>('encounters/species/906.json')).some(row => row[3] === 40 && row[1] === 815 && row[6] === 18));
const koraidon = await json<Encounter[]>('encounters/species/1007.json');
assert.ok(koraidon.some(row => row[3] === 40 && row[1] === 866 && row[7] === 72));
assert.ok(!koraidon.some(row => row[3] === 41));
assert.ok((await json<Encounter[]>('encounters/species/1024.json')).some(row => row[3] === 53 && row[1] === 900198));
assert.equal(byLocation.get(1069)?.featureId, 'kitakami/mossui-town');
assert.equal(byLocation.get(1085)?.featureId, 'terarium/savanna');
assert.equal(byLocation.get(196)?.region, 'alola');
assert.equal(byLocation.get(196)?.featureId, 'alola/trainer-school');
assert.deepEqual(byLocation.get(159)?.placements.map(spot => spot.view), [{ kind: 'world' }]);
assert.ok(byLocation.get(900198)?.placements.some(spot => spot.view.kind === 'scene' && spot.view.sceneId === 'sv-area-zero-underdepths'));
const crater = byLocation.get(900050)!;
assert.equal(crater.featureId, 'paldea/great-crater-of-paldea');
assert.deepEqual(crater.versions, [43, 53]);
assert.deepEqual(crater.placements.map(p => p.view.kind).sort(), ['region', 'world']);
const craterRows = await json<Encounter[]>('encounters/places/900050.json');
assert.deepEqual(craterRows.map(row => row[3]).sort(), [43, 53]);
for (const row of craterRows) {
  assert.equal(row[2], 900050);
  assert.equal(row[4], 384);
  assert.equal(row[7], 70);
}
assert.deepEqual(byLocation.get(900300)?.placements, []);
assert.ok((await json<Encounter[]>('encounters/species/1009.json')).some(row => row[3] === 40 && row[1] === 900300 && row[7] === 75));
assert.ok((await json<Encounter[]>('encounters/species/1010.json')).some(row => row[3] === 41 && row[1] === 900300 && row[7] === 75));
console.log(`Verified ${upstreamCount} unchanged PokéAPI, ${supplemental.rows.length} PKHeX and ${events.rows.length} reviewed event encounters in both indices, source scope, stable anchors, variety IDs, conditions and missing coverage.`);
