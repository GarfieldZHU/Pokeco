import { createHash } from 'node:crypto';
import type { WorldSheetData } from '../typescript/world-sheets.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';
import { terrainProfile, type TerrainStyle } from '../typescript/terrain-style.ts';

export function sheetInput(sheets: readonly WorldSheetData[], style: TerrainStyle, buildings: readonly TownExterior[]) {
  const { sheet } = sheets.find(item => item.id === 'hgss')!;
  const { coast, contour } = terrainProfile(style, 'sheet:hgss');
  const towns = buildings.filter(town => town.sheetId === 'hgss');
  const source = [sheet.edition, sheet.size, sheet.layers, coast, contour,
    sheet.segments.map(({ mode, points }) => [mode, points]), sheet.places.map(({ kind, cell }) => [kind, cell]),
    towns.map(({ center, buildings, paths }) => [center, paths, buildings.map(({ center, size }) => [center, size])])];
  return { sheet, profile: { coast, contour }, towns,
    hash: createHash('sha256').update(JSON.stringify(source)).digest('hex') };
}
