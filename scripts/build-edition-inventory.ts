import type { AtlasFeature, ViewMetadata } from '../typescript/atlas-types.ts';
import { viewKey } from '../typescript/atlas-types.ts';
import type { RouteGraph, RoutingEdition } from '../typescript/route-planning.ts';

export type EditionSource = {
  id: string;
  edition: string;
  version_ids: number[];
  version_group_id: number;
  sources: Record<string, string>;
  places: Array<{ id: string; kind: string; source: string }>;
  indexed?: Array<{ id: string; source: string }>;
};

export function editionInventory(edition: RoutingEdition, input: EditionSource,
  graph: RouteGraph, catalog: ReadonlyMap<string, AtlasFeature>, views: readonly ViewMetadata[]) {
  const relevant = views.filter(view => view.edition === edition.name || view.edition?.startsWith(edition.name + ' · '));
  const viewIds = new Set(relevant.map(({ view }) => viewKey(view)));
  if (input.id !== edition.id || input.edition !== edition.name || !viewIds.has('region/' + edition.id)) {
    throw new Error('Edition inventory is missing its version sheet: ' + edition.id);
  }
  const places = [
    ...input.places.map(place => ({ ...place, indexed: false })),
    ...(input.indexed ?? []).map(place => ({ ...place, kind: 'landmark', indexed: true })),
  ].map(({ id, kind, source, indexed }) => {
    const feature = catalog.get(id);
    const url = input.sources[source];
    if (!feature || !url?.startsWith('https://')) throw new Error('Unsourced edition feature: ' + edition.id + '/' + id);
    const viewKeys = [...new Set(feature.placements.map(({ view }) => viewKey(view)).filter(id => viewIds.has(id)))].sort();
    return { id, kind, source: url, status: viewKeys.length ? 'mapped' as const : 'indexed' as const,
      viewKeys, cataloguedOnly: indexed };
  });
  const sourceById = new Map(places.map(place => [place.id, place.source]));
  const ways = graph.ways.map(way => {
    const source = sourceById.get(way.feature);
    if (!source) throw new Error('Unsourced edition connection: ' + edition.id + '/' + way.feature);
    return { id: way.feature, source, paths: way.paths.map(({ mode, direction, nodes, requires }) =>
      ({ mode, direction, nodes, requires: requires ?? [] })) };
  });
  return { id: edition.id, name: edition.name, regions: edition.regions, versionGroupId: input.version_group_id,
    versionIds: input.version_ids, viewKeys: [...viewIds].sort(), places, ways };
}
