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
  const source = [sheet.edition, sheet.size, sheet.layers, coast, contour,
    sheet.segments.map(({ mode, points }) => [mode, points]), sheet.places.map(({ kind, cell }) => [kind, cell]),
    towns.map(({ center, buildings, paths }) => [center, paths, buildings.map(({ center, size }) => [center, size])])];
  return { sheet, profile: { coast, contour }, towns,
    hash: createHash('sha256').update(JSON.stringify(source)).digest('hex') };
}
