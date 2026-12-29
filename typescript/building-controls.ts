import type { AtlasNames, BuildingCategory, BuildingCategoryId, BuildingChange, BuildingKey, Exterior, ExteriorStyle, FeatureRef, Point } from './atlas-types.js';
import type { RoofKind, TownExterior } from './town-buildings.js';

export const BUILDING_CATEGORIES: readonly { id: BuildingCategoryId; names: AtlasNames }[] = [
  { id: 'house', names: { zh: '民宅', en: 'House', ja: '民家' } },
  { id: 'lab', names: { zh: '研究所', en: 'Laboratory', ja: '研究所' } },
  { id: 'center', names: { zh: '宝可梦中心', en: 'Pokémon Center', ja: 'ポケモンセンター' } },
  { id: 'shop', names: { zh: '商店', en: 'Shop', ja: 'ショップ' } },
  { id: 'gym', names: { zh: '道馆', en: 'Gym', ja: 'ジム' } },
  { id: 'department-store', names: { zh: '百货大楼', en: 'Department store', ja: 'デパート' } },
  { id: 'tower', names: { zh: '高塔', en: 'Tower', ja: '塔' } },
  { id: 'cemetery', names: { zh: '墓园', en: 'Cemetery', ja: '霊園' } },
  { id: 'gate', names: { zh: '关口', en: 'Gatehouse', ja: 'ゲート' } },
  { id: 'station', names: { zh: '车站', en: 'Station', ja: '駅' } },
  { id: 'cave-entrance', names: { zh: '洞口', en: 'Cave exterior', ja: '洞窟の入口' } },
  { id: 'other', names: { zh: '其他建筑', en: 'Other', ja: 'その他' } },
];

const CATEGORY_SET = new Set<string>(BUILDING_CATEGORIES.map(item => item.id));
const ASSET_SET = new Set<string>(['lab', 'house', 'center', 'shop', 'gym', 'cave-entrance']);
const HEX_COLOR = /^#[0-9a-fA-F]{6}$/;
const NAMESPACE_ID = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const FEATURE_ID = /^[a-z0-9][a-z0-9/_-]{0,127}$/;

function keyString(key: BuildingKey): string {
  return `${key.sheetId}\0${key.ref.namespace}\0${key.ref.id}`;
}

function validPoint(point: unknown): point is Point {
  return Array.isArray(point) && point.length === 2 && Number.isFinite(point[0]) && Number.isFinite(point[1]);
}

function validNames(names: unknown): names is AtlasNames {
  if (!names || typeof names !== 'object') return false;
  const record = names as Record<string, unknown>;
  return typeof record.zh === 'string' && record.zh.trim().length > 0
    && typeof record.en === 'string' && record.en.trim().length > 0
    && (record.ja === undefined || (typeof record.ja === 'string' && record.ja.trim().length > 0));
}

function validStyle(style: unknown, assets: ReadonlySet<string>): style is ExteriorStyle {
  if (!style || typeof style !== 'object') return false;
  const record = style as Record<string, unknown>;
  const lights = record.lights;
  if (lights != null && (!Array.isArray(lights) || lights.length > 8 ||
      Array.from(lights).some(light => !light || !Array.isArray(light.at) || light.at.length !== 2 ||
        ![light.at[0],light.at[1]].every(n => Number.isFinite(n) && n >= 0 && n <= 1) ||
        (light.kind !== undefined && !['warm','lighthouse','portal'].includes(light.kind)) ||
        (light.radius !== undefined && !(Number.isFinite(light.radius) && light.radius > 0 && light.radius <= 1))))) return false;
  if (record.assetId !== undefined && (typeof record.assetId !== 'string' || !assets.has(record.assetId))) return false;
  if (record.roofColor !== undefined && (typeof record.roofColor !== 'string' || !HEX_COLOR.test(record.roofColor))) return false;
  return true;
}

