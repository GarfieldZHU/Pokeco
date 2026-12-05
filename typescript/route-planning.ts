import { AtlasError, type RequestOptions } from './atlas-types.js';

export type RouteMode = 'walk' | 'trail' | 'bike' | 'surf' | 'cave' | 'rail' | 'cable_car' | 'ferry' | 'dive' | 'underwater' | 'portal';
export type RoutingEdition = { id: string; name: string; regions: readonly string[] };
export type RouteCondition = { en: string; name: string; source: string };
export type RouteRequest = RequestOptions & {
  edition: string;
  from: string;
  to: string;
  modes?: readonly RouteMode[];
  prerequisites?: readonly string[];
};
export type RouteLeg = {
  featureId: string;
  from: string;
  to: string;
  fromLayer: string;
  toLayer: string;
  mode: RouteMode;
  requires: readonly string[];
  source: string;
  transferId?: string;
};
export type RouteResult = {
  status: 'verified' | 'blocked' | 'unknown';
  edition: string;
  from: string;
  to: string;
  legs: readonly RouteLeg[];
  missing: readonly string[];
  conditions: Readonly<Record<string, RouteCondition>>;
  coverage: 'reviewed-connections';
};

export type RouteGraph = {
  id: string;
  sources: Record<string, string>;
  conditions?: Record<string, RouteCondition>;
  places: readonly { id: string; source: string }[];
  nodes: readonly { id: string; place?: string; layer?: string }[];
  ways: readonly { feature: string; paths: readonly {
    mode: RouteMode; direction: 'both' | 'forward' | 'unreviewed'; nodes: readonly string[]; requires?: readonly string[];
  }[] }[];
  transfers: readonly { id: string; from: string; to: string; edge: string }[];
};

const MODES: RouteMode[] = ['walk', 'trail', 'bike', 'surf', 'cave', 'rail', 'cable_car', 'ferry', 'dive', 'underwater', 'portal'];
const slug = /^[a-z0-9][a-z0-9/-]{0,159}$/;

export function validateRouteRequest(input: RouteRequest): void {
  if (!input || typeof input.edition !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(input.edition)
    || typeof input.from !== 'string' || !slug.test(input.from) || typeof input.to !== 'string' || !slug.test(input.to)
    || (input.modes !== undefined && (!Array.isArray(input.modes) || input.modes.length > MODES.length || input.modes.some(mode => !MODES.includes(mode))))
    || (input.prerequisites !== undefined && (!Array.isArray(input.prerequisites) || input.prerequisites.length > 128
      || input.prerequisites.some(value => typeof value !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(value))))) {
    throw new AtlasError('INVALID_ARGUMENT', 'Invalid route query');
  }
}

export function routeInGraph(graph: RouteGraph, request: RouteRequest): RouteResult {
  const nodes = new Map(graph.nodes.map(node => [node.id, node]));
  const places = Map.groupBy(graph.nodes.filter(node => node.place), node => node.place);
  function endpoint(input: string): string {
    const explicit = nodes.get(input);
    if (explicit) return explicit.id;
    const choices = places.get(input) ?? [];
    if (choices.length > 1) throw new AtlasError('INVALID_ARGUMENT', 'Choose a specific entrance node for ' + input);
    const node = choices[0];
    if (!node) throw new AtlasError('NOT_MAPPED', 'No reviewed endpoint for ' + input);
    return node.id;
  }

  const from = endpoint(request.from);
  const to = endpoint(request.to);
  const allowed = new Set(request.modes ?? MODES);
  const prerequisites = new Set(request.prerequisites);
  const attribution = new Map(graph.places.map(place => [place.id, graph.sources[place.source]]));
  const transfers = new Map(graph.transfers.map(transfer => [`${transfer.edge}:${transfer.from}:${transfer.to}`, transfer.id]));
  const adjacency = new Map<string, RouteLeg[]>();
  function connect(a: string, b: string, featureId: string, mode: RouteMode, requires: readonly string[]): void {
    const source = attribution.get(featureId);
    const fromNode = nodes.get(a);
    const toNode = nodes.get(b);
    if (!source || !fromNode || !toNode) throw new AtlasError('INCOMPATIBLE_VERSION', 'Unresolved published route edge');
    const options = adjacency.get(a) ?? [];
    options.push({
      featureId, from: a, to: b, mode, requires, source,
      fromLayer: fromNode.layer ?? 'surface', toLayer: toNode.layer ?? 'surface',
      transferId: transfers.get(`${featureId}:${a}:${b}`),
    });
    adjacency.set(a, options);
  }

  for (const { feature, paths } of graph.ways) for (const path of paths) {
    if (!allowed.has(path.mode) || path.direction === 'unreviewed') continue;
    for (let index = 1; index < path.nodes.length; index++) {
      const a = path.nodes[index - 1];
      const b = path.nodes[index];
      connect(a, b, feature, path.mode, path.requires ?? []);
      if (path.direction === 'both') connect(b, a, feature, path.mode, path.requires ?? []);
    }
  }

  function search(checkRequirements: boolean): RouteLeg[] | undefined {
    const pending = [from];
    const visited = new Map<string, RouteLeg | null>([[from, null]]);
    for (let index = 0; index < pending.length; index++) {
      const here = pending[index];
      if (here === to) {
        const result: RouteLeg[] = [];
        let edge = visited.get(here);
        while (edge) {
          result.push(edge);
          edge = visited.get(edge.from);
        }
        return result.reverse();
      }
      for (const edge of adjacency.get(here) ?? []) {
        if (visited.has(edge.to) || (checkRequirements && edge.requires.some(id => !prerequisites.has(id)))) continue;
        visited.set(edge.to, edge);
        pending.push(edge.to);
      }
    }
  }

  const verified = search(true);
  const candidate = verified ?? search(false);
  const required = [...new Set((candidate ?? []).flatMap(leg => leg.requires))].sort();
  return {
    status: verified ? 'verified' : candidate ? 'blocked' : 'unknown',
    edition: graph.id, from, to, coverage: 'reviewed-connections',
    legs: candidate ?? [],
    missing: required.filter(id => !prerequisites.has(id)),
    conditions: Object.fromEntries(required.flatMap(id => {
      const condition = graph.conditions?.[id];
      return condition ? [[id, { ...condition, source: graph.sources[condition.source] ?? condition.source }]] : [];
    })),
  };
}
