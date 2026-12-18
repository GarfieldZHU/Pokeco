import type { AtlasNames, Point } from './atlas-types.js';
import type { Mode, RegionalPlace, RegionalSheet } from './regional.js';
import type { RoofKind, TownExterior } from './town-buildings.js';

export type RegionalSegment = RegionalSheet['segments'][number];

export const ROUTE_MODES: readonly Mode[] = [
  'walk', 'surf', 'cave', 'rail', 'ferry', 'trail', 'bike', 'cable_car', 'portal',
];

export const DEFAULT_BUILDABLE_TERRAINS: ReadonlySet<string> = new Set([
  'land', 'city', 'sand', 'foothill', 'marsh', 'basin', 'forest',
]);

export interface BuildingTypeDef {
  id: string;
  names: AtlasNames;
  defaultSize: Point;
  defaultColor: string;
  roofKind?: RoofKind;
  allowedTerrains?: readonly string[];
}

export const BUILTIN_BUILDING_TYPES: readonly BuildingTypeDef[] = [
  { id: 'house', names: { zh: '民宅', en: 'House', ja: '民家' }, defaultSize: [3, 3], defaultColor: '#aa634c', roofKind: 'house' },
  { id: 'lab', names: { zh: '研究所', en: 'Laboratory', ja: '研究所' }, defaultSize: [5, 4], defaultColor: '#327673', roofKind: 'lab' },
  { id: 'center', names: { zh: '宝可梦中心', en: 'Pokémon Center', ja: 'ポケモンセンター' }, defaultSize: [4, 3], defaultColor: '#bd5e64', roofKind: 'center' },
  { id: 'shop', names: { zh: '友好商店', en: 'Poké Mart', ja: 'フレンドリィショップ' }, defaultSize: [4, 3], defaultColor: '#496d97', roofKind: 'shop' },
  { id: 'gym', names: { zh: '道馆', en: 'Gym', ja: 'ジム' }, defaultSize: [5, 4], defaultColor: '#96775c', roofKind: 'gym' },
  { id: 'department-store', names: { zh: '百货大楼', en: 'Department Store', ja: 'デパート' }, defaultSize: [6, 5], defaultColor: '#507294', roofKind: 'shop' },
  { id: 'tower', names: { zh: '高塔', en: 'Tower', ja: '塔' }, defaultSize: [4, 4], defaultColor: '#8d6c53', roofKind: 'lab' },
  { id: 'station', names: { zh: '车站', en: 'Station', ja: '駅' }, defaultSize: [5, 3], defaultColor: '#465d78', roofKind: 'lab' },
  { id: 'gate', names: { zh: '关口', en: 'Gatehouse', ja: 'ゲート' }, defaultSize: [4, 3], defaultColor: '#7a6855', roofKind: 'gym' },
  { id: 'cave-entrance', names: { zh: '洞口', en: 'Cave Entrance', ja: '洞窟の入口' }, defaultSize: [3, 3], defaultColor: '#5c4b44', roofKind: 'gym' },
  { id: 'cemetery', names: { zh: '墓园', en: 'Cemetery', ja: '霊園' }, defaultSize: [5, 4], defaultColor: '#665b6e', roofKind: 'lab' },
  { id: 'other', names: { zh: '其他建筑', en: 'Other', ja: 'その他' }, defaultSize: [3, 3], defaultColor: '#7e7366', roofKind: 'house' },
];

export interface PlaceOverride {
  op: 'move' | 'add' | 'remove';
  id: string;
  cell?: Point;
  kind?: RegionalPlace['kind'];
  names?: AtlasNames;
}

export interface RouteOverride {
  op: 'update' | 'add' | 'remove';
  id: string;
  segmentIndex?: number;
  mode?: Mode;
  points?: readonly Point[];
}

