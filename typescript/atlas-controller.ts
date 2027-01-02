import { loadVegetation } from './regional.js';
import type { GpuSprites, SpriteInstance } from './gpu-sprites.js';
import { TimeClock, isTimeMode, type TimeMode, type TimeState } from './time-of-day.js';
import type { TerrainEffectsOptions } from './terrain-effects.js';
import type { TerrainCompositorFactory } from './gpu-terrain.js';
import { localizedName, localeTags, resolveLocale, validLocaleOptions } from './map-locale.js';
import { AtlasMap, type AtlasSelection, type MapTarget } from './map.js';
import { drawOverlay, hitOverlay, isPoint, orderedOverlays, overlayAnchor, sameFeature, validateOverlay } from './atlas-overlays.js';
import { AtlasError, viewKey } from './atlas-types.js';
import { checkAbort, type AtlasClient, type ViewData } from './atlas-client.js';
import { BuildingRegistry } from './building-controls.js';
import type { AtlasController, AtlasEvent, AtlasEventPayloads, AtlasLayer, AtlasLocale, AtlasLocaleInput, AtlasLocaleOptions, AtlasNames, AtlasState, AtlasTransfer, Bounds, BuildingCategory, BuildingCategoryId, BuildingChange, Camera,
  EventSource, Exterior, FeatureRef, Overlay, OverlayFeature, OverlayPatch, Point, RequestOptions, ViewMetadata, ViewRef } from './atlas-types.js';

export type MountOptions = RequestOptions & {
  client: AtlasClient;
  initialView?: ViewRef;
  locale?: AtlasLocaleInput;
  viewLocales?: AtlasLocaleOptions['viewLocales'];
  layerLocales?: AtlasLocaleOptions['layerLocales'];
  activation?: 'navigate' | 'notify';
  renderer?: 'canvas2d' | 'webgl2';
  roads?: import('./road-model.js').RoadStyle;
  terrainArchive?: boolean;
  terrainEffects?: TerrainEffectsOptions;
  timeOfDay?: TimeMode;
  lightingEnabled?: boolean;
};

type DemoOptions = Pick<MountOptions, 'client' | 'signal' | 'activation' | 'locale' | 'viewLocales' | 'layerLocales' | 'renderer' | 'roads' | 'terrainArchive' | 'terrainEffects' | 'timeOfDay' | 'lightingEnabled'> & {
  sharedClock?: TimeClock;
  target?: (target: AtlasSelection, open: boolean) => void;
  back?: () => void;
  controls?: HTMLElement;
  updateLanguage?: (locale: AtlasLocale) => void;
  minimap?: HTMLCanvasElement;
  terrainCloseup?: boolean;
  terrainCompositor?: TerrainCompositorFactory;
  spriteFactory?: typeof import('./gpu-sprites.js').createGpuSprites;
  disposeDOM?: () => void;
};

const WORLD: ViewRef = { kind: 'world' };
type EventName = keyof AtlasEventPayloads;
type Listener = (event: AtlasEvent<EventName>) => void;
type RendererAssets = Awaited<ReturnType<AtlasClient['rendererAssets']>>;
type PointPresentation = {
  draw: (ctx: CanvasRenderingContext2D, feature: OverlayFeature, at: Point, selected: boolean) => void;
  pick: (feature: FeatureRef) => void;
  instanceKind?: 'encounter';
};

function usesJapanese(options?: AtlasLocaleInput | AtlasLocaleOptions): boolean {
  if (!options) return false;
  if (typeof options === 'string') return options.toLowerCase().startsWith('ja');
  if (options.locale?.toLowerCase().startsWith('ja')) return true;
  return [options.viewLocales, options.layerLocales].some(group =>
    group && Object.values(group).some(value => typeof value === 'string' && value.toLowerCase().startsWith('ja')));
}

