import { platinumReview } from './platinum-review.ts';
import { hoennReefGuides, hoennTerrainRevision } from './hoenn-terrain.ts';
import { createHash } from 'node:crypto';
import type { WorldSheetData } from '../typescript/world-sheets.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';
import { terrainProfile, type TerrainStyle } from '../typescript/terrain-style.ts';

// Keep unpublished artwork separate from the immutable restore/check tree.
export const terrainRoot = new URL(process.env.POKECO_TERRAIN_STAGE === '1'
  ? '../target/terrain-stage/' : '../data/terrain/', import.meta.url);

// Unpublished pyramids must never become dependencies of a v18 release build.
export const previewUnova = process.env.POKECO_TERRAIN_STAGE === '1' && process.env.POKECO_UNOVA_PREVIEW === '1';
export const bakedSheetIds = ['hgss', 'emerald', 'platinum', ...(previewUnova ? ['black-white'] : [])];

export function sheetInput(
  sheets: readonly WorldSheetData[], style: TerrainStyle, buildings: readonly TownExterior[], sheetId = 'hgss',
) {
  const entry = sheets.find(item => item.id === sheetId);
  if (!entry) throw new Error('Missing world sheet: ' + sheetId);
  const { sheet } = entry;
  const { coast, contour, route } = terrainProfile(style, 'sheet:' + sheetId);
  const towns = buildings.filter(town => town.sheetId === sheetId);
  const review = sheetId === 'platinum' ? platinumReview(sheet, style, towns) : undefined;
  // Emerald reefs depend on surface route clearances, including Surf and offshore ferries.
  // Preserve the legacy HGSS key until its base and close-up packs migrate together.
  const routes = sheetId === 'emerald'
    ? sheet.segments.filter(({ mode }) => ['walk', 'trail', 'bike', 'surf', 'ferry'].includes(mode))
    : sheet.segments;
  const places = sheetId === 'emerald' ? sheet.places.filter(place => place.kind !== 'route') : sheet.places;
  const source: unknown[] = [sheet.edition, sheet.size, sheet.layers, coast, contour,
    routes.map(({ feature, mode, points, offshore_only }) => sheetId === 'emerald' ? [feature, mode, points, offshore_only ?? false] : [mode, points]), places.map(({ kind, cell }) => [kind, cell]),
    towns.map(({ center, buildings, paths }) => [center, paths, buildings.map(({ center, size }) => [center, size])])];
  if (sheet.layers.some(layer => layer.terrain === 'waterfall')) source.push('waterfall-v3');
  if (sheetId === 'hgss') source.push('coastal-audit-v4');
  if (sheetId === 'emerald') source.push(hoennTerrainRevision, hoennReefGuides, route);
  if (sheetId === 'black-white') source.push('unova-estuaries-v2', route);
  if (sheetId === 'platinum') source.push('coronet-v4', route, review?.bridges);
  return { sheet, profile: { coast, contour, route }, towns, review,
    hash: createHash('sha256').update(JSON.stringify(source)).digest('hex') };
}
