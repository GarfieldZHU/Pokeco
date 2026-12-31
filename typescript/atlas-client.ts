import type { WyndonStage } from './wyndon.js';
import type { UnovaEdition } from './unova-edition.js';
import { unpackRenderer } from './renderer-columns.js';
import type { TownExterior } from './town-buildings.js';
import type { SurfacePatch } from './surface-detail.js';
import { jsRenderGeometry, wasmRenderGeometry } from './render-geometry.js';
import { normalizeMapSearch } from './map-locale.js';
import { AtlasError, viewKey } from './atlas-types.js';
import type { AtlasFeature, AtlasManifestV1, FeatureRef, RequestOptions, SpatialQuery, SpatialResult, ViewMetadata, ViewRef } from './atlas-types.js';
import type { Atlas, Geometry, Terrain } from './map.js';
import type { RegionalSheet } from './regional.js';
import type { TileScene } from './scene.js';
import type { TerrainStyle } from './terrain-appearance.js';
import type { WorldSheetData } from './world-sheets.js';
import type { RouteGraph, RouteRequest, RouteResult, RoutingEdition } from './route-planning.js';

type PublishedView = ViewMetadata & { sheet?: string; tiles?: string };
export type RendererBootstrap = {
  atlas: Atlas;
  terrain: Terrain;
  scenes: readonly TileScene[];
  worldSheets: readonly WorldSheetData[];
  surfacePatches?: readonly SurfacePatch[];
  townBuildings?: readonly TownExterior[];
  terrainStyle?: TerrainStyle;
  regionNamesJa?: Readonly<Record<string, string>>;
  japanese?: Readonly<Record<string, string>>;
  views: readonly PublishedView[];
};
type Discovery = { wyndon?: WyndonStage; unova?: UnovaEdition; manifestUrl: URL; manifest?: AtlasManifestV1 };
type GeometryInput = ({ wasmUrl: URL; wasmBytes?: never } | { wasmBytes: BufferSource; wasmUrl?: never }) & RequestOptions;
type Search = RequestOptions & { text: string; view?: ViewRef; kinds?: readonly string[]; limit?: number; cursor?: string };
type Request = { controller: AbortController; promise: Promise<unknown>; users: number; ready: boolean };
export type ViewData =
  | { kind: 'world' }
  | { kind: 'region'; id: string; sheet: RegionalSheet; tiles: string }
  | { kind: 'scene'; scene: TileScene; textureBase?: URL; features: ReadonlyMap<string, { name: string; en: string; kind: string }> };

export function checkAbort(signal?: AbortSignal): void {
  if (signal?.aborted) throw new AtlasError('ABORTED', 'The atlas operation was cancelled');
}

declare global {
  interface Window {
    pokecoStartupFetches?: Map<string, Promise<Response | undefined>>;
  }
}

async function fetchAsset(url: URL, signal?: AbortSignal): Promise<Response> {
  checkAbort(signal);
  try {
    const startup = typeof window !== 'undefined' ? window.pokecoStartupFetches : undefined;
    const preloaded = startup?.get(url.href);
    startup?.delete(url.href);
    const prefetch = preloaded ? await preloaded : undefined;
    checkAbort(signal);
    const reply = prefetch?.ok ? prefetch : await fetch(url, { signal });
    if (!reply.ok) throw new Error(String(reply.status));
    return reply;
  } catch (cause) {
    checkAbort(signal);
    throw new AtlasError('ASSET_UNAVAILABLE', `Could not load ${url.pathname}`, { cause });
  }
}

async function json(url: URL, signal?: AbortSignal): Promise<unknown> {
  const response = await fetchAsset(url, signal);
  try {
    return await response.json();
  } catch (cause) {
    checkAbort(signal);
    throw new AtlasError('INCOMPATIBLE_VERSION', `Invalid atlas JSON at ${url.pathname}`, { cause });
  }
}

