import { mkdir, readFile, readdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Atlas, Terrain } from '../typescript/map.ts';
import { viewKey, type AtlasFeature, type AtlasNames, type Bounds, type Point, type ViewMetadata } from '../typescript/atlas-types.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TileScene } from '../typescript/scene.ts';
import type { RouteGraph, RoutingEdition } from '../typescript/route-planning.ts';
import { editionInventory, type EditionSource } from './build-edition-inventory.ts';

export type CoverageRecord = {
  id: string;
  issue: number;
  edition: string;
  subject: string;
  status: 'mapped' | 'indexed' | 'dynamic' | 'pending';
  basis: 'official' | 'game-reference';
  source: string;
  claim: string;
  limitation: string;
  views?: string[];
  features?: string[];
};

type SourceUse = { url: string; subject: string; relatesTo: string; title: string | null; basis: string | null };
type Geography = { sources: Record<string, { url: string; title: string; basis: string }> };
type Owner = { file: string; role: string; provenance: string };
type View = ViewMetadata & { sheet?: string };

export const mapDataTables = [
  'features', 'placements', 'views', 'transfers', 'geometry', 'sources', 'coverage',
  'routing_editions', 'route_nodes', 'route_ways', 'route_conditions', 'world_links',
] as const;
export type MapDataTable = typeof mapDataTables[number];

const names = ({ en, zh, ja }: AtlasNames) => ({ en, zh, ja: ja ?? null });
const box = (bounds?: Bounds) => ({
  min_x: bounds?.[0] ?? null, min_y: bounds?.[1] ?? null, max_x: bounds?.[2] ?? null, max_y: bounds?.[3] ?? null,
});

const ownership: Owner[] = [
  { file: 'atlas.json', role: 'region and place IDs, discovery markers, world connections', provenance: 'authored schematic placement and documented topology' },
  { file: 'geography.json', role: 'region geography, relationships and source registry', provenance: 'cited evidence and explicitly qualified inferences' },
  { file: 'layout.json', role: 'world rectangle placement and ridge alignment', provenance: 'authored logical world units' },
  { file: 'terrain.json', role: 'regional outlines, terrain, waterways and overview textures', provenance: 'authored normalized cartography' },
  { file: 'editions/*.json', role: 'version-scoped places, routing nodes, ways and traversal conditions', provenance: 'documented topology, authored layout' },
  { file: 'regional-layouts/*.json', role: 'regional sheets and scene-cell coordinates', provenance: 'authored cells with version-scoped evidence' },
  { file: 'scenes.json', role: 'scene areas, local routes and place cells', provenance: 'authored geometry with cited topology' },
  { file: 'layer-transfers.json', role: 'layer entries, exits, return requirements', provenance: 'cited transitions, atlas capability IDs' },
  { file: 'view-transfers.json', role: 'routing-graph and surface view transitions', provenance: 'cited transitions and generated reverse links' },
  { file: 'world-sheets.json', role: 'surface registration and regional seam cuts', provenance: 'authored cuts, computed world projection' },
  { file: 'surface-details.json', role: 'detail placement, inset extent, scene anchor alignment', provenance: 'authored constraints, computed transforms' },
  { file: 'terrain-style.json', role: 'configurable render materials', provenance: 'original artwork and cartography' },
  { file: 'platinum-reservations.json', role: 'review-only Sinnoh footprints, entrances and access streets', provenance: 'cited facilities, schematic placement and generated approaches' },
  { file: 'town-buildings.json', role: 'building names, sources, footprints and roof types', provenance: 'cited building identities, original footprints' },
  { file: 'map-names-ja.json', role: 'reviewed Japanese names alongside the PokéAPI snapshot', provenance: 'cited game names and reviewed descriptions' },
  { file: 'encounter-anchors.json', role: 'local placement of qualifying PokéAPI areas', provenance: 'curated crosswalk and authored points' },
  { file: 'encounter-location-aliases.json', role: 'PokéAPI to atlas location aliases', provenance: 'curated crosswalk' },
  { file: 'encounter-location-placements.json', role: 'edition-specific PokéAPI location placements', provenance: 'sourced crosswalk and authored atlas geometry' },
  { file: 'encounter-terminology.json', role: 'Chinese and Japanese terms for encounter methods and conditions', provenance: 'reviewed descriptions with references' },
  { file: 'coverage-evidence.json', role: 'edition, checked claim, placement status and remaining uncertainty', provenance: 'manual source review' },
];