export interface BuildingOverride {
  op: 'add' | 'move' | 'update' | 'remove';
  id: string;
  townId?: string;
  category?: string;
  names?: AtlasNames;
  center?: Point;
  size?: Point;
  roofColor?: string;
}

export interface MapOverrideV1 {
  schemaVersion: 1;
  sheetId: string;
  updatedAt?: string;
  buildingTypes?: readonly BuildingTypeDef[];
  places?: readonly PlaceOverride[];
  routes?: readonly RouteOverride[];
  buildings?: readonly BuildingOverride[];
}

export interface EditorBuilding {
  id: string;
  sheetId: string;
  townId: string;
  category: string;
  kind: RoofKind;
  names: AtlasNames;
  center: Point;
  size: Point;
  roofColor?: string;
  source: string;
  builtIn: boolean;
}

export type CellCollisionStatus = 'ok' | 'terrain' | 'building' | 'bounds';
export interface FootprintCellCheck {
  x: number;
  y: number;
  terrain: string;
  status: CellCollisionStatus;
  blocker?: string;
}
export interface PlacementCheckResult {
  valid: boolean;
  cells: FootprintCellCheck[];
  reasons: string[];
}

function pointInPolygon(polygon: readonly Point[], x: number, y: number): boolean {
  if (polygon.length < 3) return false;
  let inside = false;
  let prev = polygon[polygon.length - 1];
  for (const curr of polygon) {
    if ((prev[1] > y) !== (curr[1] > y)
      && x < prev[0] + (curr[0] - prev[0]) * (y - prev[1]) / (curr[1] - prev[1])) {
      inside = !inside;
    }
    prev = curr;
  }
  return inside;
}

export function terrainAtCell(sheet: Pick<RegionalSheet, 'size' | 'layers'>, col: number, row: number): string {
  if (col < 0 || row < 0 || col >= sheet.size[0] || row >= sheet.size[1]) return 'out_of_bounds';
  const cx = col + 0.5;
  const cy = row + 0.5;
  for (let i = sheet.layers.length - 1; i >= 0; i--) {
    if (pointInPolygon(sheet.layers[i].polygon, cx, cy)) return sheet.layers[i].terrain;
  }
  return 'ocean';
}

export function buildingFootprintCells(center: Point, size: Point): Array<[number, number]> {
  const minX = Math.floor(center[0] - size[0] / 2);
  const maxX = Math.ceil(center[0] + size[0] / 2) - 1;
  const minY = Math.floor(center[1] - size[1] / 2);
  const maxY = Math.ceil(center[1] + size[1] / 2) - 1;
  const cells: Array<[number, number]> = [];
  for (let y = minY; y <= maxY; y++) {
    for (let x = minX; x <= maxX; x++) cells.push([x, y]);
  }
  return cells;
}

export function checkBuildingPlacement(
  sheet: Pick<RegionalSheet, 'size' | 'layers'>,
  existingBuildings: readonly Pick<EditorBuilding, 'id' | 'center' | 'size'>[],
  candidate: { id?: string; center: Point; size: Point; allowedTerrains?: readonly string[] },
  options: { enabled?: boolean; ignoreId?: string } = {},
): PlacementCheckResult {
  const enabled = options.enabled ?? true;
  const allowed = candidate.allowedTerrains?.length ? new Set(candidate.allowedTerrains) : DEFAULT_BUILDABLE_TERRAINS;
  const footprint = buildingFootprintCells(candidate.center, candidate.size);
  const reasons = new Set<string>();
  const cells: FootprintCellCheck[] = [];

  for (const [x, y] of footprint) {
    const terrain = terrainAtCell(sheet, x, y);
    if (terrain === 'out_of_bounds') {
      cells.push({ x, y, terrain, status: 'bounds', blocker: 'sheet-bounds' });
      reasons.add('Out of sheet bounds');
      continue;
    }
    const overlap = existingBuildings.find(other => {
      if (other.id === options.ignoreId || other.id === candidate.id) return false;
      const [ox, oy] = other.center;
      const [ow, oh] = other.size;
      return x + 1 > ox - ow / 2 && x < ox + ow / 2 && y + 1 > oy - oh / 2 && y < oy + oh / 2;
    });
    if (overlap) {
      cells.push({ x, y, terrain, status: 'building', blocker: overlap.id });
      reasons.add(`Overlaps building ${overlap.id}`);
      continue;
    }
    if (!allowed.has(terrain)) {
      cells.push({ x, y, terrain, status: 'terrain', blocker: terrain });
      reasons.add(`Unbuildable terrain: ${terrain}`);
      continue;
    }
    cells.push({ x, y, terrain, status: 'ok' });
  }

  const valid = !enabled || cells.every(cell => cell.status === 'ok');
  return { valid, cells, reasons: [...reasons] };
}

