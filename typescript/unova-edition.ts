import type { RendererBootstrap } from './atlas-client.js';
import type { RegionalSheet } from './regional.js';
import type { Building, TownExterior } from './town-buildings.js';
import { worldSheetTransform } from './world-projection.js';

export type UnovaEdition = 'black' | 'black-market' | 'white';
// Two coincident paths end at the same cell on Routes 14 and 15.
// Never collapse a different path solely because the endpoints match.
export function editionSheet(sheet: RegionalSheet, edition: UnovaEdition): RegionalSheet {
  const seen = new Set<string>();
  return { ...sheet, places: sheet.places.filter(p => p.id !== (edition === 'white' ? 'unova/black-city' : 'unova/white-forest')),
    segments: sheet.segments.filter(s => {
      if (s.feature !== 'unova/route-14' && s.feature !== 'unova/route-15') return true;
      const key = JSON.stringify([s.feature, s.mode, s.points, s.offshore_only]);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }) };
}

// Original schematic footprints. Building presence follows the BW location sources
// attached to the active place. No resident list or encounter rate is assumed.
export function editionBootstrap(data: RendererBootstrap, edition: UnovaEdition): RendererBootstrap {
  const townId = edition === 'white' ? 'unova/white-forest' : 'unova/black-city';
  const sheetId = 'black-white';
  const worldSheets = data.worldSheets.map(entry => entry.id === sheetId
    ? { ...entry, sheet: editionSheet(entry.sheet, edition) } : entry);
  const sheet = worldSheets.find(entry => entry.id === sheetId)?.sheet;
  const place = sheet?.places.find(p => p.id === townId);
  if (!sheet || !place) return data;
  const { project, cell } = worldSheetTransform(sheet, data.atlas.regions);
  const center = [place.cell[0]+.5, place.cell[1]+.5] as const;
  const source = place.url;
  const buildings: Building[] = [{
    id: townId + '-center', kind: 'center', source, center: [-3,-2], size: [3.6,3],
    names: {zh:'宝可梦中心',en:'Pokémon Center',ja:'ポケモンセンター'},
  }];
  if (edition === 'white') buildings.push({
    id: townId + '-mayor', kind: 'house', source, center: [3,-2], size: [3,3],
    names: {zh:'市长之家',en:"Mayor’s House",ja:'市長の家'},
  });
  if (edition === 'black-market') buildings.push({
    id: townId + '-market', kind: 'shop', source, center: [3,-2], size: [4,3],
    names: {zh:'黑色市市场',en:'Black City Market',ja:'ブラックシティのマーケット'},
  });
  const town: TownExterior = {townId, sheetId, world: project(center), center, cell,
    paths: buildings.map(b => [[b.center[0],-.5],[b.center[0],0]]), buildings};
  const others = data.townBuildings?.filter(t => t.townId !== 'unova/black-city' && t.townId !== 'unova/white-forest') ?? [];
  return { ...data, worldSheets, townBuildings: [...others, town] };
}
