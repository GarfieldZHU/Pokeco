import { readFile } from 'node:fs/promises';
import { worldSheetTransform } from '../typescript/world-projection.ts';
import type { Atlas } from '../typescript/map.ts';
import type { Bounds, Point } from '../typescript/atlas-types.ts';
import type { DetailAxis, SurfacePatch } from '../typescript/surface-detail.ts';
import type { TileScene } from '../typescript/scene.ts';
import type { WorldSheetData } from '../typescript/world-sheets.ts';

type Registration = { detached: true } | { sheetId?: string; bounds: Bounds; sheetPlaces?: string[] };
const identity: DetailAxis = [[0, 0], [1, 1]];

export async function buildSurfaceDetails(directory: URL, atlas: Atlas, scenes: readonly TileScene[], sheets: readonly WorldSheetData[]): Promise<SurfacePatch[]> {
  const configured = JSON.parse(await readFile(new URL('surface-details.json', directory), 'utf8')) as Record<string, Registration>;
  const surfaceScenes = scenes.filter(scene => !scene.layer);
  const insetIds = new Set<string>();
  if (Object.keys(configured).length !== surfaceScenes.length) throw new Error('Every surface scene needs one atlas registration');
  const isInside = ([a, b, c, d]: Bounds, [width, height]: readonly [number, number]) =>
    Number.isFinite(a + b + c + d) && a >= 0 && b >= 0 && c > a && d > b && c <= width && d <= height;
  const surfaces: SurfacePatch[] = [];
  const coreBounds = sheets.map(({ sheet }) => {
    const grid = worldSheetTransform(sheet, atlas.regions);
    return [...grid.project([0, 0]), ...grid.project(sheet.size)] as Bounds;
  });
  const overlaps = (a: Bounds, b: Bounds) => a[0] < b[2] && a[2] > b[0] && a[1] < b[3] && a[3] > b[1];
  for (const scene of surfaceScenes) {
    const settings = configured[scene.id];
    if (!settings) throw new Error('Missing surface registration: ' + scene.id);
    if ('detached' in settings) {
      const child = atlas.regions.find(region => region.role === 'inset' && !region.placement
        && region.parent && scene.regions.includes(region.id) && scene.regions.includes(region.parent));
      const parent = atlas.regions.find(region => region.id === child?.parent && region.placement);
      if (settings.detached !== true || Object.keys(settings).length !== 1 || scene.regions.length !== 2 || !parent) {
        throw new Error('Detached scene needs an edition inset and its mapped parent: ' + scene.id);
      }
      continue;
    }
    if (Object.keys(settings).some(key => !['sheetId', 'bounds', 'sheetPlaces'].includes(key))) {
      throw new Error('Unsupported surface registration field: ' + scene.id);
    }
    const { sheetId, bounds } = settings;
    const sheet = sheets.find(item => item.id === sheetId)?.sheet;
    const mapped = scene.regions.every(id => atlas.regions.some(region => region.id === id && region.placement));
    if (!isInside(bounds, sheet?.size ?? atlas.logical_size) || mapped !== Boolean(sheet)
      || (sheetId !== undefined && (!sheet || sheet.edition !== scene.edition || !scene.regions.every(id => sheet.regions.includes(id))))
      || !sheet && settings.sheetPlaces !== undefined) throw new Error('Invalid surface footprint: ' + scene.id);
    if (!sheet) {
      if (scene.regions.length !== 1 || insetIds.has(scene.regions[0])
        || [...coreBounds, ...surfaces.filter(patch => patch.kind === 'inset').map(patch => patch.bounds)].some(other => overlaps(bounds, other))) {
        throw new Error('Overlapping or ambiguous inset: ' + scene.id);
      }
      insetIds.add(scene.regions[0]);
      surfaces.push({ sceneId: scene.id, kind: 'inset', bounds, x: identity, y: identity });
      continue;
    }
    const { sheetPlaces } = settings;
    if (!Array.isArray(sheetPlaces)) throw new Error('Incomplete sheet registration: ' + scene.id);
    const registered = new Set(sheetPlaces);
    if (registered.size !== sheetPlaces.length || scene.places.some(place => !registered.has(place.location))) {
      throw new Error('Incomplete sheet registration: ' + scene.id);
    }
    const grid = worldSheetTransform(sheet, atlas.regions);
    const worldBounds: Bounds = [...grid.project([bounds[0], bounds[1]]), ...grid.project([bounds[2], bounds[3]])];
    const sheetAnchors = Object.fromEntries(sheetPlaces.map(id => {
      const place = sheet.places.find(place => place.id === id);
      if (!place) throw new Error(`Unknown sheet anchor in ${scene.id}: ${id}`);
      const anchor: Point = [place.cell[0] + 0.5, place.cell[1] + 0.5];
      if (anchor[0] <= bounds[0] || anchor[0] >= bounds[2] || anchor[1] <= bounds[1] || anchor[1] >= bounds[3]) {
        throw new Error(`Sheet anchor outside ${scene.id}: ${id}`);
      }
      return [id, grid.project(anchor)];
    }));
    surfaces.push({ sceneId: scene.id, kind: 'surface', sheetId, bounds: worldBounds, x: identity, y: identity, sheetAnchors });
  }
  return surfaces;
}
