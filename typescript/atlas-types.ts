import type { TimeMode, TimeState } from './time-of-day.js';
import type { TerrainEffectsOptions } from './terrain-effects.js';
export type Point = readonly [x: number, y: number];
export type Bounds = readonly [minX: number, minY: number, maxX: number, maxY: number];
export type ViewRef =
  | { kind: 'world' }
  | { kind: 'region'; sheetId: string }
  | { kind: 'scene'; sceneId: string };

export type AtlasLocale = 'zh' | 'en' | 'ja';
export type AtlasLocaleInput = AtlasLocale | 'zh-CN';
export type AtlasNames = Readonly<{ en: string; zh: string; ja?: string }>;
export type AtlasLocaleOptions = Readonly<{
  locale?: AtlasLocaleInput;
  viewLocales?: Readonly<Record<string, AtlasLocaleInput>>;
  layerLocales?: Readonly<Record<string, AtlasLocaleInput>>;
}>;

export type FeatureRef = { namespace: string; id: string };
export type Camera = { center: Point; scale: number };
export type FeaturePlacement = { view: ViewRef; anchor: Point; bounds?: Bounds; layers?: readonly string[] };
export type SurfaceDetail = { kind: 'surface' | 'inset'; bounds: Bounds; sheetId?: string };
export type SurfaceCoordinates = { kind: 'world'; sheetId: string; origin: Point; cell: number };
export type AtlasFeature = {
  ref: FeatureRef;
  names: AtlasNames;
  kind: string;
  sources: readonly string[];
  coverage: string;
  placements: readonly FeaturePlacement[];
};

export type ViewMetadata = {
  view: ViewRef;
  names: AtlasNames;
  bounds: Bounds;
  regions: readonly string[];
  edition?: string;
  coverage: string;
  layer?: 'underwater' | 'underground' | 'crater' | 'otherworld';
  coordinates?: SurfaceCoordinates;
  surfaceDetail?: SurfaceDetail;
  layers?: readonly AtlasLayer[];
  transfers?: readonly AtlasTransfer[];
};

export type AtlasLayer = { id: string; parent?: string; visible?: boolean; names: AtlasNames };
export type AtlasTransfer = {
  id: string;
  names?: AtlasNames;
  reverseId?: string;
  from: { view: ViewRef; feature: FeatureRef };
  to: { view: ViewRef; feature: FeatureRef };
  mode: string;
  requires: readonly string[];
  source: string;
};
export type SpatialQuery = RequestOptions & {
  view: ViewRef; bounds: Bounds; kinds?: readonly string[]; layerIds?: readonly string[]; limit?: number;
};
export type SpatialResult = { items: AtlasFeature[]; coverage: string; truncated: boolean };
export type OverlayPatch = { upsert?: readonly OverlayFeature[]; remove?: readonly string[] };

export interface AtlasManifestV1 {
  apiVersion: string;
  schemaVersion: number;
  geometryAbi: number;
  releaseId: string;
  assetBase: string;
  entry: string;
  types: string;
  wasm: string;
  catalog: string;
  views: string;
  data?: string;
  capabilities: readonly string[];
}

export type AtlasErrorCode =
  | 'INVALID_ARGUMENT' | 'NOT_FOUND' | 'NOT_MAPPED' | 'UNSUPPORTED'
  | 'INCOMPATIBLE_VERSION' | 'ASSET_UNAVAILABLE' | 'ABORTED' | 'DISPOSED';

export class AtlasError extends Error {
  readonly code: AtlasErrorCode;

  constructor(code: AtlasErrorCode, message: string, options?: ErrorOptions) {
    super(message, options);
    this.code = code;
    this.name = 'AtlasError';
  }
}

export type RequestOptions = { signal?: AbortSignal };

export type OverlayGeometry =
  | { type: 'Point'; coordinates: Point }
  | { type: 'LineString' | 'Polygon'; coordinates: readonly Point[] };
export type OverlayFeature = {
  id: string;
  geometry: OverlayGeometry;
  label?: string;
  labels?: AtlasNames;
  style?: { color?: string; strokeWidth?: number; markerSize?: number; alpha?: number };
  interactive?: boolean;
  properties?: Readonly<Record<string, JsonValue>>;
};
type JsonValue = string | number | boolean | null | readonly JsonValue[] | { readonly [key: string]: JsonValue };
export type Overlay = { id: string; view: ViewRef; order?: number; features: readonly OverlayFeature[] };

export type BuildingCategoryId =
  | 'house' | 'lab' | 'center' | 'shop' | 'gym'
  | 'department-store' | 'tower' | 'cemetery'
  | 'gate' | 'station' | 'cave-entrance' | 'other';
