import { createHash } from 'node:crypto';
import type { WorldSheetData } from '../typescript/world-sheets.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';
import { terrainProfile, type TerrainStyle } from '../typescript/terrain-style.ts';

export const bakedSheetIds = ['hgss', 'emerald'] as const;

export function sheetInput(
  sheets: readonly WorldSheetData[], style: TerrainStyle, buildings: readonly TownExterior[], sheetId = 'hgss',
) {
  const entry = sheets.find(item => item.id === sheetId);
  if (!entry) throw new Error('Missing world sheet: ' + sheetId);
  const { sheet } = entry;
  const { coast, contour } = terrainProfile(style, 'sheet:' + sheetId);
  const towns = buildings.filter(town => town.sheetId === sheetId);
  // Emerald keeps surf, ferry and underground overlays entirely out of the paint pass.
  // Preserve the legacy HGSS key until its base and close-up packs migrate together.
  const routes = sheetId === 'emerald'
    ? sheet.segments.filter(({ mode }) => ['walk', 'trail', 'bike'].includes(mode))
    : sheet.segments;
  const places = sheetId === 'emerald' ? sheet.places.filter(place => place.kind !== 'route') : sheet.places;
  const source = [sheet.edition, sheet.size, sheet.layers, coast, contour,
    routes.map(({ mode, points }) => [mode, points]), places.map(({ kind, cell }) => [kind, cell]),
    towns.map(({ center, buildings, paths }) => [center, paths, buildings.map(({ center, size }) => [center, size])])];
  return { sheet, profile: { coast, contour }, towns,
    hash: createHash('sha256').update(JSON.stringify(source)).digest('hex') };
}
