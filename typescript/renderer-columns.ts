import type { RendererBootstrap } from './atlas-client.js';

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

// Keep related records within gzip's 32 KiB window. No coordinate rounding
// or ID substitution. Only the demo and its pinned data use this wire format.
export function packRenderer({views, worldSheets, ...base}: RendererBootstrap) {
  return {
    ...base,
    views: views.map(({layers, transfers, ...view}) => view),
    viewLayers: views.map(v => v.layers),
    transfers: columns(views.map(v => v.transfers)),
    worldSheets: worldSheets.map(({sheet: {places, segments, layers, ...sheet}, ...item}) => ({...item, sheet})),
    places: columns(worldSheets.map(v => v.sheet.places)),
    segments: columns(worldSheets.map(v => v.sheet.segments)),
    layers: worldSheets.map(v => v.sheet.layers),
  };
}

export function unpackRenderer(data: ReturnType<typeof packRenderer>): RendererBootstrap {
  const { views, viewLayers, transfers: links, worldSheets, places: points, segments: paths, layers, ...base } = data;
  const transfers = records(links), places = records(points), segments = records(paths);
  if (viewLayers.length !== views.length || transfers.length !== views.length ||
      [places, segments, layers].some(column => column.length !== worldSheets.length)) {
    throw new Error('Renderer columns have different row counts');
  }
  return {
    ...base,
    views: views.map((view, i) => ({ ...view, layers: viewLayers[i], ...(transfers[i] && {transfers: transfers[i]}) })),
    worldSheets: worldSheets.map((item, i) => ({
      ...item, sheet: {...item.sheet, places: places[i]!, segments: segments[i]!, layers: layers[i]},
    })),
  };
}