export type BuildingCategory = { id: BuildingCategoryId; names: AtlasNames; visible: boolean };
export type BuildingKey = { sheetId: string; ref: FeatureRef };
export type ExteriorLight = {
  /** Fractions of the fitted facade, measured from its upper left. */
  at: Point;
  /** Radius as a fraction of the shorter facade side. */
  radius?: number;
  kind?: 'warm' | 'lighthouse' | 'portal';
};
export type ExteriorStyle = { assetId?: string; roofColor?: string; lights?: readonly ExteriorLight[] | null };
export type Exterior = BuildingKey & {
  category: BuildingCategoryId;
  names: AtlasNames;
  center: Point;
  size: Point;
  entrances: readonly Point[];
  style?: ExteriorStyle;
  visible?: boolean;
};
export type BuildingChange =
  | { op: 'patch'; key: BuildingKey; changes: Partial<Omit<Exterior, keyof BuildingKey>> }
  | { op: 'add'; building: Exterior }
  | { op: 'remove' | 'reset'; key: BuildingKey };

export type EventSource = 'pointer' | 'keyboard' | 'api';
export type AtlasEventPayloads = {
  localechange: { locale: AtlasLocaleOptions };
  timechange: TimeState & { previousResolved: TimeState['resolved'] };
  viewchange: { previousView: ViewRef };
  camerachange: { camera: Camera };
  cameraidle: { camera: Camera };
  selectionchange: { selection: FeatureRef | null; previousSelection: FeatureRef | null };
  layerchange: { layerId: string; visible: boolean };
  buildingchange: { sheetIds: readonly string[]; categoryId?: BuildingCategoryId };
  featureactivate: { feature: FeatureRef; point?: Point };
  error: { code: AtlasErrorCode; message: string; recoverable: boolean };
};

export type AtlasEvent<K extends keyof AtlasEventPayloads> = {
  type: K;
  sequence: number;
  view: ViewRef;
  source: EventSource;
  payload: AtlasEventPayloads[K];
};

export type AtlasState = { view: ViewRef; camera: Camera; selection: FeatureRef | null };
export interface AtlasController {
  getState(): AtlasState;
  getTimeOfDay(): TimeState;
  setTimeOfDay(mode: TimeMode, enabled?: boolean): void;
  setLightingEnabled(enabled: boolean): void;
  getTerrainEffects(): TerrainEffectsOptions;
  setRoadStyle(style: import('./road-model.js').RoadStyle): Promise<void>;
  setTerrainEffects(options: TerrainEffectsOptions): void;
  getLocale(): AtlasLocaleOptions;
  setLocale(locale: AtlasLocaleInput | AtlasLocaleOptions): void;
  setView(view: ViewRef, options?: RequestOptions): Promise<void>;
  goBack(options?: RequestOptions): Promise<void>;
  setCamera(camera: Camera, options?: { animate?: boolean }): void;
  fitBounds(bounds: Bounds, options?: { padding?: number; animate?: boolean }): void;
  project(point: Point): Point;
  unproject(screenPoint: Point): Point;
  focusTownExterior(townId: string, options?: { animate?: boolean }): void;
  focusSurfaceDetail(sceneId: string, options?: { animate?: boolean }): void;
  focusFeature(ref: FeatureRef, options?: { animate?: boolean }): void;
  setSelection(ref: FeatureRef | null): void;
  setOverlay(overlay: Overlay): void;
  removeOverlay(id: string): void;
  updateOverlay(id: string, patch: OverlayPatch): void;
  listLayers(view?: ViewRef): readonly AtlasLayer[];
  setLayerVisibility(id: string, visible: boolean): void;
  listBuildingCategories(): readonly BuildingCategory[];
  setBuildingCategoryVisibility(id: BuildingCategoryId, visible: boolean): void;
  listBuildings(sheetId: string): readonly Exterior[];
  updateBuildings(changes: readonly BuildingChange[]): void;
  queryRenderedFeatures(screenPoint: Point): readonly FeatureRef[];
  followTransfer(id: string, options?: RequestOptions): Promise<void>;
  on<K extends keyof AtlasEventPayloads>(type: K, listener: (event: AtlasEvent<K>) => void): () => void;
  destroy(): void;
}

export function viewKey(view: ViewRef): string {
  if (view?.kind === 'world') return 'world';
  const id = view?.kind === 'region' ? view.sheetId : view?.kind === 'scene' ? view.sceneId : undefined;
  if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]{0,95}$/.test(id)) {
    throw new AtlasError('INVALID_ARGUMENT', 'Invalid view reference');
  }
  return view.kind + '/' + id;
}