function validKey(key: unknown): key is BuildingKey {
  if (!key || typeof key !== 'object') return false;
  const record = key as Record<string, unknown>;
  if (typeof record.sheetId !== 'string' || !record.sheetId) return false;
  const ref = record.ref as Record<string, unknown> | undefined;
  return Boolean(ref && typeof ref.namespace === 'string' && NAMESPACE_ID.test(ref.namespace)
    && typeof ref.id === 'string' && FEATURE_ID.test(ref.id));
}

function cloneExterior(item: Exterior): Exterior {
  return {
    sheetId: item.sheetId,
    ref: { ...item.ref },
    category: item.category,
    names: { ...item.names },
    center: [item.center[0], item.center[1]],
    size: [item.size[0], item.size[1]],
    entrances: item.entrances.map(([x, y]) => [x, y] as const),
    ...(item.style ? { style: item.style.lights ? structuredClone(item.style) : { ...item.style } } : {}),
    visible: item.visible ?? true,
  };
}

function builtInCategory(id: string, kind: RoofKind): BuildingCategoryId {
  if (id === 'kanto/soul-house' || id === 'kanto/pokemon-tower') return 'cemetery';
  if (id === 'hoenn/sky-pillar-exterior' || id.includes('lighthouse')) return 'tower';
  if (id.includes('tower')) return 'tower';
  if (id.includes('department') || id === 'sinnoh/veilstone-store') return 'department-store';
  if (id.includes('station')) return 'station';
  if (id.includes('gate')) return 'gate';
  if (kind === 'lab' && !id.endsWith('-lab')) return 'other';
  return kind;
}

export class BuildingRegistry {
  private readonly assets = new Set([...ASSET_SET, 'kanto/pokemon-tower']);
  private readonly sheetBounds: ReadonlyMap<string, Point>;
  private readonly invalidError: (message: string) => Error;
  private readonly builtIns = new Map<string, Exterior>();
  private readonly overrides = new Map<string, Exterior>();
  private readonly additions = new Map<string, Exterior>();
  private readonly hiddenCategoriesByView = new Map<string, Set<BuildingCategoryId>>();

  constructor(
    sheets: readonly { id: string; size: Point }[],
    towns: readonly TownExterior[],
    invalidError: (message: string) => Error = message => new Error(message),
  ) {
    this.sheetBounds = new Map(sheets.map(sheet => [sheet.id, sheet.size]));
    this.invalidError = invalidError;
    for (const town of towns) {
      for (const building of town.buildings) {
        if (building.assetId) this.assets.add(building.assetId);
        const record: Exterior = {
          sheetId: town.sheetId,
          ref: { namespace: 'pokeco', id: building.id },
          category: builtInCategory(building.id, building.kind),
          names: { ...building.names },
          center: [town.center[0] + building.center[0], town.center[1] + building.center[1]],
          size: [building.size[0], building.size[1]],
          entrances: [[0, building.size[1] / 2]],
          style: { assetId: building.assetId ?? building.kind, ...(building.roofColor ? { roofColor: building.roofColor } : {}) },
          visible: true,
        };
        this.builtIns.set(keyString(record), record);
      }
    }
  }

  listCategories(view: string): readonly BuildingCategory[] {
    const hidden = this.hiddenCategoriesByView.get(view);
    return BUILDING_CATEGORIES.map(item => ({
      id: item.id,
      names: { ...item.names },
      visible: !hidden?.has(item.id),
    }));
  }

  setCategoryVisibility(view: string, id: BuildingCategoryId, visible: boolean): boolean {
    if (!CATEGORY_SET.has(id) || typeof visible !== 'boolean') {
      throw this.invalidError(`Invalid building category visibility: ${String(id)}`);
    }
    const hidden = this.hiddenCategoriesByView.get(view) ?? new Set<BuildingCategoryId>();
    const wasVisible = !hidden.has(id);
    if (wasVisible === visible) return false;
    if (visible) hidden.delete(id);
    else hidden.add(id);
    if (hidden.size) this.hiddenCategoriesByView.set(view, hidden);
    else this.hiddenCategoriesByView.delete(view);
    return true;
  }

