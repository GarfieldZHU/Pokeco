import type { AtlasNames, Point } from './atlas-types.js';
import type { Mode, RegionalPlace, RegionalSheet } from './regional.js';
import type { RoofKind } from './town-buildings.js';

export type RegionalSegment = RegionalSheet['segments'][number];

export const ROUTE_MODES: readonly Mode[] = [
  'walk', 'surf', 'cave', 'rail', 'ferry', 'trail', 'bike', 'cable_car', 'portal',
];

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