export async function loadGeometry(input: GeometryInput): Promise<Geometry> {
  const { signal } = input;
  checkAbort(signal);
  const response = input.wasmUrl ? await fetchAsset(input.wasmUrl, signal) : undefined;
  let instance: WebAssembly.Instance;
  try {
    if (response?.headers.get('Content-Type')?.split(';')[0].trim() === 'application/wasm') {
      instance = (await WebAssembly.instantiateStreaming(response)).instance;
    } else {
      const bytes = response ? await response.arrayBuffer() : input.wasmBytes!;
      instance = (await WebAssembly.instantiate(bytes)).instance;
    }
  } catch (cause) {
    checkAbort(signal);
    throw new AtlasError('INCOMPATIBLE_VERSION', 'Cannot instantiate atlas geometry', { cause });
  }
  checkAbort(signal);
  const { pokeco_abi_version, project_axis, snapped } = instance.exports;
  if (typeof pokeco_abi_version !== 'function' || pokeco_abi_version() !== 1
    || typeof project_axis !== 'function' || typeof snapped !== 'function') {
    throw new AtlasError('INCOMPATIBLE_VERSION', 'Atlas geometry requires Wasm ABI 1');
  }
  return {
    project_axis: (origin, extent, local) => project_axis(origin, extent, local),
    snapped: (value, grid) => snapped(value, grid),
    render: wasmRenderGeometry(instance.exports),
  };
}

function assetUrl(base: URL, path: string): URL {
  if (typeof path !== 'string' || !/^[\w.-]+(?:\/[\w.-]+)*\/?$/.test(path)
    || path.split('/').some(part => part === '.' || part === '..')) {
    throw new AtlasError('INVALID_ARGUMENT', 'Invalid release asset path');
  }
  return new URL(path, base);
}

const paths = { views: 'views.json', catalog: 'catalog.json', wasm: 'world.wasm' };

export async function createAtlasClient({ manifestUrl, manifest, unova, wyndon }: Discovery, { signal }: RequestOptions = {}): Promise<AtlasClient> {
  checkAbort(signal);
  const release = manifest ?? await json(manifestUrl, signal) as AtlasManifestV1;
  if (!release || typeof release.apiVersion !== 'string' || !/^1\.\d+\.\d+$/.test(release.apiVersion)
    || release.schemaVersion !== 1 || release.geometryAbi !== 1) {
    throw new AtlasError('INCOMPATIBLE_VERSION', 'Atlas API, schema or Wasm ABI is incompatible');
  }
  if (typeof release.releaseId !== 'string' || !/^[0-9a-f]{24}$/.test(release.releaseId)
    || release.assetBase !== `../../assets/${release.releaseId}/`
    || !Array.isArray(release.capabilities) || release.capabilities.some(value => typeof value !== 'string')) {
    throw new AtlasError('INVALID_ARGUMENT', 'Invalid atlas discovery manifest');
  }
  const base = new URL(release.assetBase, manifestUrl);
  for (const path of [release.entry, release.types, release.wasm, release.catalog, release.views]) assetUrl(base, path);
  if (release.data !== undefined || release.capabilities.includes('atlas-data.v1')) {
    if (typeof release.data !== 'string') throw new AtlasError('INVALID_ARGUMENT', 'Missing map data index');
    assetUrl(base, release.data);
  }
  return new AtlasClient(base, release, release.releaseId, release.capabilities.includes('continuous-world.v1'),
    release.capabilities.includes('terrain-style.v1'), release.capabilities.includes('renderer-bootstrap.v1'),
    release.capabilities.includes('route-planning.v1'), false, unova, wyndon);
}

// The Demo is already loaded from a pinned bundle and uses its own module URL as the base.
export function createBundledClient(unova?: UnovaEdition, wyndon?: WyndonStage): AtlasClient {
  const base = new URL('./', import.meta.url);
  return new AtlasClient(base, paths, base.pathname.split('/').at(-2) ?? '', true, true, true, true, true, unova, wyndon);
}

