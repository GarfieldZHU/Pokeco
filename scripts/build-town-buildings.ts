import { hasLandmark } from '../typescript/town-buildings.ts';
import { hasErrorCode } from './node-error.ts';
import { readFile } from 'node:fs/promises';
import type { Atlas } from '../typescript/map.ts';
import type { Point } from '../typescript/atlas-types.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';
import type { WorldSheetData } from '../typescript/world-sheets.ts';
import type { TerrainStyle } from '../typescript/terrain-style.ts';
import { worldSheetTransform } from '../typescript/world-projection.ts';
import { validateTownExterior } from './validate-town-exterior.ts';

type AuthoredTown = Omit<TownExterior, 'world' | 'cell' | 'center'>;

export async function buildTownBuildings(world: URL, atlas: Atlas, sheets: readonly WorldSheetData[], style?: TerrainStyle) {
  const source = await readFile(new URL('town-buildings.json', world), 'utf8').catch(error => {
    if (!hasErrorCode(error, 'ENOENT')) throw error;
    return '{"sources":{},"towns":[]}';
  });
  const data = JSON.parse(source) as {
    sources: Record<string, string>; towns: AuthoredTown[];
  };
  const towns: TownExterior[] = data.towns.map(town => {
    const sheet = sheets.find(item => item.id === town.sheetId)?.sheet;
    const host = sheet?.places.find(item => (item.kind === 'settlement' || item.kind === 'landmark' || item.kind === 'facility') && item.id === town.townId);
    if (!sheet || !host) throw new Error('Unmapped town exterior: ' + town.townId);
    const center: Point = [host.cell[0] + .5, host.cell[1] + .5];
    const worldGrid = worldSheetTransform(sheet, atlas.regions);
    if (Object.hasOwn(town, 'land')) throw new Error('Town exterior must use the edition coastline: ' + town.townId);
    validateTownExterior(town, center, sheet, style);
    const buildings = town.buildings.map(building => {
      const [x, y] = building.center.map((coordinate, i) => coordinate + center[i]);
      const [w, h] = building.size;
      if (x - w / 2 < 0 || y - h / 2 < 0 || x + w / 2 > sheet.size[0] || y + h / 2 > sheet.size[1]) {
        throw new Error('Building exceeds edition sheet: ' + building.id);
      }
      const feature = sheet.places.find(item => item.id === building.id);
      if (feature && (feature.cell[0] + .5 !== x || feature.cell[1] + .5 !== y)) {
        throw new Error('Building must keep its existing atlas anchor: ' + building.id);
      }
      return { ...building, ...(hasLandmark(building.id) ? { assetId: building.id } : {}), source: data.sources[building.source] };
    });
    return { ...town, buildings, center, world: worldGrid.project(center), cell: worldGrid.cell };
  });
  const registered = new Map(towns.map(town => [town.sheetId + '/' + town.townId, town.buildings.length]));
  const coverage = sheets.flatMap(({ id, sheet }) => sheet.places.filter(place => place.kind === 'settlement').map(place => ({
    sheetId: id, townId: place.id, mappedExteriors: registered.get(id + '/' + place.id) ?? 0,
  })));
  return { towns, coverage };
}