export function extractEditorBuildings(sheetId: string, towns: readonly TownExterior[]): EditorBuilding[] {
  const result: EditorBuilding[] = [];
  for (const town of towns) {
    if (town.sheetId !== sheetId) continue;
    for (const b of town.buildings) {
      result.push({
        id: b.id,
        sheetId: town.sheetId,
        townId: town.townId,
        category: b.kind,
        kind: b.kind,
        names: { ...b.names },
        center: [town.center[0] + b.center[0], town.center[1] + b.center[1]],
        size: [b.size[0], b.size[1]],
        source: b.source,
        builtIn: true,
      });
    }
  }
  return result;
}

export function validateMapOverride(value: unknown): value is MapOverrideV1 {
  if (!value || typeof value !== 'object') return false;
  const obj = value as Record<string, unknown>;
  if (obj.schemaVersion !== 1 || typeof obj.sheetId !== 'string' || !/^[a-z0-9-]+$/.test(obj.sheetId)) return false;
  if (obj.buildingTypes !== undefined && !Array.isArray(obj.buildingTypes)) return false;
  if (obj.places !== undefined && !Array.isArray(obj.places)) return false;
  if (obj.routes !== undefined && !Array.isArray(obj.routes)) return false;
  if (obj.buildings !== undefined && !Array.isArray(obj.buildings)) return false;
  return true;
}

