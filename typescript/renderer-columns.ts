import type { RendererBootstrap } from './atlas-client.js';
import type { Point } from './atlas-types.js';

// Regional geometry uses integer cells. Reset at every ring and segment so
// decoding remains independent of sheet order. No quantization is permitted.
function deltas(points: readonly Point[]) {
  return points.map(([x,y],i): Point => {
    if (!Number.isSafeInteger(x) || !Number.isSafeInteger(y)) throw Error('Expected integer regional geometry');
    return i ? [x-points[i-1][0],y-points[i-1][1]] : [x,y];
  });
}

function absolute(points: readonly Point[]) {
  let x = 0, y = 0;
  return points.map(([dx,dy]): Point => [x += dx, y += dy]);
}

// A null group is absent, an empty group is present. Null cells encode
// omitted properties. Fail the build if a schema starts using real nulls.
function columns<T extends object>(groups: (readonly T[] | undefined)[]) {
  const lengths = groups.map(group => group?.length ?? null);
  const rows = groups.flatMap(group => group ?? []);
  const keys = [...new Set(rows.flatMap(row => Object.keys(row)))] as (keyof T)[];
  const values = keys.map(key => rows.map(row => {
    if (row[key] === null) throw new Error('Renderer field cannot be null');
    return row[key] ?? null;
  }));
  return { lengths, keys, values };
}

function records<T extends object>({lengths, keys, values}: ReturnType<typeof columns<T>>) {
  const size = lengths.reduce<number>((n, length) => n + (length ?? 0), 0);
  if (keys.length !== values.length || values.some(column => column.length !== size))
    throw new Error('Renderer fields have different row counts');
  let offset = 0;
  return lengths.map(length => length === null ? undefined : Array.from({length}, () => {
    const row = {} as T;
    for (let k = 0; k < keys.length; k++) {
      const value = values[k][offset];
      if (value !== null) Object.defineProperty(row, keys[k], {value, enumerable: true, writable: true, configurable: true});
    }
    offset++;
    return row;
  }));
}

// The compact wire format belongs to the versioned demo. The public API still
// receives the full bootstrap. World transfers mirror registered sheet entries.
export function packRenderer({views, scenes, worldSheets, townBuildings, ...base}: RendererBootstrap) {
  const definitions = new Map<string, number>();
  const viewLayers = views.map(view => (view.layers ?? []).map(layer => {
    const key = JSON.stringify(layer);
    if (!definitions.has(key)) definitions.set(key, definitions.size);
    return definitions.get(key)!;
  }));
  const layerTable = [...definitions.keys()].map(key => JSON.parse(key) as NonNullable<typeof views[number]['layers']>[number]);
  return {
    ...base,
    scenes: scenes.map(({layers, routes, ...scene}) => scene),
    sceneLayers: columns(scenes.map(s => s.layers)),
    sceneRoutes: columns(scenes.map(s => s.routes)),
    townBuildings: columns([townBuildings]),
    views: views.map(({layers, transfers, ...view}) => view),
    viewLayers, layerTable,
    transfers: columns(views.map(v => v.view.kind === 'world' ? undefined : v.transfers)),
    worldSheets: worldSheets.map(({sheet: {places, segments, layers, ...sheet}, ...item}) => ({...item, sheet})),
    places: columns(worldSheets.map(v => v.sheet.places)),
    segments: columns(worldSheets.map(v => v.sheet.segments.map(s => ({...s, points:deltas(s.points)})))),
    layers: columns(worldSheets.map(v => v.sheet.layers.map(l => ({...l, polygon:deltas(l.polygon)})))),
  };
}

export function unpackRenderer(data: ReturnType<typeof packRenderer>): RendererBootstrap {
  const { views, viewLayers, layerTable, transfers: links, worldSheets, places: points, segments: paths,
    layers, scenes, sceneLayers, sceneRoutes, townBuildings, ...base } = data;
  const transfers = records(links), places = records(points), segments = records(paths);
  if (!layers?.lengths || viewLayers.length !== views.length || transfers.length !== views.length ||
      [places, segments, layers.lengths].some(column => column.length !== worldSheets.length) ||
      [sceneLayers, sceneRoutes].some(c => c.lengths.length !== scenes.length) || townBuildings.lengths.length !== 1) {
    throw new Error('Renderer columns have different row counts');
  }
  const terrain = records(layers), floors = records(sceneLayers), routes = records(sceneRoutes);
  const world = views.findIndex(v => v.view.kind === 'world');
  if (world >= 0) transfers[world] = views.flatMap(({view, surfaceDetail}, i) => {
    if (!(view.kind === 'region' && worldSheets.some(s => s.id === view.sheetId)) && surfaceDetail?.kind !== 'inset') return [];
    return (transfers[i] ?? []).map(t => ({...t, from: {...t.from, view: {kind:'world' as const}}}));
  });
  return {
    ...base,
    townBuildings: records(townBuildings)[0],
    scenes: scenes.map((s,i) => ({...s, layers: floors[i]!, routes: routes[i]!})),
    views: views.map((view, i) => ({ ...view, layers: viewLayers[i].map(id => {
      if (!layerTable[id]) throw Error('Unknown renderer layer');
      return structuredClone(layerTable[id]);
    }), ...(transfers[i] && {transfers: transfers[i]}) })),
    worldSheets: worldSheets.map((item, i) => ({
      ...item, sheet: {...item.sheet, places: places[i]!, segments: segments[i]!.map(s => ({...s, points:absolute(s.points)})),
        layers: terrain[i]!.map(l => ({...l, polygon:absolute(l.polygon)}))},
    })),
  };
}