export class AtlasClient {
  readonly wyndon?: WyndonStage;
  readonly unova?: UnovaEdition;
  readonly releaseId: string;
  private readonly base: URL;
  private readonly paths: typeof paths;
  private readonly continuousWorld: boolean;
  private readonly styledTerrain: boolean;
  private readonly compact: boolean;
  private readonly bundledRenderer: boolean;
  private readonly routing: boolean;
  private readonly spatialByView = new Map<string, { feature: AtlasFeature; placements: AtlasFeature['placements'] }[]>();
  private readonly spatialIndexes = new Map<string, { data: Float64Array; entries: { feature: AtlasFeature; placement: AtlasFeature['placements'][number] }[] }>();
  private indexedCatalog?: readonly { item: AtlasFeature; names: string[]; views: Set<string> }[];
  private featureByKey = new Map<string, AtlasFeature>();
  private bootstrap: RendererBootstrap | undefined;
  private requests = new Map<string, Request>();
  private disposed = false;

  constructor(base: URL, resourcePaths: typeof paths, releaseId: string, continuousWorld = false,
    styledTerrain = false, bundledRenderer = false, routing = false, compact = false, unova?: UnovaEdition, wyndon?: WyndonStage) {
    if (unova !== undefined && !['black', 'black-market', 'white'].includes(unova)) {
      throw new AtlasError('INVALID_ARGUMENT', 'Unsupported Unova edition');
    }
    if (wyndon !== undefined && !['locked','key','postgame'].includes(wyndon)) {
      throw new AtlasError('INVALID_ARGUMENT', 'Unsupported Wyndon stage');
    }
    this.wyndon = wyndon;
    this.unova = unova;
    this.compact = compact;
    this.base = new URL(base);
    this.paths = { views: resourcePaths.views, catalog: resourcePaths.catalog, wasm: resourcePaths.wasm };
    this.releaseId = releaseId;
    this.continuousWorld = continuousWorld;
    this.styledTerrain = styledTerrain;
    this.bundledRenderer = bundledRenderer;
    this.routing = routing;
  }

  private async request<T>(key: string, load: (signal: AbortSignal) => Promise<T>, signal?: AbortSignal): Promise<T> {
    if (this.disposed) throw new AtlasError('DISPOSED', 'Atlas client is disposed');
    checkAbort(signal);
    let entry = this.requests.get(key);
    if (!entry) {
      const controller = new AbortController();
      const next: Request = { controller, users: 0, ready: false, promise: Promise.resolve() };
      next.promise = load(controller.signal).then(value => {
        next.ready = true;
        return value;
      }, error => {
        if (this.requests.get(key) === next) this.requests.delete(key);
        throw error;
      });
      this.requests.set(key, next);
      entry = next;
    }
    const request = entry;
    request.users++;
    const { controller } = request;
    let cancelled: () => void = () => {};
    const cancel = new Promise<never>((_, reject) => {
      cancelled = () => reject(new AtlasError(this.disposed ? 'DISPOSED' : 'ABORTED', 'Atlas request cancelled'));
      signal?.addEventListener('abort', cancelled, { once: true });
      controller.signal.addEventListener('abort', cancelled, { once: true });
    });
    try {
      return await Promise.race([request.promise, cancel]) as T;
    } finally {
      signal?.removeEventListener('abort', cancelled);
      controller.signal.removeEventListener('abort', cancelled);
      if (--request.users === 0 && !request.ready && this.requests.get(key) === request) {
        this.requests.delete(key);
        controller.abort();
      }
    }
  }

  private read<T>(path: string, signal?: AbortSignal): Promise<T> {
    return this.request(path, cancel => json(assetUrl(this.base, path), cancel) as Promise<T>, signal);
  }