export async function writeMapData(assets: string, world: URL, atlas: Atlas): Promise<void> {
  const built = async <T>(file: string): Promise<T> => JSON.parse(await readFile(join(assets, file), 'utf8')) as T;
  const authored = async <T>(file: string): Promise<T> => JSON.parse(await readFile(new URL(file, world), 'utf8')) as T;
  const [catalog, views, scenes, terrain, geography, coverage, directory] = await Promise.all([
    built<AtlasFeature[]>('catalog.json'), built<View[]>('views.json'), built<TileScene[]>('scenes.json'),
    built<Terrain>('terrain.json'), authored<Geography>('geography.json'),
    authored<CoverageRecord[]>('coverage-evidence.json'), readdir(world),
  ]);
  const routing = await built<RoutingEdition[]>('routing/index.json');
  const graphs = await Promise.all(routing.map(edition => built<RouteGraph>('routing/' + edition.id + '.json')));
  const editionSources = await Promise.all(routing.map(edition => authored<EditionSource>('editions/' + edition.id + '.json')));
  const registered = new Set(ownership.map(({ file }) => file.split('/')[0]));
  if (directory.some(entry => !registered.has(entry)) || registered.size !== directory.length) {
    throw new Error('A map input is missing from or is stale in the data ownership registry');
  }

  const viewIds = new Set(views.map(record => viewKey(record.view)));
  const featureIds = new Set(catalog.map(feature => feature.ref.id));
  const catalogById = new Map(catalog.map(feature => [feature.ref.id, feature]));
  const inventories = routing.map((edition, index) => editionInventory(edition, editionSources[index], graphs[index], catalogById, views));
  const seen = new Set<string>();
  const sourceMetadata = new Map(Object.values(geography.sources).map(entry => [entry.url, entry]));
  const uses = new Map<string, SourceUse>();
  function use(url: string, subject: string, relatesTo: string, basis?: string) {
    if (!url) return;
    const source = sourceMetadata.get(url);
    uses.set(JSON.stringify([url, subject, relatesTo]), {
      url, subject, relatesTo, title: source?.title ?? null, basis: basis ?? source?.basis ?? null,
    });
  }
  for (const [id, source] of Object.entries(geography.sources)) use(source.url, id, 'geography-source');
  for (const entry of coverage) {
    if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(entry.id) || seen.has(entry.id) || !Number.isInteger(entry.issue) || entry.issue <= 0
      || !['mapped', 'indexed', 'dynamic', 'pending'].includes(entry.status) || !['official', 'game-reference'].includes(entry.basis)
      || !entry.edition?.trim() || !entry.claim?.trim() || !entry.limitation?.trim() || !entry.subject?.trim()
      || !entry.source?.startsWith('https://') || entry.views?.some(id => !viewIds.has(id))
      || entry.features?.some(id => !featureIds.has(id)) || (entry.status === 'mapped' && !entry.views?.length)) {
      throw new Error('Invalid edition coverage evidence: ' + entry.id);
    }
    if (entry.status === 'mapped') {
      const declaredViews = new Set(entry.views);
      for (const id of entry.features ?? []) {
        if (!catalogById.get(id)?.placements.some(({ view }) => declaredViews.has(viewKey(view)))) {
          throw new Error('Mapped coverage feature has no placement: ' + entry.id + '/' + id);
        }
      }
    }
    seen.add(entry.id);
    use(entry.source, entry.id, 'coverage-claim', entry.basis);
  }

  const data: Record<MapDataTable, object[]> = {
    features: catalog.map(feature => {
      for (const url of feature.sources) use(url, feature.ref.id, 'feature-metadata');
      return { id: feature.ref.id, kind: feature.kind, coverage: feature.coverage, ...names(feature.names) };
    }),
    placements: catalog.flatMap(feature => feature.placements.map(({ view, anchor, bounds, layers }, index) => ({
      feature_id: feature.ref.id, view_id: viewKey(view), ordinal: index, x: anchor[0], y: anchor[1], ...box(bounds),
      layers: layers ?? ['places'],
    }))),
    views: views.map(record => ({
      id: viewKey(record.view), ...names(record.names), edition: record.edition ?? null, layer: record.layer ?? null,
      coverage: record.coverage, regions: record.regions, ...box(record.bounds),
      space: record.view.kind === 'world' || record.coordinates ? 'world-logical'
        : record.view.kind === 'region' ? 'sheet-cells' : 'scene-cells',
      registered_sheet: record.coordinates?.sheetId ?? null,
      origin_x: record.coordinates?.origin[0] ?? null, origin_y: record.coordinates?.origin[1] ?? null,
      world_units_per_cell: record.coordinates?.cell ?? null, surface_kind: record.surfaceDetail?.kind ?? null,
      surface_bounds: record.surfaceDetail?.bounds ?? null,
    })),
    transfers: views.flatMap(view => (view.transfers ?? []).map(item => {
      const from_view = viewKey(item.from.view);
      use(item.source, from_view + '/' + item.id, 'transfer-requirements');
      return { id: item.id, from_view, to_view: viewKey(item.to.view), from_feature: item.from.feature.id,
        to_feature: item.to.feature.id, mode: item.mode, reverse_id: item.reverseId ?? null,
        requires: item.requires, source: item.source };
    })),
    geometry: [],
    sources: [],
    routing_editions: routing,
    route_nodes: graphs.flatMap(graph => graph.nodes.map(node => ({
      edition_id: graph.id, id: node.id, feature_id: node.place ?? null, layer: node.layer ?? 'surface',
    }))),
    route_ways: graphs.flatMap(graph => {
      const placeSources = new Map(graph.places.map(place => [place.id, graph.sources[place.source]]));
      return graph.ways.flatMap(way => {
        const source = placeSources.get(way.feature)!;
        use(source, graph.id + '/' + way.feature, 'route-topology');
        return way.paths.map((path, ordinal) => ({
          edition_id: graph.id, feature_id: way.feature, ordinal, mode: path.mode, direction: path.direction,
          nodes: path.nodes, requires: path.requires ?? [], source,
        }));
      });
    }),
    route_conditions: graphs.flatMap(graph => Object.entries(graph.conditions ?? {}).map(([id, condition]) => {
      const source = graph.sources[condition.source];
      use(source, graph.id + '/' + id, 'route-requirement');
      return { edition_id: graph.id, id, en: condition.en, zh: condition.name, source };
    })),
    world_links: atlas.links.map(link => {
      use(link.source, link.from + ' → ' + link.to, 'world-topology');
      return link;
    }),
    coverage: coverage.map(({ views, features, ...entry }) => ({ ...entry, views: views ?? [], features: features ?? [] })),
  };

  function geometry(view_id: string, space: string, kind: string, subtype: string, points: readonly Point[],
    feature_id: string | null = null) {
    data.geometry.push({ view_id, space, kind, subtype, feature_id, points });
  }
  for (const region of atlas.regions) {
    const model = terrain[region.id];
    if (!model || !region.placement) continue;
    const [x, y, w, h] = region.placement;
    const worldPoints = (points: readonly Point[]) => points.map(([u, v]) => [x + w * u, y + h * v] as const);
    for (const outline of model.polygons) geometry('world', 'world-logical', 'outline', 'land', worldPoints(outline), region.id);
    for (const area of model.features) geometry('world', 'world-logical', 'terrain-marker', area.kind, worldPoints([area.point]), region.id);
  }
  for (const ridge of atlas.ridges ?? []) {
    use(ridge.source, ridge.id, 'world-ridge');
    geometry('world', 'world-logical', 'ridge', 'boundary', ridge.polygon);
  }
  for (const view of views) {
    if (!view.sheet) continue;
    const id = viewKey(view.view);
    const sheet = await built<RegionalSheet>(view.sheet);
    for (const layer of sheet.layers) geometry(id, 'sheet-cells', 'terrain', layer.terrain, layer.polygon);
    for (const route of sheet.segments) geometry(id, 'sheet-cells', 'route', route.mode, route.points, route.feature);
  }
  for (const scene of scenes) {
    const id = viewKey({ kind: 'scene', sceneId: scene.id });
    for (const url of scene.sources) use(url, id, 'scene-metadata');
    for (const layer of scene.layers) geometry(id, 'scene-cells', 'terrain', layer.terrain, layer.polygon);
    for (const route of scene.routes) geometry(id, 'scene-cells', 'route', route.kind, route.points);
  }
  data.sources = [...uses.values()].sort((a, b) => a.url.localeCompare(b.url, 'en')
    || a.subject.localeCompare(b.subject, 'en') || a.relatesTo.localeCompare(b.relatesTo, 'en'));

  const path = join(assets, 'map-data');
  await mkdir(path);
  const tables = Object.fromEntries(mapDataTables.map(table => [table, {
    path: 'map-data/' + table + '.ndjson', rows: data[table].length,
  }]));
  await Promise.all(mapDataTables.map(table => writeFile(join(path, table + '.ndjson'),
    data[table].map(row => JSON.stringify(row) + '\n').join(''))));
  await writeFile(join(assets, 'edition-inventory.json'), JSON.stringify({ schemaVersion: 1, editions: inventories }) + '\n');
  await writeFile(join(path, 'index.json'), JSON.stringify({
    schemaVersion: 1, tables, inputs: ownership, assets: {
      geographyEvidence: 'world-geography.json', featureCatalog: 'catalog.json', views: 'views.json',
      compiledAtlas: 'atlas.json', overviewTerrain: 'terrain.json', registeredSheets: 'world-sheets.json',
      worldRenderer: 'renderer.json', sceneGeometry: 'scenes.json', regionalRouting: 'routing/index.json',
      encounterIndex: 'encounters/index.json', encounterCoverage: 'encounters/coverage.json', buildingCoverage: 'town-building-coverage.json',
      languageCoverage: 'map-language-coverage.json', terrainStyle: 'terrain-style.json',
      editionInventory: 'edition-inventory.json',
    },
  }) + '\n');
  await writeFile(join(assets, 'world-geography.json'), JSON.stringify(geography) + '\n');
}
