import { platinumReview } from './platinum-review.ts';
import { hoennReefGuides, hoennTerrainRevision } from './hoenn-terrain.ts';
import { createHash } from 'node:crypto';
import type { WorldSheetData } from '../typescript/world-sheets.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';
import { terrainProfile, type TerrainStyle } from '../typescript/terrain-style.ts';

export const bakedSheetIds = ['hgss', 'emerald', 'platinum'] as const;

export function sheetInput(
  sheets: readonly WorldSheetData[], style: TerrainStyle, buildings: readonly TownExterior[], sheetId = 'hgss',
) {
  const entry = sheets.find(item => item.id === sheetId);
  if (!entry) throw new Error('Missing world sheet: ' + sheetId);
  const { sheet } = entry;
  const { coast, contour, route } = terrainProfile(style, 'sheet:' + sheetId);
  const review = sheetId === 'platinum' ? platinumReview(sheet, style) : undefined;
  const towns = [...buildings.filter(town => town.sheetId === sheetId), ...review?.towns ?? []];
  // Emerald reefs depend on surface route clearances, including Surf and offshore ferries.
  // Preserve the legacy HGSS key until its base and close-up packs migrate together.
  const routes = sheetId === 'emerald'
    ? sheet.segments.filter(({ mode }) => ['walk', 'trail', 'bike', 'surf', 'ferry'].includes(mode))
    : sheet.segments;
  const places = sheetId === 'emerald' ? sheet.places.filter(place => place.kind !== 'route') : sheet.places;
  const source: unknown[] = [sheet.edition, sheet.size, sheet.layers, coast, contour,
    routes.map(({ feature, mode, points, offshore_only }) => sheetId === 'emerald' ? [feature, mode, points, offshore_only ?? false] : [mode, points]), places.map(({ kind, cell }) => [kind, cell]),
    towns.map(({ center, buildings, paths }) => [center, paths, buildings.map(({ center, size }) => [center, size])])];
  if (sheet.layers.some(layer => layer.terrain === 'waterfall')) source.push('waterfall-v2');
  if (sheetId === 'emerald') source.push(hoennTerrainRevision, hoennReefGuides, route);
  if (sheetId === 'platinum') source.push('coronet-v2', route, review?.bridges);
  return { sheet, profile: { coast, contour, route }, towns, review,
    hash: createHash('sha256').update(JSON.stringify(source)).digest('hex') };
}