export function applyMapOverride(
  sheetId: string,
  sheet: RegionalSheet,
  towns: readonly TownExterior[],
  override: MapOverrideV1,
): { sheet: RegionalSheet; towns: TownExterior[]; buildings: EditorBuilding[]; buildingTypes: BuildingTypeDef[] } {
  if (override.sheetId !== sheetId) {
    throw new Error(`Override sheetId "${override.sheetId}" does not match "${sheetId}"`);
  }

  // Merge extensible building type catalog
  const typeMap = new Map<string, BuildingTypeDef>(BUILTIN_BUILDING_TYPES.map(t => [t.id, { ...t }]));
  for (const custom of override.buildingTypes ?? []) {
    if (custom?.id && custom.names?.zh && custom.names?.en) {
      typeMap.set(custom.id, { ...custom });
    }
  }
  const buildingTypes = [...typeMap.values()];

  // 1. Places (immutable copy)
  let places: RegionalPlace[] = sheet.places.map(p => ({ ...p, cell: [p.cell[0], p.cell[1]] }));
  for (const patch of override.places ?? []) {
    if (patch.op === 'remove') {
      places = places.filter(p => p.id !== patch.id);
    } else if (patch.op === 'move') {
      places = places.map(p => p.id === patch.id ? {
        ...p,
        ...(patch.cell ? { cell: [patch.cell[0], patch.cell[1]] as Point } : {}),
        ...(patch.kind ? { kind: patch.kind } : {}),
        ...(patch.names ? { name: patch.names.zh, en: patch.names.en } : {}),
      } : p);
    } else if (patch.op === 'add' && patch.cell && patch.names) {
      places = places.filter(p => p.id !== patch.id);
      places.push({
        id: patch.id,
        kind: patch.kind ?? 'landmark',
        name: patch.names.zh,
        en: patch.names.en,
        cell: [patch.cell[0], patch.cell[1]],
        url: '',
      });
    }
  }

  // 2. Routes / segments (immutable copy)
  let segments: RegionalSegment[] = sheet.segments.map(seg => ({
    ...seg,
    points: seg.points.map(([x, y]) => [x, y] as Point),
  }));
  for (const patch of override.routes ?? []) {
    const idx = patch.segmentIndex !== undefined
      ? patch.segmentIndex
      : segments.findIndex(seg => seg.feature === patch.id);
    if (patch.op === 'remove') {
      if (idx >= 0 && idx < segments.length) segments.splice(idx, 1);
    } else if (patch.op === 'update') {
      if (idx >= 0 && idx < segments.length) {
        const prev = segments[idx];
        segments[idx] = {
          ...prev,
          ...(patch.mode ? { mode: patch.mode } : {}),
          ...(patch.points?.length ? { points: patch.points.map(([x, y]) => [x, y] as Point) } : {}),
        };
      }
    } else if (patch.op === 'add' && patch.mode && patch.points && patch.points.length >= 2) {
      segments.push({
        feature: patch.id,
        mode: patch.mode,
        points: patch.points.map(([x, y]) => [x, y] as Point),
      });
    }
  }

  // 3. Buildings (immutable copy)
  const buildingMap = new Map<string, EditorBuilding>(
    extractEditorBuildings(sheetId, towns).map(b => [b.id, b]),
  );
  for (const patch of override.buildings ?? []) {
    if (patch.op === 'remove') {
      buildingMap.delete(patch.id);
    } else if (patch.op === 'move' || patch.op === 'update') {
      const prev = buildingMap.get(patch.id);
      if (!prev) continue;
      const typeDef = patch.category ? typeMap.get(patch.category) : typeMap.get(prev.category);
      buildingMap.set(patch.id, {
        ...prev,
        ...(patch.category ? { category: patch.category, kind: typeDef?.roofKind ?? prev.kind } : {}),
        ...(patch.names ? { names: { ...patch.names } } : {}),
        ...(patch.center ? { center: [patch.center[0], patch.center[1]] } : {}),
        ...(patch.size ? { size: [patch.size[0], patch.size[1]] } : {}),
        ...(patch.roofColor !== undefined ? { roofColor: patch.roofColor } : {}),
      });
    } else if (patch.op === 'add' && patch.center && patch.size && patch.names) {
      const category = patch.category ?? 'house';
      const typeDef = typeMap.get(category);
      buildingMap.set(patch.id, {
        id: patch.id,
        sheetId,
        townId: patch.townId ?? `${sheetId}/custom`,
        category,
        kind: typeDef?.roofKind ?? 'house',
        names: { ...patch.names },
        center: [patch.center[0], patch.center[1]],
        size: [patch.size[0], patch.size[1]],
        ...(patch.roofColor ? { roofColor: patch.roofColor } : {}),
        source: 'override',
        builtIn: false,
      });
    }
  }

  // Rebuild updated TownExterior array for runtime consumers without mutating input
  const buildings = [...buildingMap.values()];
  const updatedTowns: TownExterior[] = towns.map(town => {
    if (town.sheetId !== sheetId) return town;
    const townBuildings = buildings
      .filter(b => b.townId === town.townId)
      .map(b => ({
        id: b.id,
        kind: b.kind,
        center: [b.center[0] - town.center[0], b.center[1] - town.center[1]] as Point,
        size: [b.size[0], b.size[1]] as Point,
        source: b.source,
        names: { ...b.names },
      }));
    return { ...town, buildings: townBuildings };
  });

  const nextSheet: RegionalSheet = { ...sheet, places, segments };
  return { sheet: nextSheet, towns: updatedTowns, buildings, buildingTypes };
}