  private async views(signal?: AbortSignal): Promise<readonly PublishedView[]> {
    const data = this.bootstrap?.views ?? await this.read<readonly PublishedView[]>(this.paths.views, signal);
    this.assertUsable(signal);
    if (!Array.isArray(data) || data.some(item => !item?.view || !Array.isArray(item.bounds))) {
      throw new AtlasError('INCOMPATIBLE_VERSION', 'Invalid atlas view index');
    }
    return data;
  }

  async listViews({ regionId, edition, signal }: RequestOptions & { regionId?: string; edition?: string } = {}): Promise<readonly ViewMetadata[]> {
    return structuredClone((await this.views(signal)).filter(view => (!regionId || view.regions.includes(regionId))
      && (!edition || view.edition === edition)));
  }

  private async published(view: ViewRef, signal?: AbortSignal): Promise<PublishedView> {
    const key = viewKey(view);
    const result = (await this.views(signal)).find(item => viewKey(item.view) === key);
    if (!result) throw new AtlasError('NOT_FOUND', `Unknown atlas view ${key}`);
    return result;
  }

  async getView(view: ViewRef, { signal }: RequestOptions = {}): Promise<ViewMetadata> {
    return structuredClone(await this.published(view, signal));
  }

  includesPlace(id?: string): boolean {
    return !this.unova || id !== (this.unova === 'white' ? 'unova/black-city' : 'unova/white-forest');
  }

  private async catalog(signal?: AbortSignal): Promise<readonly AtlasFeature[]> {
    const markers = await this.read<readonly AtlasFeature[]>(this.paths.catalog, signal);
    if (!Array.isArray(markers) || markers.some(marker => !marker?.ref || !marker.names || !Array.isArray(marker.placements))) {
      throw new AtlasError('INCOMPATIBLE_VERSION', 'Invalid atlas feature catalog');
    }
    const visible = this.unova ? markers.filter(item => this.includesPlace(item.ref.id)) : markers;
    if (this.indexedCatalog) return visible;
    const names = this.wyndon && (await import('./wyndon.js')).towerNames(this.wyndon);
    this.assertUsable(signal);
    if (!this.indexedCatalog) {
      this.indexedCatalog = visible.map((item: AtlasFeature) => {
        if (names?.[item.ref.id]) item = { ...item, names: names[item.ref.id] };
        this.featureByKey.set(JSON.stringify([item.ref.namespace, item.ref.id]), item);
        const placementsByView = Map.groupBy(item.placements, placement => viewKey(placement.view));
        for (const [key, placements] of placementsByView) {
          let entries = this.spatialByView.get(key);
          if (!entries) this.spatialByView.set(key, entries = []);
          entries.push({ feature: item, placements });
        }
        return {
          item, names: [item.ref.id, ...Object.values(item.names)].map(normalizeMapSearch),
          views: new Set(placementsByView.keys()),
        };
      });
    }
    return visible;
  }

  async getFeature(ref: FeatureRef, { signal }: RequestOptions = {}): Promise<AtlasFeature | null> {
    if (!ref || typeof ref.id !== 'string' || typeof ref.namespace !== 'string') {
      throw new AtlasError('INVALID_ARGUMENT', 'Invalid atlas feature reference');
    }
    await this.catalog(signal);
    return structuredClone(this.featureByKey.get(JSON.stringify([ref.namespace, ref.id])) ?? null);
  }