  isCategoryVisible(view: string, id: BuildingCategoryId): boolean {
    return !this.hiddenCategoriesByView.get(view)?.has(id);
  }

  listBuildings(sheetId: string): readonly Exterior[] {
    if (typeof sheetId !== 'string' || !this.sheetBounds.has(sheetId)) {
      throw this.invalidError(`Unknown regional sheet: ${String(sheetId)}`);
    }
    const items: Exterior[] = [];
    for (const [key, base] of this.builtIns) {
      if (base.sheetId !== sheetId) continue;
      items.push(cloneExterior(this.overrides.get(key) ?? base));
    }
    for (const added of this.additions.values()) {
      if (added.sheetId === sheetId) items.push(cloneExterior(added));
    }
    return items;
  }

  visibleBuildings(sheetId: string, view: string): readonly Exterior[] {
    if (!this.sheetBounds.has(sheetId)) return [];
    return this.listBuildings(sheetId).filter(item => item.visible !== false && this.isCategoryVisible(view, item.category));
  }

  isBuildingVisible(ref: FeatureRef, view: string, sheetIds?: readonly string[]): boolean {
    for (const [key, base] of this.builtIns) {
      if (base.ref.namespace !== ref.namespace || base.ref.id !== ref.id) continue;
      if (sheetIds && !sheetIds.includes(base.sheetId)) continue;
      const effective = this.overrides.get(key) ?? base;
      if (effective.visible !== false && this.isCategoryVisible(view, effective.category)) return true;
    }
    for (const added of this.additions.values()) {
      if (added.ref.namespace !== ref.namespace || added.ref.id !== ref.id) continue;
      if (sheetIds && !sheetIds.includes(added.sheetId)) continue;
      if (added.visible !== false && this.isCategoryVisible(view, added.category)) return true;
    }
    return false;
  }

  hasBuilding(ref: FeatureRef): boolean {
    for (const base of this.builtIns.values()) {
      if (base.ref.namespace === ref.namespace && base.ref.id === ref.id) return true;
    }
    for (const added of this.additions.values()) {
      if (added.ref.namespace === ref.namespace && added.ref.id === ref.id) return true;
    }
    return false;
  }

  private validateExterior(item: Exterior): void {
    const bounds = this.sheetBounds.get(item.sheetId);
    if (!bounds) throw this.invalidError(`Unknown sheetId: ${item.sheetId}`);
    if (!CATEGORY_SET.has(item.category)) throw this.invalidError(`Unknown building category: ${item.category}`);
    if (!validNames(item.names)) throw this.invalidError('Building requires non-empty localized names');
    if (!validPoint(item.center) || !validPoint(item.size)) throw this.invalidError('Invalid building coordinates or size');
    const [w, h] = item.size;
    if (w <= 0 || h <= 0 || w > 32 || h > 32) throw this.invalidError('Invalid building dimensions');
    const [cx, cy] = item.center;
    if (cx - w / 2 < 0 || cy - h / 2 < 0 || cx + w / 2 > bounds[0] || cy + h / 2 > bounds[1]) {
      throw this.invalidError('Building footprint lies outside sheet bounds');
    }
    if (!Array.isArray(item.entrances) || item.entrances.some(entry => !validPoint(entry))) {
      throw this.invalidError('Invalid building entrances');
    }
    if (item.style !== undefined && !validStyle(item.style, this.assets)) {
      throw this.invalidError('Invalid building style');
    }
    if (item.visible !== undefined && typeof item.visible !== 'boolean') {
      throw this.invalidError('Invalid building visibility flag');
    }
  }

