import { readFile } from 'node:fs/promises';
import { worldSheetTransform } from '../typescript/world-projection.ts';
import type { Atlas } from '../typescript/map.ts';
import type { Bounds, Point } from '../typescript/atlas-types.ts';
import type { DetailAxis, SurfacePatch } from '../typescript/surface-detail.ts';
import type { TileScene } from '../typescript/scene.ts';
import type { WorldSheetData } from '../typescript/world-sheets.ts';

type Registration = { sheetId?: string; bounds: Bounds; x?: string[]; y?: string[]; sheetPlaces?: string[] };

export async function buildSurfaceDetails(directory: URL, atlas: Atlas, scenes: readonly TileScene[], sheets: readonly WorldSheetData[]): Promise<SurfacePatch[]> {
  const configured = JSON.parse(await readFile(new URL('surface-details.json', directory), 'utf8')) as Record<string, Registration>;
  const surfaceScenes = scenes.filter(scene => !scene.layer);
  const insetIds = new Set<string>();
  if (Object.keys(configured).length !== surfaceScenes.length) throw new Error('Every surface scene needs one atlas footprint');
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
    if (!settings) throw new Error('Missing surface footprint: ' + scene.id);
    const { sheetId, bounds } = settings;
    const sheet = sheets.find(item => item.id === sheetId)?.sheet;
    const mapped = scene.regions.every(id => atlas.regions.some(region => region.id === id && region.placement));
    if (!isInside(bounds, sheet?.size ?? atlas.logical_size) || mapped !== Boolean(sheet)
      || (sheetId !== undefined && (!sheet || sheet.edition !== scene.edition || !scene.regions.every(id => sheet.regions.includes(id))))
      || !sheet && (settings.x?.length || settings.y?.length || settings.sheetPlaces)) throw new Error('Invalid surface footprint: ' + scene.id);
    if (!sheet) {
      if (scene.regions.length !== 1 || insetIds.has(scene.regions[0])
        || [...coreBounds, ...surfaces.filter(patch => patch.kind === 'inset').map(patch => patch.bounds)].some(other => overlaps(bounds, other))) {
        throw new Error('Overlapping or ambiguous inset: ' + scene.id);
      }
      insetIds.add(scene.regions[0]);
    }
    function knots(axis: 0 | 1, guides: string[] = []): DetailAxis {
      const start = bounds[axis];
      const span = bounds[axis + 2] - start;
      const points: [number, number][] = [[0, 0]];
      for (const id of guides) {
        const close = scene.places.find(place => place.location === id);
        const regional = sheet?.places.find(place => place.id === id);
        if (!close || !regional) throw new Error(`Unmatched ${scene.id} guide: ${id}`);
        points.push([(close.cell[axis] + 0.5) / scene.size[axis], (regional.cell[axis] + 0.5 - start) / span]);
      }
      points.push([1, 1]);
      if (points.some(([a, b], i) => i > 0 && (a <= points[i - 1][0] || b <= points[i - 1][1]))) {
        throw new Error('Nonmonotone registration for ' + scene.id);
      }
      return points;
    }
    const grid = sheet && worldSheetTransform(sheet, atlas.regions);
    const worldBounds: Bounds = grid ? [...grid.project([bounds[0], bounds[1]]), ...grid.project([bounds[2], bounds[3]])] : bounds;
    let sheetAnchors: Record<string, Point> | undefined;
    if (settings.sheetPlaces && grid && sheet) {
      const places = new Set(settings.sheetPlaces);
      if (settings.x || settings.y || places.size !== settings.sheetPlaces.length
        || scene.places.some(place => !places.has(place.location))) {
        throw new Error('Incomplete sheet registration: ' + scene.id);
      }
      sheetAnchors = Object.fromEntries(settings.sheetPlaces.map(id => {
        const place = sheet.places.find(place => place.id === id);
        if (!place) throw new Error(`Unknown sheet anchor in ${scene.id}: ${id}`);
        const anchor: Point = [place.cell[0] + 0.5, place.cell[1] + 0.5];
        if (anchor[0] <= bounds[0] || anchor[0] >= bounds[2] || anchor[1] <= bounds[1] || anchor[1] >= bounds[3]) {
          throw new Error(`Sheet anchor outside ${scene.id}: ${id}`);
        }
        return [id, grid.project(anchor)];
      }));
    }
    surfaces.push({ sceneId: scene.id, kind: sheet ? 'surface' : 'inset', sheetId, bounds: worldBounds,
      x: knots(0, settings.x), y: knots(1, settings.y), sheetAnchors });
  }
  return surfaces;
}