  async search({ text, view, kinds, limit = 20, cursor, signal }: Search): Promise<{ items: AtlasFeature[]; nextCursor: string | null }> {
    if (typeof text !== 'string' || text.length > 256 || !Number.isInteger(limit) || limit < 1 || limit > 100
      || (cursor !== undefined && (typeof cursor !== 'string' || cursor.length > 4096))
      || (kinds !== undefined && (!Array.isArray(kinds) || kinds.length > 16 || kinds.some(kind => typeof kind !== 'string' || kind.length > 64)))) {
      throw new AtlasError('INVALID_ARGUMENT', 'Invalid atlas search');
    }
    const query = normalizeMapSearch(text);
    const key = view ? viewKey(view) : undefined;
    const scope = encodeURIComponent(JSON.stringify([this.releaseId, query, key, [...new Set(kinds)].sort(), this.wyndon, this.unova]));
    let offset = 0;
    if (cursor !== undefined) {
      const [value, scoped, ...extra] = cursor.split(':');
      offset = Number(value);
      if (!/^\d+$/.test(value) || !Number.isSafeInteger(offset) || scoped !== scope || extra.length) {
        throw new AtlasError('INVALID_ARGUMENT', 'Search cursor does not match this release and query');
      }
    }
    await this.catalog(signal);
    const matches = this.indexedCatalog!.flatMap(({ item, names, views }) => {
      if (kinds && !kinds.includes(item.kind)) return [];
      if (key && !views.has(key)) return [];
      const rank = names.includes(query) ? 0 : names.some(name => name.startsWith(query)) ? 1
        : names.some(name => name.includes(query)) ? 2 : -1;
      return rank < 0 ? [] : [{ item, rank }];
    }).sort((a, b) => a.rank - b.rank || a.item.ref.id.localeCompare(b.item.ref.id, 'en'));
    const end = offset + limit;
    return {
      items: structuredClone(matches.slice(offset, end).map(({ item }) => item)),
      nextCursor: end < matches.length ? `${end}:${scope}` : null,
    };
  }

  async queryFeatures({ view, bounds, kinds, layerIds, limit = 100, signal }: SpatialQuery): Promise<SpatialResult> {
    if (!Array.isArray(bounds) || bounds.length !== 4 || !bounds.every(Number.isFinite)
      || bounds[0] > bounds[2] || bounds[1] > bounds[3] || !Number.isInteger(limit) || limit < 1 || limit > 1000
      || (kinds !== undefined && !Array.isArray(kinds)) || (layerIds !== undefined && !Array.isArray(layerIds))) {
      throw new AtlasError('INVALID_ARGUMENT', 'Invalid atlas spatial query');
    }
    const key = viewKey(view);
    const [metadata] = await Promise.all([this.published(view, signal), this.catalog(signal)]);
    let index = this.spatialIndexes.get(key);
    if (!index) {
      const entries = (this.spatialByView.get(key) ?? []).flatMap(({ feature, placements }) => placements.map(placement => ({ feature, placement })));
      const data = new Float64Array(entries.length * 4);
      for (const [i, { placement }] of entries.entries()) {
        const [x, y] = placement.anchor;
        data.set(placement.bounds ?? [x, y, x, y], i * 4);
      }
      index = { data, entries };
      this.spatialIndexes.set(key, index);
    }
    const geometry = await this.request(this.paths.wasm,
      cancel => loadGeometry({ wasmUrl: assetUrl(this.base, this.paths.wasm), signal: cancel }), signal).catch(() => undefined);
    this.assertUsable(signal);
    const candidates = (geometry?.render ?? jsRenderGeometry).queryBounds(index.data, bounds);
    const items: AtlasFeature[] = [];
    const seen = new Set<AtlasFeature>();
    for (const i of candidates) {
      const { feature, placement } = index.entries[i];
      if (seen.has(feature) || (kinds && !kinds.includes(feature.kind)) ||
          (layerIds && !layerIds.some(layer => (placement.layers ?? ['places']).includes(layer)))) continue;
      if (items.length === limit) return { items: structuredClone(items), coverage: metadata.coverage, truncated: true };
      seen.add(feature);
      items.push(feature);
    }
    return { items: structuredClone(items), coverage: metadata.coverage, truncated: false };
  }

  private assertUsable(signal?: AbortSignal): void {
    if (this.disposed) throw new AtlasError('DISPOSED', 'Atlas client is disposed');
    checkAbort(signal);
  }