  updateBuildings(changes: readonly BuildingChange[]): readonly string[] {
    if (!Array.isArray(changes)) throw this.invalidError('Building changes must be an array');
    const nextOverrides = new Map(this.overrides);
    const nextAdditions = new Map(this.additions);
    const seen = new Set<string>();
    const touchedSheets = new Set<string>();

    for (const change of changes) {
      if (!change || typeof change !== 'object') throw this.invalidError('Invalid building change');
      if (change.op === 'add') {
        const building = change.building;
        if (!building || !validKey({ sheetId: building.sheetId, ref: building.ref })) {
          throw this.invalidError('Invalid building record');
        }
        if (building.ref.namespace === 'pokeco') {
          throw this.invalidError('Host building additions cannot use the pokeco namespace');
        }
        const key = keyString(building);
        if (seen.has(key) || this.builtIns.has(key) || nextAdditions.has(key)) {
          throw this.invalidError(`Duplicate building key: ${building.ref.namespace}:${building.ref.id}`);
        }
        const record = cloneExterior({ ...building, visible: building.visible ?? true });
        this.validateExterior(record);
        seen.add(key);
        nextAdditions.set(key, record);
        touchedSheets.add(record.sheetId);
      } else if (change.op === 'patch') {
        if (!validKey(change.key) || !change.changes || typeof change.changes !== 'object') {
          throw this.invalidError('Invalid building patch');
        }
        const key = keyString(change.key);
        if (seen.has(key)) throw this.invalidError(`Duplicate building key in batch: ${change.key.ref.id}`);
        const isBuiltIn = this.builtIns.has(key);
        const current = isBuiltIn ? (nextOverrides.get(key) ?? this.builtIns.get(key)!) : nextAdditions.get(key);
        if (!current) throw this.invalidError(`Unknown building target: ${change.key.ref.namespace}:${change.key.ref.id}`);
        const patch = change.changes;
        const mergedStyle = patch.style !== undefined
          ? { ...(current.style ?? {}), ...patch.style }
          : current.style;
        if (mergedStyle && !validStyle(mergedStyle, this.assets)) throw this.invalidError('Invalid building style');
        const merged: Exterior = cloneExterior({
          ...current,
          ...(patch.category !== undefined ? { category: patch.category } : {}),
          ...(patch.names !== undefined ? { names: patch.names } : {}),
          ...(patch.center !== undefined ? { center: patch.center } : {}),
          ...(patch.size !== undefined ? { size: patch.size } : {}),
          ...(patch.entrances !== undefined ? { entrances: patch.entrances } : {}),
          ...(mergedStyle !== undefined ? { style: mergedStyle } : {}),
          ...(patch.visible !== undefined ? { visible: patch.visible } : {}),
        });
        this.validateExterior(merged);
        seen.add(key);
        if (isBuiltIn) nextOverrides.set(key, merged);
        else nextAdditions.set(key, merged);
        touchedSheets.add(merged.sheetId);
      } else if (change.op === 'remove') {
        if (!validKey(change.key)) throw this.invalidError('Invalid building key');
        const key = keyString(change.key);
        if (seen.has(key)) throw this.invalidError(`Duplicate building key in batch: ${change.key.ref.id}`);
        if (this.builtIns.has(key) || !nextAdditions.has(key)) {
          throw this.invalidError('Only host-added buildings can be removed');
        }
        seen.add(key);
        nextAdditions.delete(key);
        touchedSheets.add(change.key.sheetId);
      } else if (change.op === 'reset') {
        if (!validKey(change.key)) throw this.invalidError('Invalid building key');
        const key = keyString(change.key);
        if (seen.has(key)) throw this.invalidError(`Duplicate building key in batch: ${change.key.ref.id}`);
        if (!this.builtIns.has(key)) throw this.invalidError('Only built-in buildings can be reset');
        seen.add(key);
        if (nextOverrides.delete(key)) touchedSheets.add(change.key.sheetId);
      } else {
        throw this.invalidError('Unsupported building operation');
      }
    }

    this.overrides.clear();
    for (const [k, v] of nextOverrides) this.overrides.set(k, v);
    this.additions.clear();
    for (const [k, v] of nextAdditions) this.additions.set(k, v);
    return [...touchedSheets];
  }
}