function validTerrainEffects(options: unknown): options is TerrainEffectsOptions {
  return !!options && typeof options === 'object' && !Array.isArray(options) && Object.entries(options).every(([key, value]) => {
    if (key === 'palette') return !!value && typeof value === 'object' && !Array.isArray(value) && Object.entries(value).every(([ink, color]) =>
      ['grassInk', 'seaInk', 'rockInk'].includes(ink) && typeof color === 'string' && /^#[0-9a-f]{6}$/i.test(color));
    return ['water', 'semanticFields', 'instances'].includes(key) && typeof value === 'boolean';
  });
}

export async function attachAtlas(canvas: HTMLCanvasElement, options: DemoOptions): Promise<MapController> {
  if (options.renderer !== undefined && options.renderer !== 'canvas2d' && options.renderer !== 'webgl2') {
    throw new AtlasError('INVALID_ARGUMENT', 'Invalid terrain renderer');
  }
  if (options.timeOfDay !== undefined && !isTimeMode(options.timeOfDay) ||
      options.lightingEnabled !== undefined && typeof options.lightingEnabled !== 'boolean') throw new AtlasError('INVALID_ARGUMENT', 'Invalid lighting options');
  if (options.terrainEffects !== undefined && !validTerrainEffects(options.terrainEffects)) throw new AtlasError('INVALID_ARGUMENT', 'Invalid terrain effects');
  const { signal, client } = options;
  const [data, japanese, gpu, effects, sprites] = await Promise.all([
    client.rendererAssets(signal),
    usesJapanese(options.locale) ? client.japaneseNames(signal).catch(() => undefined) : Promise.resolve(undefined),
    options.renderer === 'webgl2' ? import('./gpu-terrain.js').catch(() => undefined) : undefined,
    options.renderer === 'webgl2' && (options.terrainEffects !== undefined || options.lightingEnabled !== undefined || options.sharedClock?.get().enabled)
      ? import('./terrain-effects.js').catch(() => undefined) : undefined,
    options.renderer === 'webgl2' && options.terrainEffects?.instances !== undefined ? import('./gpu-sprites.js').catch(() => undefined) : undefined,
  ]);
  checkAbort(signal);
  if (japanese && !data.japanese) data.japanese = japanese;
  const factory = effects?.createTerrainEffects(options.terrainEffects ?? {});
  const roads = options.roads === undefined ? undefined : await prepareRoads(options.roads, data);
  checkAbort(signal);
  const controller = new MapController(canvas, { ...options, spriteFactory: sprites?.createGpuSprites, terrainCompositor: gpu ? (canvas, redraw) => gpu.createGpuTerrain(canvas, redraw, factory) : undefined }, data, data.views);
  if (roads) controller.renderer.setRoadRenderer(roads);
  return controller;
}

function toRef(target: MapTarget): FeatureRef {
  return 'namespace' in target ? target : {
    namespace: 'pokeco',
    id: target.placeId ? target.regionId + '/' + target.placeId : target.regionId,
  };
}

async function prepareRoads(style: import('./road-model.js').RoadStyle, data: RendererAssets) {
  let snapshot;
  try { snapshot = structuredClone(style); }
  catch { throw new AtlasError('INVALID_ARGUMENT', 'Invalid road style'); }
  const { createRoads } = await import('./roads.js').catch(() => {
    throw new AtlasError('ASSET_UNAVAILABLE', 'Road renderer unavailable');
  });
  try {
    const renderer = createRoads(snapshot, data.worldSheets,data.townBuildings);
    return snapshot.mode === 'legacy' ? undefined : renderer;
  } catch (error) {
    throw new AtlasError('INVALID_ARGUMENT', String(error));
  }
}

export class MapController implements AtlasController {
  readonly renderer: AtlasMap;
  readonly data: RendererAssets;
  readonly views: readonly ViewMetadata[];
  private readonly client: AtlasClient;
  private readonly canvas: HTMLCanvasElement;
  private readonly options: DemoOptions;
  private readonly lifecycle = new AbortController();
  private readonly listeners = new Map<EventName, Set<Listener>>();
  private readonly overlays = new Map<string, Overlay>();
  private overlayIndex?: { view: string; entries: { namespace: string; feature: OverlayFeature }[]; data: Float64Array };
  private readonly buildings: BuildingRegistry;
  private readonly detachClock: () => void;
  private readonly clock: TimeClock;
  private effects: TerrainEffectsOptions;
  private sprites?: GpuSprites;
  private roofs?: GpuSprites;
  private readonly portals = new Map<string, Set<string>>();
  private readonly independentLighting = new Set<string>();
  private readonly pointPresentations = new Map<string, PointPresentation>();
  private readonly hidden = new Map<string, Set<string>>();
  private readonly history: AtlasState[] = [];
  private readonly queue: (() => void)[] = [];
  private view: ViewRef = WORLD;
  private arrivalExit?: string;
  private locale: AtlasLocaleOptions;
  private readonly languageByLayer = new Map<string, AtlasLocale>();
  private viewData: ViewData = { kind: 'world' };
  private selection: FeatureRef | null = null;
  private pending: AbortController | undefined;
  private lastCamera: Camera | undefined;
  private cameraInMotion = false;
  private sequence = 0;
  private dispatching = false;

  constructor(canvas: HTMLCanvasElement, options: DemoOptions, data: RendererAssets, views: readonly ViewMetadata[]) {
    this.canvas = canvas;
    this.options = options;
    this.client = options.client;
    this.data = data;
    this.views = views;
    for (const record of views) {
      const hidden = new Set(record.layers?.filter(layer => layer.visible === false).map(layer => layer.id));
      // Old catalogs predate the optional winter layer.
      if (record.regions.includes('unova') && !record.layers?.some(layer => layer.id === 'terrain:unova-winter')) hidden.add('terrain:unova-winter');
      if (!record.layers?.some(layer => layer.id === 'terrain:vegetation')) hidden.add('terrain:vegetation');
      if (hidden.size) this.hidden.set(viewKey(record.view), hidden);
    }
    const locale = { locale: options.locale, viewLocales: options.viewLocales, layerLocales: options.layerLocales };
    if (!validLocaleOptions(locale)) throw new AtlasError('INVALID_ARGUMENT', 'Invalid atlas locale');
    this.locale = structuredClone(locale);
    this.effects = structuredClone(options.terrainEffects ?? {});
    this.clock = options.sharedClock ?? new TimeClock(options.timeOfDay ?? 'day', options.lightingEnabled ?? false, () => {});
    this.detachClock = this.clock.subscribe((next, previous) => {
      if (next.enabled) this.renderer.configureTerrainEffects(this.effects);
      if ((next.enabled ? next.resolved : 'day') !== (previous.enabled ? previous.resolved : 'day')) this.renderer.refreshLighting();
      this.emit('timechange', { ...next, previousResolved: previous.resolved }, 'api');
    });
    for (const record of views) {
      const key = viewKey(record.view);
      if (record.layer) this.independentLighting.add(key);
      const portals = record.transfers?.filter(t => t.mode === 'portal').map(t => t.from.feature.id);
      if (portals?.length) this.portals.set(key, new Set(portals));
    }
    this.buildings = new BuildingRegistry(
      data.worldSheets.map(({ id, sheet }) => ({ id, size: sheet.size })),
      data.townBuildings ?? [],
      message => new AtlasError('INVALID_ARGUMENT', message),
    );
    this.renderer = new AtlasMap(canvas, data.atlas, data.terrain, data.geometry,
      (target, open, point) => this.activate(target, open, 'pointer', point),
      source => options.back ? options.back() : void this.goBack({}, source).catch(error => this.backgroundError(error, source)),
      {
        worldSheets: data.worldSheets,
        surfacePatches: data.surfacePatches,
        townBuildings: data.townBuildings,
        visibleBuildings: sheetId => this.buildings.visibleBuildings(sheetId, viewKey(this.view)),
        scenes: data.scenes,
        terrainStyle: data.terrainStyle,
        terrainRoot: data.terrainRoot,
        terrainCloseup: options.terrainCloseup,
        terrainArchive: options.terrainArchive === true,
        terrainCompositor: options.terrainCompositor,
        reflect: () => this.effects.water !== false,
        roofBatch: () => this.effects.instances && this.options.spriteFactory
          ? this.roofs ??= this.options.spriteFactory(this.canvas, () => this.renderer.redraw())
          : undefined,
        minimap: options.minimap,
        portalLights: () => this.shows('routes') && this.shows('route:portal') ? this.portals.get(viewKey(this.view)) : undefined,
        lighting: () => this.independentLighting.has(viewKey(this.view)) ? undefined : this.clock.activePeriod(),
        draw: ctx => this.drawOverlays(ctx),
        hit: point => this.overlayAt(point),
        frame: (moving, source) => this.cameraFrame(moving, source),
        error: (error, source) => this.backgroundError(error, source),
        show: layer => layer === 'building:cave-entrance'
          ? this.shows('buildings') && this.buildings.isCategoryVisible(viewKey(this.view), 'cave-entrance')
          : this.shows(layer),
        label: (id, label, layer) => this.name(id, label, layer),
        language: layer => this.language(layer),
      });
    canvas.tabIndex = 0;
    canvas.addEventListener('keydown', event => {
      if (!options.target && event.key === 'Enter' && !event.repeat && this.selection) {
        event.preventDefault();
        this.activate(this.selection, true, 'keyboard');
      }
    }, { signal: this.lifecycle.signal });
    this.syncControls();
  }

  getTimeOfDay(): TimeState { this.assertLive(); return this.clock.get(); }
  setTimeOfDay(mode: TimeMode, enabled?: boolean): void {
    this.assertLive();
    if (!isTimeMode(mode) || enabled !== undefined && typeof enabled !== 'boolean') throw new AtlasError('INVALID_ARGUMENT', 'Invalid time of day');
    this.change(() => this.clock.set(mode, enabled));
  }
  setLightingEnabled(enabled: boolean): void {
    this.assertLive();
    if (typeof enabled !== 'boolean') throw new AtlasError('INVALID_ARGUMENT', 'Invalid lighting switch');
    this.change(() => this.clock.set(this.clock.get().mode, enabled));
  }
  private roadRevision = 0;
  async setRoadStyle(style: import('./road-model.js').RoadStyle): Promise<void> {
    this.assertLive();
    const revision = ++this.roadRevision;
    const renderer = await prepareRoads(style,this.data);
    this.assertLive();
    if (revision === this.roadRevision) this.renderer.setRoadRenderer(renderer);
  }

  getTerrainEffects(): TerrainEffectsOptions { this.assertLive(); return structuredClone(this.effects); }
  setTerrainEffects(options: TerrainEffectsOptions): void {
    this.assertLive();
    if (!validTerrainEffects(options)) throw new AtlasError('INVALID_ARGUMENT', 'Invalid terrain effects');
    this.change(() => {
      this.effects = { ...this.effects, ...structuredClone(options) };
      this.renderer.configureTerrainEffects(this.effects);
      if (this.effects.instances && !this.options.spriteFactory && this.options.renderer === 'webgl2') {
        void import('./gpu-sprites.js').then(({ createGpuSprites }) => {
          if (this.lifecycle.signal.aborted) return;
          this.options.spriteFactory = createGpuSprites;
          if (this.effects.instances) this.renderer.redraw();
        }).catch(() => { /* Canvas remains active. */ });
      }
    });
  }

  getLocale(): AtlasLocaleOptions {
    this.assertLive();
    return structuredClone(this.locale);
  }

  setLocale(value: AtlasLocaleInput | AtlasLocaleOptions): void {
    this.assertLive();
    if (!validLocaleOptions(value)) throw new AtlasError('INVALID_ARGUMENT', 'Invalid atlas locale');
    const next = typeof value === 'string' ? { ...this.locale, locale: value } : structuredClone(value);
    this.change(() => {
      this.locale = next;
      this.languageByLayer.clear();
      this.renderer.redraw();
      this.syncControls();
      this.emit('localechange', { locale: next }, 'api');
    });
    if (usesJapanese(next) && !this.data.japanese) {
      void this.client.japaneseNames(this.lifecycle.signal).then(names => {
        if (this.lifecycle.signal.aborted) return;
        this.data.japanese = names;
        this.renderer.redraw();
        this.syncControls();
      }, () => { /* Fallback to zh/en names if Japanese table is unavailable. */ });
    }
  }

  language(layer = 'ui', view = this.view): AtlasLocale {
    if (view !== this.view) return resolveLocale(this.locale, view, layer);
    const cached = this.languageByLayer.get(layer);
    if (cached) return cached;
    const locale = resolveLocale(this.locale, view, layer);
    this.languageByLayer.set(layer, locale);
    return locale;
  }

  name(id: string, names: AtlasNames | { name: string; en: string }, layer = 'places'): string {
    return localizedName(names, this.language(layer), this.data.japanese?.[id] ?? this.data.regionNamesJa?.[id]);
  }

  currentData(): ViewData { return this.viewData; }
  canGoBack(): boolean { return this.history.length > 0; }

  getState(): AtlasState {
    this.assertLive();
    const { focus, scale } = this.renderer.mapCamera;
    const unit = this.renderer.cellScale;
    return { view: { ...this.view }, selection: this.selection && { ...this.selection }, camera: { center: [focus[0] / unit, focus[1] / unit], scale } };
  }

  setView(view: ViewRef, options: RequestOptions = {}): Promise<void> {
    return this.navigate(view, options).then(() => {});
  }

  async navigate(view: ViewRef, { signal }: RequestOptions = {}, source: EventSource = 'api', back?: AtlasState,
    select?: FeatureRef, arrivalExit?: string): Promise<ViewData> {
    this.assertLive();
    if (this.dispatching) {
      return new Promise((resolve, reject) => this.queue.push(() => this.navigate(view, { signal }, source, back, select, arrivalExit).then(resolve, reject)));
    }
    checkAbort(signal);
    const key = viewKey(view);
    view = { ...view };
    this.cancelPending();
    if (key === viewKey(this.view)) return this.viewData;
    const request = new AbortController();
    this.pending = request;
    const cancel = signal ? AbortSignal.any([signal, request.signal]) : request.signal;
    try {
      const data = await this.client.loadView(view, cancel);
      checkAbort(cancel);
      this.assertLive();
      const previous = this.getState();
      const metadata = this.views.find(item => viewKey(item.view) === key);
      this.view = { ...view };
      try {
        if (data.kind === 'world') this.renderer.closeScene();
        else if (data.kind === 'region') this.renderer.openRegional(data.sheet, data.tiles, data.id);
        else this.renderer.openScene(data.scene, data.features, metadata?.coordinates, data.textureBase);
      } catch (error) {
        this.view = previous.view;
        throw error;
      }
      if (back) this.history.pop();
      else this.history.push(previous);
      this.viewData = data;
      this.arrivalExit = metadata?.layer === 'otherworld' ? arrivalExit : undefined;
      const center = select && this.anchor(select);
      if (back) this.updateCamera({ center: center ?? back.camera.center, scale: back.camera.scale }, false, source);
      else if (metadata?.coordinates) {
        const [left, top, right, bottom] = metadata.bounds;
        const [width, height] = this.renderer.viewportSize;
        const fitted = Math.min(width / (right - left), height / (bottom - top)) * 0.8 / this.renderer.fitScale;
        const sameGrid = previous.view.kind === 'world'
          || this.views.some(item => item.coordinates && viewKey(item.view) === viewKey(previous.view));
        const keepScale = center && sameGrid && previous.camera.scale >= fitted;
        const [px, py] = previous.camera.center;
        const stay = px >= left && px <= right && py >= top && py <= bottom;
        const focus: Point = keepScale ? (stay ? previous.camera.center : center) : [(left + right) / 2, (top + bottom) / 2];
        this.updateCamera({ center: focus, scale: keepScale ? previous.camera.scale : fitted },
          false, source);
      } else if (center && metadata?.layer !== 'otherworld') this.updateCamera({ center, scale: 2.4 }, false, source);
      this.viewCommitted(previous, select ?? (back ? back.selection : previous.selection), source);
      return data;
    } finally {
      if (this.pending === request) this.pending = undefined;
    }
  }

  async goBack({ signal }: RequestOptions = {}, source: EventSource = 'api'): Promise<void> {
    this.assertLive();
    checkAbort(signal);
    const previous = this.history.at(-1);
    if (previous) await this.navigate(previous.view, { signal }, source, previous);
    else this.cancelPending();
  }

  cancelPending(): void {
    this.pending?.abort();
    this.pending = undefined;
  }

  showWorld(): void {
    const previous = this.getState();
    this.cancelPending();
    this.renderer.closeScene();
    this.history.length = 0;
    this.view = WORLD;
    this.arrivalExit = undefined;
    this.viewData = { kind: 'world' };
    this.viewCommitted(previous, null, 'api');
  }

  private viewCommitted(previous: AtlasState, preferred: FeatureRef | null, source: EventSource): void {
    this.languageByLayer.clear();
    this.selection = preferred && this.anchor(preferred) ? preferred : null;
    this.renderer.markFeature(this.selection?.namespace === 'pokeco' ? this.selection.id : null);
    this.lastCamera = previous.camera;
    this.syncControls();
    if (viewKey(previous.view) !== viewKey(this.view)) this.emit('viewchange', { previousView: previous.view }, source, false);
    if (!sameFeature(previous.selection, this.selection)) {
      this.emit('selectionchange', { selection: this.selection, previousSelection: previous.selection }, source, false);
    }
    this.flush();
  }

  setCamera(camera: Camera, { animate = true }: { animate?: boolean } = {}): void {
    this.assertLive();
    if (!camera || !isPoint(camera.center) || !Number.isFinite(camera.scale) || camera.scale <= 0) {
      throw new AtlasError('INVALID_ARGUMENT', 'Invalid camera');
    }
    const snapshot = structuredClone(camera);
    this.change(() => this.updateCamera(snapshot, animate, 'api'));
  }

  private updateCamera({ center: [x, y], scale }: Camera, animate: boolean, source: EventSource): void {
    const unit = this.renderer.cellScale;
    this.renderer.updateCamera({ focus: [x * unit, y * unit], scale }, animate, source);
  }

  fitBounds(bounds: Bounds, { padding = 24, animate = true }: { padding?: number; animate?: boolean } = {}): void {
    this.assertLive();
    if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)
      || bounds[0] > bounds[2] || bounds[1] > bounds[3] || !Number.isFinite(padding) || padding < 0) {
      throw new AtlasError('INVALID_ARGUMENT', 'Invalid camera bounds');
    }
    const [left, top, right, bottom] = bounds;
    const [width, height] = this.renderer.viewportSize;
    const cell = this.renderer.cellScale;
    const scale = Math.min((Math.max(1, width - 2 * padding)) / Math.max(1, (right - left) * cell),
      Math.max(1, height - 2 * padding) / Math.max(1, (bottom - top) * cell)) / this.renderer.fitScale;
    this.setCamera({ center: [(left + right) / 2, (top + bottom) / 2], scale }, { animate });
  }

  project(point: Point): Point {
    this.assertLive();
    if (!isPoint(point)) throw new AtlasError('INVALID_ARGUMENT', 'Expected a finite map point');
    const unit = this.renderer.cellScale;
    return this.renderer.toScreen([point[0] * unit, point[1] * unit]);
  }

  unproject(point: Point): Point {
    this.assertLive();
    if (!isPoint(point)) throw new AtlasError('INVALID_ARGUMENT', 'Expected a finite screen point');
    const [x, y] = this.renderer.toWorld(point);
    return [x / this.renderer.cellScale, y / this.renderer.cellScale];
  }

  private anchor(ref: FeatureRef): Point | undefined {
    if (ref.namespace === 'pokeco') {
      const point = this.renderer.featurePoint(ref.id);
      const unit = this.renderer.cellScale;
      return point && [point[0] / unit, point[1] / unit];
    }
    const group = this.overlays.get(ref.namespace);
    if (group && this.shows('annotations') && viewKey(group.view) === viewKey(this.view)) {
      const feature = group.features.find(item => item.id === ref.id);
      if (feature) return overlayAnchor(feature);
    }
  }

  focusTownExterior(townId: string, { animate = true }: { animate?: boolean } = {}): void {
    this.assertLive();
    if (typeof townId !== 'string' || !/^[a-z0-9][a-z0-9-]*\/[a-z0-9][a-z0-9-]*$/.test(townId) || typeof animate !== 'boolean') {
      throw new AtlasError('INVALID_ARGUMENT', 'Invalid town exterior');
    }
    this.change(() => {
      if (!this.renderer.focusTownExterior(townId, animate)) throw new AtlasError('NOT_MAPPED', 'No exterior in the active view');
    });
  }

  focusSurfaceDetail(sceneId: string, { animate = true }: { animate?: boolean } = {}): void {
    this.assertLive();
    if (typeof sceneId !== 'string' || !/^[a-z0-9][a-z0-9-]{0,95}$/.test(sceneId) || typeof animate !== 'boolean') {
      throw new AtlasError('INVALID_ARGUMENT', 'Invalid surface detail');
    }
    this.change(() => {
      if (this.view.kind !== 'world' || !this.renderer.focusSurfaceDetail(sceneId, animate)) {
        throw new AtlasError('NOT_MAPPED', 'Surface detail requires the world view');
      }
    });
  }

  focusFeature(ref: FeatureRef, { animate = true }: { animate?: boolean } = {}): void {
    this.assertLive();
    const center = this.requireAnchor(ref);
    this.change(() => this.updateCamera({ center, scale: this.renderer.mapCamera.scale }, animate, 'api'));
  }

  setSelection(ref: FeatureRef | null): void {
    this.assertLive();
    if (ref) this.requireAnchor(ref);
    const snapshot = ref && { ...ref };
    this.change(() => this.applySelection(snapshot, 'api'));
  }

  private requireAnchor(ref: FeatureRef): Point {
    if (!ref || typeof ref.id !== 'string' || typeof ref.namespace !== 'string') {
      throw new AtlasError('INVALID_ARGUMENT', 'Invalid atlas feature reference');
    }
    const point = this.anchor(ref);
    if (!point) throw new AtlasError('NOT_MAPPED', 'Feature is not placed in the active view');
    return point;
  }

  private applySelection(ref: FeatureRef | null, source: EventSource): void {
    if (sameFeature(ref, this.selection)) return;
    const previousSelection = this.selection;
    this.selection = ref;
    this.renderer.markFeature(ref?.namespace === 'pokeco' ? ref.id : null);
    this.emit('selectionchange', { selection: ref, previousSelection }, source);
  }

  private activate(target: MapTarget, open: boolean, source: EventSource, screen?: Point): void {
    const ref = toRef(target);
    this.applySelection(ref, source);
    if (open) this.emit('featureactivate', { feature: ref, point: screen && this.unproject(screen) }, source);
    const presentation = this.pointPresentation(ref.namespace);
    if (presentation) {
      presentation.pick(ref);
      return;
    }
    if ('regionId' in target && this.options.target) {
      this.options.target(target, open);
      return;
    }
    if (!open || this.options.activation === 'notify') return;
    const choices = this.transferChoices(ref).filter(transfer => this.shows('routes') && this.shows('route:' + transfer.mode));
    if (choices.length) {
      if (choices.length === 1) void this.followTransfer(choices[0].id, {}, source).catch(error => this.backgroundError(error, source));
      return;
    }
    // A single clinic on Cinnabar must not capture the existing island
    // activation. Its roof and the explicit town index remain addressable.
    const exterior = this.data.townBuildings?.find(town => town.townId === ref.id);
    if (ref.namespace === 'pokeco' && this.shows('buildings') && exterior && exterior.buildings.length > 1
      && this.renderer.focusTownExterior(ref.id, true, source)) return;
    const [region] = ref.id.split('/');
    const scene = this.data.scenes.find(item => !item.layer && (ref.id.includes('/')
      ? item.places.some(place => place.location === ref.id) : item.regions.includes(ref.id)));
    const regional = this.views.find(item => item.view.kind === 'region' && item.regions.includes(region));
    const worldSheet = this.data.worldSheets.find(item => item.sheet.regions.includes(region));
    if (ref.namespace === 'pokeco' && !ref.id.includes('/') && this.view.kind === 'world'
      && worldSheet && this.renderer.focusWorldSheet(worldSheet.id)) return;
    if (ref.namespace === 'pokeco' && scene && this.view.kind === 'world'
      && this.renderer.focusSurfaceDetail(scene.id, true, source)) return;
    if (!scene && exterior && ref.namespace === 'pokeco' && this.shows('buildings')
      && this.renderer.focusTownExterior(ref.id, true, source)) return;
    const next = ref.namespace === 'pokeco' && (scene && this.view.kind !== 'scene'
      ? { kind: 'scene' as const, sceneId: scene.id }
      : this.view.kind === 'world' && !worldSheet ? regional?.view : undefined);
    if (next) void this.navigate(next, {}, source).catch(error => this.backgroundError(error, source));
    else {
      const center = this.anchor(ref);
      if (center) this.updateCamera({ center, scale: this.renderer.mapCamera.scale * 1.65 }, true, source);
    }
  }

  presentOverlayPoints(prefix: string, presentation: PointPresentation): () => void {
    this.pointPresentations.set(prefix, presentation);
    return () => { this.pointPresentations.delete(prefix); };
  }

  private pointPresentation(namespace: string): PointPresentation | undefined {
    for (const [prefix, presentation] of this.pointPresentations) {
      if (namespace.startsWith(prefix)) return presentation;
    }
  }

  setOverlay(overlay: Overlay): void {
    this.assertLive();
    const key = viewKey(overlay?.view);
    const view = this.views.find(item => viewKey(item.view) === key);
    if (!view) throw new AtlasError('NOT_FOUND', 'Unknown overlay view');
    const snapshot = validateOverlay(overlay, view.bounds);
    if (!this.overlays.has(snapshot.id) && this.overlays.size >= 32) throw new AtlasError('INVALID_ARGUMENT', 'Overlay group limit reached');
    this.change(() => {
      this.overlays.set(snapshot.id, snapshot);
      this.overlaysChanged();
    });
  }

  removeOverlay(id: string): void {
    this.assertLive();
    this.change(() => {
      if (this.overlays.delete(id)) this.overlaysChanged();
    });
  }

  updateOverlay(id: string, patch: OverlayPatch): void {
    this.assertLive();
    const original = this.overlays.get(id);
    if (!original) throw new AtlasError('NOT_FOUND', 'Unknown overlay group');
    if (!patch || (patch.remove !== undefined && (!Array.isArray(patch.remove) || patch.remove.some(id => typeof id !== 'string')))
      || (patch.upsert !== undefined && (!Array.isArray(patch.upsert) || new Set(patch.upsert.map(item => item?.id)).size !== patch.upsert.length))) {
      throw new AtlasError('INVALID_ARGUMENT', 'Invalid overlay patch');
    }
    const features = new Map(original.features.map(item => [item.id, item]));
    for (const key of patch.remove ?? []) features.delete(key);
    for (const item of patch.upsert ?? []) {
      if (!item?.id) throw new AtlasError('INVALID_ARGUMENT', 'Invalid overlay feature');
      features.set(item.id, item);
    }
    this.setOverlay({ ...original, features: [...features.values()] });
  }

  listLayers(view = this.view): readonly AtlasLayer[] {
    this.assertLive();
    const record = this.views.find(item => viewKey(item.view) === viewKey(view));
    if (!record) throw new AtlasError('NOT_FOUND', 'Unknown atlas view');
    const hidden = this.hidden.get(viewKey(view));
    return (record.layers ?? []).map(layer => ({ ...structuredClone(layer), visible: !hidden?.has(layer.id) }));
  }

  private shows(id: string): boolean {
    return !this.hidden.get(viewKey(this.view))?.has(id);
  }

  setLayerVisibility(id: string, visible: boolean): void {
    this.assertLive();
    if (typeof visible !== 'boolean' || !this.listLayers().some(layer => layer.id === id)) {
      throw new AtlasError('INVALID_ARGUMENT', 'Unknown layer or invalid visibility');
    }
    const view = viewKey(this.view);
    this.change(() => {
      const layers = this.hidden.get(view) ?? new Set<string>();
      if (visible === !layers.has(id)) return;
      if (visible) layers.delete(id);
      else layers.add(id);
      this.hidden.set(view, layers);
      if (visible && id === 'terrain:vegetation') void loadVegetation().then(() => {
        if (!this.lifecycle.signal.aborted) this.renderer.redraw();
      }).catch(() => {
        if (!this.lifecycle.signal.aborted && !layers.has(id)) {
          layers.add(id);
          this.emit('layerchange', { layerId: id, visible: false }, 'api');
        }
      });
      if (view === viewKey(this.view)) {
        if (this.selection && !this.anchor(this.selection)) this.applySelection(null, 'api');
        this.syncControls();
        this.renderer.redraw();
        this.emit('layerchange', { layerId: id, visible }, 'api');
      }
    });
  }

  queryRenderedFeatures(screenPoint: Point): readonly FeatureRef[] {
    this.assertLive();
    if (!isPoint(screenPoint)) throw new AtlasError('INVALID_ARGUMENT', 'Expected a finite screen point');
    const [w, h] = this.renderer.viewportSize;
    if (screenPoint[0] < 0 || screenPoint[1] < 0 || screenPoint[0] > w || screenPoint[1] > h) return [];
    return [...this.overlayHits(screenPoint),
      ...this.renderer.renderedBaseFeatures(screenPoint).map(id => ({ namespace: 'pokeco', id }))];
  }

  availableTransfers(): readonly AtlasTransfer[] {
    const view = this.view;
    const transfers = this.views.find(item => viewKey(item.view) === viewKey(view))?.transfers ?? [];
    const exit = transfers.find(item => item.id === this.arrivalExit);
    if (exit) {
      // Several editions can share one destination. Preserve the entering altar when offering its return.
      return transfers.filter(item => item === exit || !item.id.endsWith('-exit') || item.from.feature.id !== exit.from.feature.id);
    }
    if (view.kind !== 'world' || transfers.length) return transfers;
    return this.views.flatMap(item => {
      const candidate = item.view;
      return candidate.kind === 'region' && this.data.worldSheets.some(sheet => sheet.id === candidate.sheetId)
        ? item.transfers ?? [] : [];
    });
  }

  listBuildingCategories(): readonly BuildingCategory[] {
    this.assertLive();
    return this.buildings.listCategories(viewKey(this.view));
  }

  setBuildingCategoryVisibility(id: BuildingCategoryId, visible: boolean): void {
    this.assertLive();
    const currentView = viewKey(this.view);
    if (!this.buildings.setCategoryVisibility(currentView, id, visible)) return;
    this.change(() => {
      if (this.selection && this.buildings.hasBuilding(this.selection)
        && !this.buildings.isBuildingVisible(this.selection, currentView)) {
        this.applySelection(null, 'api');
      }
      this.renderer.redraw();
      this.syncControls();
      this.emit('buildingchange', { sheetIds: this.data.worldSheets.map(sheet => sheet.id), categoryId: id }, 'api');
    });
  }

  listBuildings(sheetId: string): readonly Exterior[] {
    this.assertLive();
    return this.buildings.listBuildings(sheetId);
  }

  updateBuildings(changes: readonly BuildingChange[]): void {
    this.assertLive();
    const sheetIds = this.buildings.updateBuildings(changes);
    if (!sheetIds.length) return;
    const currentView = viewKey(this.view);
    this.change(() => {
      if (this.selection && (!this.buildings.hasBuilding(this.selection)
        || !this.buildings.isBuildingVisible(this.selection, currentView))) {
        const wasBuilding = changes.some(c =>
          (c.op === 'remove' || c.op === 'patch' || c.op === 'reset')
          && sameFeature(c.key.ref, this.selection));
        if (wasBuilding) this.applySelection(null, 'api');
      }
      this.renderer.redraw();
      this.syncControls();
      this.emit('buildingchange', { sheetIds }, 'api');
    });
  }

  transferChoices(ref: FeatureRef): readonly AtlasTransfer[] {
    const matches = this.availableTransfers().filter(item => sameFeature(item.from.feature, ref));
    const named = matches.filter(item => item.names);
    return named.length ? named : matches;
  }

  async followTransfer(id: string, options: RequestOptions = {}, source: EventSource = 'api'): Promise<void> {
    this.assertLive();
    const transfer = this.availableTransfers().find(item => item.id === id);
    if (!transfer) throw new AtlasError('NOT_FOUND', 'Transfer is unavailable in the current view');
    const { view, feature } = transfer.to;
    const previous = this.history.at(-1);
    const inset = view.kind === 'scene' && this.views.some(record =>
      viewKey(record.view) === viewKey(view) && record.surfaceDetail?.kind === 'inset');
    if (inset && view.kind === 'scene' && (this.view.kind === 'world' || previous?.view.kind === 'world')) {
      await this.navigate({ kind: 'world' }, options, source, previous?.view.kind === 'world' ? previous : undefined, feature);
      this.focusSurfaceDetail(view.sceneId);
      if (this.anchor(feature)) this.setSelection(feature);
      return;
    }
    if (previous?.view.kind === 'world' && view.kind === 'region'
      && this.data.worldSheets.some(sheet => sheet.id === view.sheetId)) {
      await this.navigate(previous.view, options, source, previous, feature);
      return;
    }
    if (previous && viewKey(previous.view) === viewKey(view)) {
      await this.navigate(view, options, source, previous, feature);
      return;
    }
    await this.navigate(view, options, source, undefined, feature, transfer.reverseId);
  }

  private overlaysChanged(): void {
    this.overlayIndex = undefined;
    if (this.selection && !this.anchor(this.selection)) this.applySelection(null, 'api');
    this.syncControls();
    this.renderer.redraw();
  }

  private activeOverlays(): Overlay[] {
    return this.shows('annotations') ? orderedOverlays(this.overlays.values(), viewKey(this.view)) : [];
  }

  private drawOverlays(ctx: CanvasRenderingContext2D): void {
    const groups = this.activeOverlays();
    if (this.effects.instances && this.options.spriteFactory && this.drawInstances(groups)) return;
    this.sprites?.hide();
    const [width, height] = this.renderer.viewportSize;
    let selectedPoint: { presentation: PointPresentation; feature: OverlayFeature; at: Point } | undefined;
    for (const group of groups) {
      const presentation = this.pointPresentation(group.id);
      for (const feature of group.features) {
        const selected = this.selection?.namespace === group.id && this.selection.id === feature.id;
        if (feature.geometry.type === 'Point') {
          const at = this.project(feature.geometry.coordinates);
          const [x, y] = at;
          if (x < -38 || y < -38 || x > width + 38 || y > height + 38) continue;
          if (presentation && selected) selectedPoint = { presentation, feature, at };
          else if (presentation) presentation.draw(ctx, feature, at, false);
          else drawOverlay(ctx, feature, () => at, selected);
        } else {
          drawOverlay(ctx, feature, point => this.project(point), selected);
        }
      }
    }
    selectedPoint?.presentation.draw(ctx, selectedPoint.feature, selectedPoint.at, true);
  }

  private drawInstances(groups: readonly Overlay[]): boolean {
    // Mixed geometry/host overlays retain the original order and painter.
    if (groups.some(group => this.pointPresentation(group.id)?.instanceKind !== 'encounter' ||
        group.features.some(feature => feature.geometry.type !== 'Point'))) return false;
    const [width, height] = this.renderer.viewportSize;
    const points: SpriteInstance[] = [];
    let selectedPoint: SpriteInstance | undefined;
    for (const group of groups) {
      const presentation = this.pointPresentation(group.id)!;
      for (const feature of group.features) {
        if (feature.geometry.type !== 'Point') continue;
        const [x, y] = this.project(feature.geometry.coordinates);
        if (x < -38 || y < -38 || x > width + 38 || y > height + 38) continue;
        const selected = this.selection?.namespace === group.id && this.selection.id === feature.id;
        const key = JSON.stringify([feature.style?.markerSize ?? 7, feature.properties?.count, !!feature.properties?.area, selected]);
        const point = { key, x, y, paint: (ctx: CanvasRenderingContext2D) => presentation.draw(ctx, feature, [0, 0], selected) };
        if (selected) selectedPoint = point;
        else points.push(point);
      }
    }
    if (selectedPoint) points.push(selectedPoint);
    if (points.length < 64) return false;
    this.sprites ??= this.options.spriteFactory?.(this.canvas, () => this.renderer.redraw());
    return this.sprites?.draw(points) ?? false;
  }

  private overlayAt(point: Point): FeatureRef | undefined {
    const hits = this.overlayHits(point);
    const top = hits.next().value;
    const presentation = top && this.pointPresentation(top.namespace);
    if (!presentation) return top;
    let closest = top;
    let distance = Infinity;
    for (const ref of [top, ...hits]) {
      if (presentation !== this.pointPresentation(ref.namespace)) continue;
      const anchor = this.anchor(ref);
      if (!anchor) continue;
      const [x, y] = this.project(anchor);
      const next = (x - point[0]) ** 2 + (y - point[1]) ** 2;
      if (next < distance) { distance = next; closest = ref; }
    }
    return closest;
  }

  private *overlayHits(point: Point): Generator<FeatureRef> {
    if (!this.shows('annotations')) return;
    const view = viewKey(this.view);
    const geometry = this.data.geometry.render;
    if (!geometry) {
      for (const group of this.activeOverlays().reverse()) for (const feature of [...group.features].reverse()) {
        if (hitOverlay(feature, point, target => this.project(target))) yield { namespace: group.id, id: feature.id };
      }
      return;
    }
    if (this.overlayIndex?.view !== view) {
      const entries = this.activeOverlays().flatMap(group => group.features.map(feature => ({ namespace: group.id, feature })));
      const data = new Float64Array(entries.length * 4);
      for (const [i, { feature }] of entries.entries()) {
        const coords = feature.geometry.type === 'Point' ? [feature.geometry.coordinates] : feature.geometry.coordinates;
        let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
        for (const [x, y] of coords) { left = Math.min(left, x); top = Math.min(top, y); right = Math.max(right, x); bottom = Math.max(bottom, y); }
        data.set([left, top, right, bottom], i * 4);
      }
      this.overlayIndex = { view, entries, data };
    }
    const { data, entries } = this.overlayIndex;
    // Fixed CSS-pixel margin covers the largest supported marker and stroke.
    // Query in view coordinates so a camera move does not rebuild the index.
    const a = this.unproject([point[0] - 38, point[1] - 38]);
    const b = this.unproject([point[0] + 38, point[1] + 38]);
    const candidates = geometry.queryBounds(data, [a[0], a[1], b[0], b[1]]);
    for (let i = candidates.length - 1; i >= 0; i--) {
      const { namespace, feature } = entries[candidates[i]];
      if (hitOverlay(feature, point, target => this.project(target))) yield { namespace, id: feature.id };
    }
  }

  private syncControls(): void {
    const locale = this.language();
    this.canvas.lang = localeTags[locale];
    this.options.updateLanguage?.(locale);
    const container = this.options.controls;
    if (!container) return;
    const choices = container.ownerDocument.createElement('select');
    container.lang = localeTags[locale];
    const text = (zh: string, en: string, ja: string) => localizedName({ zh, en, ja }, locale);
    choices.setAttribute('aria-label', text('地图要素', 'Map features', '地図の地点'));
    const placeholder = container.ownerDocument.createElement('option');
    placeholder.textContent = text('选择地点或注记', 'Choose a place or annotation', '地点・注記を選択');
    placeholder.value = '';
    choices.append(placeholder);
    const features: { ref: FeatureRef; label: string }[] = [];
    const add = (id: string, label: string) => features.push({ ref: { namespace: 'pokeco', id }, label });
    const addPlace = (id: string, place: { name: string; en: string; kind: string }) =>
      add(id, this.name(id, place, this.renderer.featureLabelLayer(id, place.kind)));
    if (this.viewData.kind === 'world') {
      for (const region of this.data.atlas.regions) if (region.placement) {
        add(region.id, this.name(region.id, region, 'regions'));
        for (const place of region.locations) addPlace(region.id + '/' + place.id, place);
      }
      for (const patch of this.data.surfacePatches ?? []) if (patch.kind === 'inset') {
        const scene = this.data.scenes.find(item => item.id === patch.sceneId);
        const region = scene && this.data.atlas.regions.find(item => item.id === scene.regions[0]);
        if (region) add(region.id, this.name(region.id, region, 'regions'));
        for (const [id, record] of Object.entries(scene?.featureLabels ?? {})) addPlace(id, record);
      }
      const known = new Set(features.map(({ ref }) => ref.id));
      for (const transfer of this.availableTransfers()) {
        const { id } = transfer.from.feature;
        if (known.has(id) || !transfer.names) continue;
        known.add(id);
        add(id, localizedName(transfer.names, this.language('routes')));
      }
    } else if (this.viewData.kind === 'region') {
      for (const place of this.viewData.sheet.places) if (this.renderer.featurePoint(place.id)) addPlace(place.id, place);
    } else {
      for (const place of this.viewData.scene.places) {
        const [region, id] = place.location.split('/');
        const record = this.viewData.features.get(place.location)
          ?? this.data.atlas.regions.find(item => item.id === region)?.locations.find(item => item.id === id);
        if (record) addPlace(place.location, record);
        else add(place.location, place.location);
      }
    }
    if (!this.shows('places')) features.length = 0;
    const view = this.view;
    const knownBuildings = new Set(features.map(item => item.ref.id));
    if (this.shows('buildings') && this.shows('places')) for (const town of this.data.townBuildings ?? []) {
      if (view.kind === 'world' || (view.kind === 'region' && view.sheetId === town.sheetId)) {
        for (const building of town.buildings) if (!knownBuildings.has(building.id)
          && this.buildings.isBuildingVisible({ namespace: 'pokeco', id: building.id }, viewKey(view), [town.sheetId])) {
          add(building.id, this.name(building.id, building.names, 'buildings'));
        }
      }
    }

    for (const group of this.activeOverlays()) for (const feature of group.features) {
      if (feature.interactive) features.push({ ref: { namespace: group.id, id: feature.id }, label: feature.labels ? localizedName(feature.labels, this.language('annotations')) : feature.label! });
    }
    for (const [index, feature] of features.entries()) {
      const option = container.ownerDocument.createElement('option');
      option.textContent = feature.label;
      option.value = String(index);
      option.selected = sameFeature(this.selection, feature.ref);
      choices.append(option);
    }
    const focus = () => {
      const { ref } = features[Number(choices.value)];
      this.applySelection(ref, 'keyboard');
      const center = this.anchor(ref);
      if (center) this.updateCamera({ center, scale: Math.max(2, this.renderer.mapCamera.scale) }, true, 'keyboard');
    };
    choices.addEventListener('change', () => { if (choices.value !== '') focus(); });
    const open = container.ownerDocument.createElement('button');
    open.type = 'button';
    open.textContent = text('打开', 'Open', '開く');
    open.addEventListener('click', () => {
      if (choices.value !== '') this.activate(features[Number(choices.value)].ref, true, 'keyboard');
    });
    const back = container.ownerDocument.createElement('button');
    back.type = 'button';
    back.textContent = text('返回', 'Back', '戻る');
    back.disabled = !this.history.length;
    back.addEventListener('click', () => void this.goBack({}, 'keyboard').catch(error => this.backgroundError(error, 'keyboard')));
    container.replaceChildren(choices, open, back);
  }

  on<K extends EventName>(type: K, listener: (event: AtlasEvent<K>) => void): () => void {
    this.assertLive();
    const set = this.listeners.get(type) ?? new Set<Listener>();
    this.listeners.set(type, set);
    const callback = listener as Listener;
    set.add(callback);
    return () => { set.delete(callback); };
  }

  private emit<K extends EventName>(type: K, payload: AtlasEventPayloads[K], source: EventSource, flush = true): void {
    const event = { type, payload, view: this.view, sequence: ++this.sequence, source };
    this.dispatching = true;
    try {
      for (const listener of [...(this.listeners.get(type) ?? [])]) {
        try { listener(structuredClone(event)); } catch (error) { console.error(error); }
      }
    } finally {
      this.dispatching = false;
    }
    if (flush) this.flush();
  }

  private change(fn: () => void): void {
    if (this.dispatching) this.queue.push(fn);
    else fn();
  }

  private flush(): void { for (const fn of this.queue.splice(0)) fn(); }

  private cameraFrame(moving: boolean, source: EventSource): void {
    const camera = this.getState().camera;
    const last = this.lastCamera;
    const changed = !last || last.scale !== camera.scale || last.center[0] !== camera.center[0] || last.center[1] !== camera.center[1];
    if (changed) {
      this.lastCamera = camera;
      this.emit('camerachange', { camera }, source);
    }
    if (!moving && (changed || this.cameraInMotion)) this.emit('cameraidle', { camera }, source);
    this.cameraInMotion = moving;
  }

  private backgroundError(error: unknown, source: EventSource): void {
    if (this.lifecycle.signal.aborted || (error instanceof AtlasError && error.code === 'ABORTED')) return;
    const problem = error instanceof AtlasError ? error : new AtlasError('ASSET_UNAVAILABLE', String(error));
    this.emit('error', { code: problem.code, message: problem.message, recoverable: true }, source);
  }

  destroy(): void {
    if (this.lifecycle.signal.aborted) return;
    if (this.dispatching) { this.queue.push(() => this.destroy()); return; }
    this.lifecycle.abort();
    this.cancelPending();
    this.detachClock();
    if (!this.options.sharedClock) this.clock.destroy();
    this.renderer.destroy();
    this.sprites?.destroy();
    this.roofs?.destroy();
    this.overlays.clear();
    this.pointPresentations.clear();
    this.listeners.clear();
    this.options.controls?.replaceChildren();
    this.options.disposeDOM?.();
  }

  private assertLive(): void {
    if (this.lifecycle.signal.aborted) throw new AtlasError('DISPOSED', 'Atlas map is destroyed');
  }
}