  private async legacyRenderer(signal?: AbortSignal): Promise<RendererBootstrap> {
    const [atlas, terrain, scenes, worldSheets, terrainStyle, views] = await Promise.all([
      this.read<Atlas>('atlas.json', signal),
      this.read<Terrain>('terrain.json', signal),
      this.read<readonly TileScene[]>('scenes.json', signal),
      this.continuousWorld ? this.read<readonly WorldSheetData[]>('world-sheets.json', signal) : [],
      this.styledTerrain ? this.read<TerrainStyle>('terrain-style.json', signal) : undefined,
      this.views(signal),
    ]);
    return { atlas, terrain, scenes, worldSheets, terrainStyle, views };
  }

  async rendererAssets(signal?: AbortSignal): Promise<RendererBootstrap & { geometry: Geometry; terrainRoot: URL }> {
    const [data, geometry] = await Promise.all([
      this.compact ? this.read<Parameters<typeof unpackRenderer>[0]>('compact/renderer.json', signal).then(unpackRenderer) :
      this.bundledRenderer ? this.read<RendererBootstrap>('renderer.json', signal) : this.legacyRenderer(signal),
      this.request(this.paths.wasm, cancel => loadGeometry({ wasmUrl: assetUrl(this.base, this.paths.wasm), signal: cancel }), signal),
    ]);
    this.assertUsable(signal);
    if (data?.atlas?.schema_version !== 1 || !Array.isArray(data.atlas.regions) || !Array.isArray(data.scenes)
      || !Array.isArray(data.worldSheets) || !Array.isArray(data.views)
      || data.views.some(item => !item?.view || !Array.isArray(item.bounds))) {
      throw new AtlasError('INCOMPATIBLE_VERSION', 'The compiled map schema is incompatible');
    }
    let scoped = this.unova ? (await import('./unova-edition.js')).editionBootstrap(data, this.unova) : data;
    this.assertUsable(signal);
    if (this.wyndon) {
      const { towerSheet } = await import('./wyndon.js');
      scoped = { ...scoped, worldSheets: scoped.worldSheets.map(w => w.id === 'sword-shield'
        ? { ...w, sheet: towerSheet(w.sheet, this.wyndon!) } : w) };
      this.assertUsable(signal);
    }
    this.bootstrap = scoped;
    return { ...scoped, geometry, terrainRoot: assetUrl(this.base, 'terrain/') };
  }

  async japaneseNames(signal?: AbortSignal): Promise<Record<string, string>> {
    if (this.bootstrap?.japanese) return this.bootstrap.japanese;
    const names = { ...await this.read<Record<string, string>>('japanese.json', signal) };
    if (this.wyndon) {
      for (const [id,row] of Object.entries((await import('./wyndon.js')).towerNames(this.wyndon))) names[id] = row.ja;
    }
    if (this.bootstrap) this.bootstrap = { ...this.bootstrap, japanese: names };
    return names;
  }

