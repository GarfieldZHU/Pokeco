import type { TimeMode } from './time-of-day.js';
import type { AtlasNames, Bounds, Camera, Point, ViewRef } from './atlas-types.js';

export type EncounterOption = { id: number; slug?: string; name: string; names?: AtlasNames; scope?: 'edition-family'; versionIds?: readonly number[] };
export type EncounterEvidenceSource = {
  id: string; name: string; repository: string; commit?: string; revision?: string; license: string; url: string;
  recordIdStart: number; recordIdEnd: number; recordCount: number; manifest: string; licenseFile: string;
  references?: readonly string[];
};
export type EncounterMissingSpeciesEvidence = {
  id: number; slug: string; predecessor?: number; mythical: boolean; legendary: boolean;
};
export type EncounterPlacement = { view: ViewRef; anchor: Point; bounds?: Bounds; versionIds?: readonly number[] };
export type EncounterLocation = {
  id: number;
  name: string;
  names?: AtlasNames;
  region: string | null;
  featureId?: string;
  placementSource?: string;
  placements: readonly EncounterPlacement[];
  areaAnchors?: Record<number, { featureId: string; placements: readonly EncounterPlacement[] }>;
  areas: Record<number, string>;
  areaNames?: Record<number, AtlasNames>;
  versions: readonly number[];
  timeByVersion?: Record<number, number>;
};
export function encounterPlacementMatches(spot: EncounterPlacement, version?: number, evidence?: ReadonlySet<number>): boolean {
  if (!spot.versionIds) return true;
  if (version) return spot.versionIds.includes(version) && (!evidence || evidence.has(version));
  return !evidence || spot.versionIds.some(id => evidence.has(id));
}

export type EncounterIndex = {
  schemaVersion: 1;
  source: { repository: string; commit: string };
  locations: EncounterLocation[];
  regions: Record<string, string>;
  regionNames?: Record<string, AtlasNames>;
  versions: EncounterOption[];
  methods: EncounterOption[];
  conditions: EncounterOption[];
  species: Record<number, string>;
  speciesNames?: Record<number, AtlasNames>;
  speciesAvailable: number[];
  varieties: Record<number, string>;
  recordCount: number;
  supplementalSources?: EncounterEvidenceSource[];
  missingSpeciesEvidence?: EncounterMissingSpeciesEvidence[];
  dayFallbackVersions?: number[];
  timedVersions?: number[];
  duskVersions?: number[];
};
export type EncounterCoverage = {
  schemaVersion: 1;
  source: EncounterIndex['source'];
  speciesWithoutRecords: number[];
  supplementalSources?: EncounterEvidenceSource[];
  missingSpeciesEvidence?: EncounterMissingSpeciesEvidence[];
  missingPlacements?: { location: number; region: string | null; versions: readonly number[] }[];
  versions: {
    id: number;
    slug: string;
    name: string;
    status: 'source_records' | 'no_source_data';
    scope?: 'edition-family';
    versionIds?: readonly number[];
    sourceRows?: Record<string, number>;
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

export function encounterEvidence(index: EncounterIndex, row: Encounter): EncounterEvidenceSource | undefined {
  return index.supplementalSources?.find(source => row[0] >= source.recordIdStart && row[0] < source.recordIdEnd);
}
export type EncounterFilters = { version?: number; method?: number; condition?: number; variety?: number };
export type EncounterLink = EncounterFilters & { location?: number; species?: number; area?: number; time?: TimeMode; lighting?: boolean; matchTime?: boolean };

export function encounterCamera(spot: EncounterPlacement, viewport: Point, unitScale: number,
  context: number, current: number, overviewLimit = 1): Camera {
  const [x, y] = spot.anchor;
  const [left, top, right, bottom] = spot.bounds ?? [x, y, x, y];
  const padding = Math.min(58, Math.min(...viewport) * 0.17);
  const fitted = Math.min(
    (viewport[0] - 2 * padding) / Math.max(context, right - left),
    (viewport[1] - 2 * padding) / Math.max(context, bottom - top),
  ) / unitScale;
  return {
    center: [(left + right) / 2, (top + bottom) / 2],
    scale: Math.max(overviewLimit, spot.bounds ? fitted : Math.max(fitted, current)),
  };
}

function numberParam(value: string | null): number | undefined {
  if (!value || !/^[1-9]\d{0,8}$/.test(value)) return;
  return Number(value);
}

function readEncounterLink(path: string, values: URLSearchParams): EncounterLink {
  const variety = numberParam(values.get('variety'));
  const time = values.get('time');
  const lighting = values.get('lighting');
  const matchTime = values.get('matchTime');
  return {
    ...(time === 'auto' || time === 'morning' || time === 'day' || time === 'dusk' || time === 'night' ? { time } : {}),
    ...(lighting === '1' || lighting === '0' ? { lighting: lighting === '1' } : {}),
    ...(matchTime === '1' ? { matchTime: true } : {}),
    location: numberParam(values.get('location')),
    species: numberParam(path === '#map/ecology' ? values.get('species') : path.split('/')[1]),
    version: numberParam(values.get('version')),
    ...(variety ? { variety } : {}),
    method: numberParam(values.get('method')),
    condition: numberParam(values.get('condition')),
    area: numberParam(values.get('area')),
  };
}

export function encounterLink(hash: string): EncounterLink | undefined {
  const [path, query] = hash.split('?');
  const values = new URLSearchParams(query);
  return path === '#map/ecology' || (/^#pokedex\/\d+$/.test(path) && values.get('tab') === 'distribution')
    ? readEncounterLink(path, values) : undefined;
}

export function dexResearchLink(hash: string): { tab: 'profile' | 'distribution' | 'moves'; link: EncounterLink } {
  const [path, query] = hash.split('?');
  const params = new URLSearchParams(query);
  const tab = params.get('tab');
  return { tab: tab === 'distribution' || tab === 'moves' ? tab : 'profile', link: /^#pokedex\/\d+$/.test(path) ? readEncounterLink(path, params) : {} };
}

export function encounterHref(kind: 'map' | 'dex', link: EncounterLink, tab: ReturnType<typeof dexResearchLink>['tab'] = 'distribution'): string {
  const query = new URLSearchParams();
  if (kind === 'dex' && tab !== 'profile') query.set('tab', tab);
  for (const [key, value] of Object.entries(link)) {
    if (key === 'lighting' && typeof value === 'boolean') query.set(key, value ? '1' : '0');
    else if (key === 'matchTime' && value === true) query.set(key, '1');
    else if (value && (kind === 'map' || key !== 'species')) query.set(key, String(value));
  }
  const path = kind === 'map' ? '#map/ecology' : `#pokedex/${link.species}`;
  return query.size ? path + '?' + query : path;
}

export function matchesEncounter(row: Encounter, { version, method, condition, variety }: EncounterFilters): boolean {
  return (!version || row[3] === version) && (!variety || row[5] === variety) && (!method || row[6] === method)
    && (!condition || row.indexOf(condition, 9) >= 9);
}
