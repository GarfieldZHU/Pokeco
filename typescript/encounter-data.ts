import type { Point, ViewRef } from './atlas-types.js';

export type EncounterOption = { id: number; name: string };
export type EncounterPlacement = { view: ViewRef; anchor: Point };
export type EncounterLocation = {
  id: number;
  name: string;
  region: string | null;
  featureId?: string;
  placements: readonly EncounterPlacement[];
  areaAnchors?: Record<number, { featureId: string; placements: readonly EncounterPlacement[] }>;
  areas: Record<number, string>;
  versions: readonly number[];
};
export type EncounterIndex = {
  schemaVersion: 1;
  source: { repository: string; commit: string };
  locations: EncounterLocation[];
  regions: Record<string, string>;
  versions: EncounterOption[];
  methods: EncounterOption[];
  conditions: EncounterOption[];
  species: Record<number, string>;
  speciesAvailable: number[];
  varieties: Record<number, string>;
  recordCount: number;
};
export type EncounterCoverage = {
  schemaVersion: 1;
  source: EncounterIndex['source'];
  speciesWithoutRecords: number[];
  versions: {
    id: number;
    slug: string;
    name: string;
    status: 'source_records' | 'no_source_data';
    rows: number;
    species: number;
    locations: number;
    mappedLocations: number;
    methods: { id: number; rows: number }[];
  }[];
};
export type Encounter = [
  id: number, location: number, area: number, version: number, species: number, variety: number,
  method: number, minLevel: number, maxLevel: number, ...conditions: number[],
];
export type EncounterFilters = { version?: number; method?: number; condition?: number };
export type EncounterLink = EncounterFilters & { location?: number; species?: number; area?: number };

function numberParam(value: string | null): number | undefined {
  if (!value || !/^[1-9]\d{0,8}$/.test(value)) return;
  return Number(value);
}

export function encounterLink(hash: string): EncounterLink | undefined {
  const [path, query] = hash.split('?');
  if (path !== '#map/ecology' && !/^#pokedex\/\d+$/.test(path)) return;
  const values = new URLSearchParams(query);
  if (path !== '#map/ecology' && values.get('tab') !== 'distribution') return;
  return {
    location: numberParam(values.get('location')),
    species: numberParam(path === '#map/ecology' ? values.get('species') : path.split('/')[1]),
    version: numberParam(values.get('version')),
    method: numberParam(values.get('method')),
    condition: numberParam(values.get('condition')),
    area: numberParam(values.get('area')),
  };
}

export function encounterHref(kind: 'map' | 'dex', link: EncounterLink): string {
  const query = new URLSearchParams();
  if (kind === 'dex') query.set('tab', 'distribution');
  for (const [key, value] of Object.entries(link)) {
    if (value && (kind === 'map' || key !== 'species')) query.set(key, String(value));
  }
  const path = kind === 'map' ? '#map/ecology' : `#pokedex/${link.species}`;
  return query.size ? path + '?' + query : path;
}

export function matchesEncounter(row: Encounter, { version, method, condition }: EncounterFilters): boolean {
  return (!version || row[3] === version) && (!method || row[6] === method)
    && (!condition || row.indexOf(condition, 9) >= 9);
}