  async loadView(view: ViewRef, signal?: AbortSignal): Promise<ViewData> {
    const record = await this.published(view, signal);
    if (view.kind === 'world') return { kind: 'world' };
    if (view.kind === 'region' && record.sheet && record.tiles) {
      const sheet = await this.read<RegionalSheet>(record.sheet, signal);
      if (!sheet?.size || !Array.isArray(sheet.places) || !Array.isArray(sheet.segments)) {
        throw new AtlasError('INCOMPATIBLE_VERSION', 'The regional sheet is incompatible');
      }
      const scoped = this.wyndon && view.sheetId === 'sword-shield'
        ? (await import('./wyndon.js')).towerSheet(sheet, this.wyndon)
        : this.unova && view.sheetId === 'black-white'
        ? (await import('./unova-edition.js')).editionSheet(sheet, this.unova) : sheet;
      return { kind: 'region', id: view.sheetId, sheet: scoped, tiles: assetUrl(this.base, record.tiles).href };
    }
    if (view.kind === 'scene') {
      let scenes = this.bootstrap?.scenes;
      let scene = scenes?.find(item => item.id === view.sceneId);
      if (!scene || !scene.layers.length) {
        scenes = await this.read<readonly TileScene[]>('scenes.json', signal);
        if (this.bootstrap) this.bootstrap = { ...this.bootstrap, scenes };
        scene = scenes.find(item => item.id === view.sceneId);
      }
      if (scene) {
        if (scene.featureLabels) {
          return { kind: 'scene', scene, features: new Map(Object.entries(scene.featureLabels)),
            textureBase: scene.texture?.version === 1 && /^[a-z0-9-]+$/.test(scene.id)
              ? assetUrl(this.base, 'terrain/' + scene.id + '/') : undefined };
        }
        const catalog = await this.catalog(signal);
        const features = new Map(catalog.filter(item => scene.places.some(place => place.location === item.ref.id))
          .map(item => [item.ref.id, { name: item.names.zh, en: item.names.en, kind: item.kind }]));
        return { kind: 'scene', scene, features };
      }
    }
    throw new AtlasError('NOT_FOUND', 'The view has no published map data');
  }

  async listRoutingEditions({ signal }: RequestOptions = {}): Promise<readonly RoutingEdition[]> {
    this.assertUsable(signal);
    if (!this.routing) throw new AtlasError('UNSUPPORTED', 'This atlas release has no route planner');
    const editions = await this.read<readonly RoutingEdition[]>('routing/index.json', signal);
    if (!Array.isArray(editions)) throw new AtlasError('INCOMPATIBLE_VERSION', 'Invalid routing edition index');
    return structuredClone(editions);
  }

  async planRoute(request: RouteRequest): Promise<RouteResult> {
    this.assertUsable(request?.signal);
    const { routeInGraph, validateRouteRequest } = await import('./route-planning.js');
    validateRouteRequest(request);
    const { signal, edition } = request;
    const snapshot = { ...request, modes: request.modes && [...request.modes], prerequisites: request.prerequisites && [...request.prerequisites] };
    const known = await this.listRoutingEditions({ signal });
    if (!known.some(item => item.id === edition)) throw new AtlasError('NOT_FOUND', 'Unknown routing edition ' + edition);
    const graph = await this.read<RouteGraph>('routing/' + edition + '.json', signal);
    this.assertUsable(signal);
    if (graph?.id !== edition || !Array.isArray(graph.nodes) || !Array.isArray(graph.ways)) {
      throw new AtlasError('INCOMPATIBLE_VERSION', 'Invalid routing graph');
    }
    if (edition === 'sword-shield' && this.wyndon) {
      snapshot.prerequisites = (snapshot.prerequisites ?? []).filter(id => id !== 'tower-access');
      if (this.wyndon !== 'locked') snapshot.prerequisites.push('tower-access');
    }
    if (edition === 'black-white' && this.unova) {
      if (![snapshot.from, snapshot.to].every(id => this.includesPlace(id))) {
        throw new AtlasError('NOT_MAPPED', 'Town unavailable in this edition');
      }
      const active = this.unova === 'white' ? 'white-only' : 'black-only';
      snapshot.prerequisites = [...(snapshot.prerequisites ?? []).filter(id => id !== 'white-only' && id !== 'black-only'), active];
      return routeInGraph({ ...graph, ways: graph.ways.map((way: RouteGraph['ways'][number]) => ({ ...way,
        paths: way.paths.filter(path => path.nodes.every(id => this.includesPlace(id))) })) }, snapshot);
    }
    return routeInGraph(graph, snapshot);
  }

  dispose(): void {
    this.disposed = true;
    this.bootstrap = undefined;
    for (const request of this.requests.values()) if (!request.ready) request.controller.abort();
    this.requests.clear();
    this.indexedCatalog = undefined;
    this.spatialByView.clear();
    this.spatialIndexes.clear();
    this.featureByKey.clear();
  }
}
