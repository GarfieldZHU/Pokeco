import { readFile } from 'node:fs/promises';
import type { Atlas } from '../typescript/map.ts';
import type { AtlasFeature } from '../typescript/atlas-types.ts';
import { readTable } from './pokeapi-csv.ts';

const englishKey = (name: string) => name.toLowerCase().replace(/[^a-z0-9]/g, '');
const numbered = (name: string) => /^route-(\d+)$/.exec(name)?.[1];

export async function mapLocaleSource(world: URL, atlas: Atlas) {
  const snapshot = new URL('../pokeapi/', world);
  const [regions, regionNames, locations, names, languages, local] = await Promise.all([
    readTable(snapshot, 'regions'), readTable(snapshot, 'region_names'), readTable(snapshot, 'locations'),
    readTable(snapshot, 'location_names'), readTable(snapshot, 'languages'),
    readFile(new URL('map-names-ja.json', world), 'utf8').then(content => JSON.parse(content) as {
      regions: Record<string, string>; views: Record<string, string>; places: Record<string, string>; terrain: Record<string, string>;
    }),
  ]);
  const language = (id: string) => languages.find(item => item.identifier === id)?.id;
  const ja = [language('ja'), language('ja-hrkt')];
  const en = language('en');
  const byRegion = new Map(regions.map(row => [row.id, row.identifier]));
  const upstream = new Map(atlas.regions.flatMap(region => region.locations.flatMap(location =>
    location.upstream_id ? [[region.id + '/' + location.id, String(location.upstream_id)] as const] : [])));
  const pick = (records: typeof names) => ja.flatMap(lang => records.filter(row => row.local_language_id === lang))[0]?.name;
  const regionJapanese = new Map([...Map.groupBy(regionNames, row => row.region_id)]
    .map(([id, rows]) => [byRegion.get(id), pick(rows)] as const));
  const indexedNames = Map.groupBy(names, row => row.location_id);
  const locationJapanese = new Map<string, string>();
  const aliases = new Map<string, Set<string>>();
  for (const { id, region_id, identifier } of locations) {
    const rows = indexedNames.get(id) ?? [];
    const japanese = pick(rows);
    const region = byRegion.get(region_id);
    if (!japanese || !region) continue;
    locationJapanese.set(id, japanese);
    const slug = identifier.replace(new RegExp('^' + region + '-'), '');
    for (const token of [slug, rows.find(row => row.local_language_id === en)?.name ?? '']) {
      const key = region + '/' + englishKey(token);
      if (!englishKey(token)) continue;
      const values = aliases.get(key) ?? new Set<string>();
      values.add(japanese);
      aliases.set(key, values);
    }
  }
  const regionName = (id: string) => regionJapanese.get(id) ?? local.regions[id];
  const nameFor = (feature: Pick<AtlasFeature, 'ref' | 'names' | 'kind'>): { name?: string; source?: string } => {
    const { id } = feature.ref;
    const [region, slug] = id.split('/');
    if (!slug) return regionName(region) ? { name: regionName(region), source: regionJapanese.get(region) ? 'pokeapi' : 'reviewed' } : {};
    const link = upstream.get(id);
    if (link && locationJapanese.has(link)) return { name: locationJapanese.get(link), source: 'pokeapi' };
    for (const token of [slug, feature.names.en]) {
      const found = aliases.get(region + '/' + englishKey(token));
      if (found?.size === 1) return { name: found.values().next().value, source: 'pokeapi' };
    }
    if (local.places[id]) return { name: local.places[id], source: 'reviewed' };
    const route = numbered(slug);
    if (route && feature.kind === 'route') {
      const waterway = (region === 'hoenn' && (+route === 105 || +route === 106 || +route === 107 || +route === 108
        || +route === 109 || (+route >= 124 && +route <= 134)))
        || (region === 'kanto' && +route >= 19 && +route <= 21) || (region === 'johto' && [40, 41].includes(+route))
        || (region === 'sinnoh' && [219, 220, 223, 226, 230].includes(+route));
      return { name: route + (waterway ? '番水道' : '番道路'), source: 'reviewed' };
    }
    return {};
  };
  // Keep source-backed proper names and translate only the atlas-authored descriptor.
  const descriptions: Record<string, string> = {
    'access': '進入口', 'approach': '連絡路', 'ascent': '上り道', 'basement passage': '地下通路',
    'crossing': '横断路', 'cycling gate': 'サイクリングロード入口', 'department store': 'デパート',
    'dock': '船着き場', 'elevator': 'エレベーター', 'entrance': '入口', 'exit': '出口',
    'ferry': '連絡船', 'ferry terminal': '船着き場', 'gate': '入口', 'gym': 'ジム', 'harbor': '港',
    'hidden cabins': '隠し船室', 'ice room': '氷の部屋', 'interior passage': '洞内通路',
    'lakefront': '湖のほとり', 'landing': '上陸地点', 'meadow': '花畑', 'monorail': 'モノレール',
    'north gate': '北口', 'northern passage': '北の通路', 'passage': '通路', 'path': '小道', 'pier': '桟橋',
    'port': '港', 'railway': '鉄道', 'shore': '岸辺', 'side path': '脇道',
    'south gate': '南口', 'station': '駅', 'summit': '山頂', 'trail': '道', 'tunnel': '地下通路',
    'underwater access': '海底への入口', 'upper passage': '上層への通路', 'west gate': '西口',
  };
  const suffixes = Object.keys(descriptions).sort((a, b) => b.length - a.length);
  const compose = (feature: AtlasFeature, localized: Readonly<Record<string, string>>, catalog: ReadonlyMap<string, AtlasFeature>) => {
    const [region] = feature.ref.id.split('/');
    const byEnglish = new Map<string, Set<string>>();
    for (const [id, label] of Object.entries(localized)) {
      if (!id.startsWith(region + '/')) continue;
      const name = catalog.get(id)?.names.en;
      if (!name) continue;
      const keys = [name];
      if (/ (?:Town|City)$/.test(name)) keys.push(name.replace(/ (?:Town|City)$/, ''));
      for (const candidate of keys) {
        const key = englishKey(candidate);
        const values = byEnglish.get(key) ?? new Set<string>();
        values.add(label);
        byEnglish.set(key, values);
      }
    }
    const base = (text: string): string | undefined => {
      const values = byEnglish.get(englishKey(text));
      return values?.size === 1 ? values.values().next().value : undefined;
    };
    const text = feature.names.en;
    const routeDepth = /^(Dive access|Underwater) \(Route (\d+)\)$/.exec(text);
    if (routeDepth && region === 'hoenn') return routeDepth[2] + '番水道・' + (routeDepth[1] === 'Dive access' ? '潜水地点' : '海底');
    const ending = suffixes.find(suffix => text.toLowerCase().endsWith(' ' + suffix));
    if (ending) {
      const proper = base(text.slice(0, -ending.length).trim().replace(/[·–-]$/, '').trim());
      if (proper) return proper + '・' + descriptions[ending];
    }
    const [from, to, ...rest] = text.split(/ to |[–—]/);
    if (from && to && !rest.length) {
      const a = base(from);
      const b = base(to.replace(/ (?:Ferry|Railway)$/, ''));
      if (a && b) return a + '－' + b + (/ Ferry$/.test(to) ? ' 連絡船' : / Railway$/.test(to) ? ' 鉄道' : ' 連絡路');
    }
  };
  return { regionName, nameFor, compose, views: local.views, terrain: local.terrain };
}
