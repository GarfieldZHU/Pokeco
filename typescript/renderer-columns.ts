import type { RendererBootstrap } from './atlas-client.js';

// Keep related records within gzip's 32 KiB window. No coordinate rounding
// or ID substitution. Only the demo and its pinned data use this wire format.
export function packRenderer({views, worldSheets, ...base}: RendererBootstrap) {
  return {
    ...base,
    views: views.map(({layers, transfers, ...view}) => view),
    viewLayers: views.map(v => v.layers),
    transfers: views.map(v => v.transfers),
    worldSheets: worldSheets.map(({sheet: {places, segments, layers, ...sheet}, ...item}) => ({...item, sheet})),
    places: worldSheets.map(v => v.sheet.places),
    segments: worldSheets.map(v => v.sheet.segments),
    layers: worldSheets.map(v => v.sheet.layers),
  };
}

export function unpackRenderer(data: ReturnType<typeof packRenderer>): RendererBootstrap {
  const { views, viewLayers, transfers, worldSheets, places, segments, layers, ...base } = data;
  if (viewLayers.length !== views.length || transfers.length !== views.length ||
      [places, segments, layers].some(column => column.length !== worldSheets.length)) {
    throw new Error('Renderer columns have different row counts');
  }
  return {
    ...base,
    views: views.map((view, i) => ({ ...view, layers: viewLayers[i], ...(transfers[i] && {transfers: transfers[i]}) })),
    worldSheets: worldSheets.map((item, i) => ({
      ...item, sheet: {...item.sheet, places: places[i], segments: segments[i], layers: layers[i]},
    })),
  };
}
