import { TimeClock, isTimeMode, type TimeMode, type TimeState } from './time-of-day.js';
import { createTimeControls } from './time-controls.js';
import { canonicalLocale, localeTags, localizedName, normalizeMapSearch } from './map-locale.js';
import { mapCopy } from './map-copy.js';
import type { Atlas, AtlasSelection, Region } from './map.js';
import { createBundledClient } from './atlas-client.js';
import { attachAtlas, type MapController } from './atlas-controller.js';
import { AtlasError, viewKey, type AtlasLocale, type AtlasNames, type AtlasTransfer } from './atlas-types.js';
import { exposeAtlasFrame } from './atlas-frame.js';
import { sceneTerrainMaterial, type TileScene } from './scene.js';
import { surfaceColor } from './regional-terrain.js';
import { terrainProfile } from './terrain-appearance.js';
import { scaleBar } from './map-display.js';
import type { RegionalSheet } from './regional.js';

import { element } from './dom.js';
import type { MoveCatalog, Pokedex, Species, SpeciesDetail, Variety } from './pokedex-data.js';
import type * as PokedexDetailModule from './pokedex-detail.js';
import type * as DexNarrationModule from './dex-narration.js';
import { initGitHubStar } from './github-star.js';
import { dexResearchLink, encounterHref, encounterLink, type EncounterLink } from './encounter-data.js';
import type { EncounterFocus, EncounterPanel } from './encounters.js';

const REGION_ORDER = ['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea'];
const LAYER_GROUPS = {
  inset: '局部图层', era: '历史时期', portal: '异空间', work: '作品与其他地区', announced: '已公布舞台',
};
const PLACE_KINDS: Record<string, string> = { city: '城市', town: '城镇', route: '道路', landmark: '地标', waterfall: '瀑布', settlement: '城镇', facility: '设施', connector: '通道', transport: '换乘' };
const CONNECTION_KINDS: Record<string, string> = {
  land: '陆路', surf: '冲浪', cave: '洞内通道', ferry: '水路', air: '空路', portal: '传送',
};
type RegionalMap = { id: string; names: AtlasNames; edition: string; regions: readonly string[] };
let regionalMaps: RegionalMap[] = [];

function regionalMapFor(regionId: string): RegionalMap | undefined {
  return regionalMaps.find(({ regions }) => regions.some(id => id === regionId));
}

const GENERATIONS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
const PAGE_SIZE = 36;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

function sourceLink(url: string, label: string): HTMLAnchorElement {
  const link = element('a', 'reference-link', label);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

async function fetchAsset(url: string): Promise<Response> {
  const response = await fetch(new URL(url, import.meta.url));
  if (!response.ok) throw new Error(`Could not load ${url}: ${response.status}`);
  return response;
}

async function fetchJson<T>(url: string): Promise<T> {
  return (await fetchAsset(url)).json() as Promise<T>;
}

const mapView = byId('map-view');
const dexView = byId('dex-view');
const languageInput = byId<HTMLSelectElement>('map-language');
const mapNav = byId('map-nav');
const dexNav = byId('dex-nav');
const canvas = byId<HTMLCanvasElement>('atlas-canvas');
const minimap = byId<HTMLCanvasElement>('atlas-minimap');
const mapStatus = byId('map-status');
const mapWorkStatus = byId('map-work-status');
const regionIndex = byId('region-index');
const regionChoices = byId('region-choices');
const regionPreview = byId('region-preview');
const regionLayers = byId('region-layers');
const coreLayers = byId<HTMLButtonElement>('core-layers');
const extraLayers = byId<HTMLButtonElement>('extra-layers');
const zoomIn = byId<HTMLButtonElement>('zoom-in');
const zoomOut = byId<HTMLButtonElement>('zoom-out');
const resetMap = byId<HTMLButtonElement>('reset-map');
const mapAids = byId('map-aids');
const mapAidsToggle = byId<HTMLButtonElement>('map-aids-toggle');
const mapScale = byId('map-scale');
const mapScaleLabel = byId('map-scale-label');
const mapScaleLine = byId('map-scale-line');
const frameTitle = byId('map-focus-title');
const mapContext = byId('map-context');
const mapContextLabel = byId('map-context-label');
const mapContextSource = byId<HTMLButtonElement>('map-context-source');
const mapContextLinks = byId('map-context-links');
let sourcesForContext: readonly string[] = [];
let contextKey = '';
let contextRevision = 0;

const worldLegend = byId('world-legend');
const sceneLegend = byId('scene-legend');
const regionalLegend = byId('regional-legend');
const layersPanel = byId('view-layers');
const terrainLegend = byId('terrain-legend');
const mapLegend = byId<HTMLDetailsElement>('map-legend');
const searchField = byId<HTMLInputElement>('dex-search');
const generationField = byId<HTMLSelectElement>('dex-generation');
const typeField = byId<HTMLSelectElement>('dex-type');
const clearFilters = byId<HTMLButtonElement>('clear-filters');
const dexNotice = byId('dex-notice');
const dexLayout = byId('dex-layout');
const dexList = byId<HTMLUListElement>('dex-list');
const dexDetail = byId('dex-detail');
const dexEnd = byId('dex-end');
const dexBrowse = byId<HTMLButtonElement>('dex-browse');
const narrowLayout = window.matchMedia('(max-width: 760px)');

let atlas: Atlas | undefined;
let regionById = new Map<string, Region>();
const exteriorNames = new Map<string, { name: string; en: string }>();
let scenes: readonly TileScene[] = [];
let map: MapController | undefined;
const atlasClient = createBundledClient();
const ecologyToggle = byId<HTMLButtonElement>('ecology-toggle');
const mapEcology = byId('map-ecology');
let ecologyPanel: EncounterPanel | undefined;
let ecologyRevision = 0;
let ecologyOpen = false;
let encounterFocus: EncounterFocus | undefined;
let dexDistribution: EncounterPanel | undefined;
let mapLoading = false;
let selectedRegion: Region | undefined;
let selectedPlaceId: string | undefined;
let activeScene: TileScene | undefined;
let currentSurfaceId: string | undefined;
let activeRegional: RegionalSheet | undefined;
let activeLayers: 'core' | 'extra' = 'core';
let pokedex: Pokedex | undefined;
let pokedexLoading = false;
let speciesById = new Map<number, Species>();
let moveCatalog: Promise<MoveCatalog> | undefined;
let detailRequest: AbortController | undefined;
let selectedSpecies: Species | undefined;
let selectedVarietyId: number | undefined;
let dexDetailUi: typeof PokedexDetailModule | undefined;
let dexNarrationUi: typeof DexNarrationModule | undefined;
let entryNarration: ReturnType<typeof DexNarrationModule.makeEntryNarration> | undefined;

function speciesIdFromHash(hash: string): number | undefined {
  const match = /^#pokedex\/(\d+)(?:\?.*)?$/.exec(hash);
  return match ? Number(match[1]) : undefined;
}
const dexHref = (id: number) => `#pokedex/${id}`;
let dexResults: Species[] = [];
let view: 'map' | 'dex' = 'map';

const languageParam = canonicalLocale(new URLSearchParams(location.search).get('lang'));
let language: AtlasLocale = languageParam ?? 'zh';
if (!languageParam) {
  try { language = canonicalLocale(localStorage.getItem('pokeco-map-language')) ?? 'zh'; } catch { /* Storage is optional. */ }
}

const t = (key: string, layer = 'ui') => mapCopy(key, map?.language(layer) ?? language);

function initialTime(): { mode: TimeMode; enabled: boolean } {
  let mode: TimeMode = 'day';
  let enabled = false;
  try {
    const saved = JSON.parse(localStorage.getItem('pokeco-map-time') ?? 'null');
    if (isTimeMode(saved?.mode)) mode = saved.mode;
    if (typeof saved?.enabled === 'boolean') enabled = saved.enabled;
  } catch { /* Storage is optional. */ }
  const params = new URLSearchParams(location.search);
  const time = params.get('time');
  if (isTimeMode(time)) { mode = time; enabled = true; }
  if (params.get('lighting') === '0' || params.get('lighting') === '1') enabled = params.get('lighting') === '1';
  const link = encounterLink(location.hash) ?? dexResearchLink(location.hash).link;
  if (link.time) { mode = link.time; enabled = link.lighting ?? true; }
  else if (link.lighting !== undefined) enabled = link.lighting;
  return { mode, enabled };
}

const timePreference = initialTime();
let syncingTime = false;
let syncingRouteTime = false;
const demoClock = new TimeClock(timePreference.mode, timePreference.enabled, applyTime);
const lightingControls = createTimeControls(byId('map-lighting-controls'), (mode, enabled) => demoClock.set(mode, enabled));
function applyTime(time: TimeState): void {
  try { localStorage.setItem('pokeco-map-time', JSON.stringify({ mode: time.mode, enabled: time.enabled })); } catch { /* Storage is optional. */ }
  lightingControls.refresh(time, t);
  if (map) {
    syncingTime = true;
    try {
      map.setTimeOfDay(time.mode);
      if (map.getTimeOfDay().enabled !== time.enabled) map.setLightingEnabled(time.enabled);
    } finally { syncingTime = false; }
  }
  if (!syncingRouteTime) {
    ecologyPanel?.setTimeState(time);
    dexDistribution?.setTimeState(time);
  }
}
lightingControls.refresh(demoClock.get(), t);

const mapName = (id: string, names: AtlasNames | { name: string; en: string }, layer = 'places') =>
  map?.name(id, names, layer) ?? localizedName(names, language);
const regionName = (region: Region) => mapName(region.id, region, 'regions');

function applyMapLanguage(): void {
  const locale = map?.language() ?? language;
  languageInput.value = language;
  document.documentElement.lang = localeTags[locale];
  document.title = t('Pokéco · 宝可梦世界地图');
  lightingControls.refresh(demoClock.get(), t);
  for (const item of document.querySelectorAll<HTMLElement>('[data-map-text], [data-map-title], [data-map-aria]')) {
    const { mapText, mapTitle, mapAria } = item.dataset;
    const route = item.closest<HTMLElement>('[data-regional-route], [data-scene-route]');
    const mode = route?.dataset.regionalRoute ?? route?.dataset.sceneRoute;
    const layer = mode ? 'route:' + mode : 'ui';
    if (mapText) item.textContent = t(mapText, layer);
    if (mapTitle) item.title = t(mapTitle, layer);
    if (mapAria) item.setAttribute('aria-label', t(mapAria, layer));
  }
}

function refreshMapLanguage(): void {
  const search = regionPreview.querySelector<HTMLInputElement>('.region-search')?.value ?? '';
  const directoryOpen = regionPreview.querySelector<HTMLDetailsElement>('.layer-directory')?.open;
  const scroll = regionIndex.scrollTop;
  applyMapLanguage();
  dexDistribution?.setLanguage(language);
  entryNarration?.setLanguage(language);
  if (!map) { mapStatus.textContent = t('正在载入地图…'); return; }
  renderRegions(false);
  renderMapView();
  if (directoryOpen) regionPreview.querySelector<HTMLDetailsElement>('.layer-directory')?.setAttribute('open', '');
  const replacement = regionPreview.querySelector<HTMLInputElement>('.region-search');
  if (search && replacement) {
    replacement.value = search;
    replacement.dispatchEvent(new Event('input'));
  }
  regionIndex.scrollTop = scroll;
}

languageInput.addEventListener('change', () => {
  language = canonicalLocale(languageInput.value) ?? 'zh';
  try { localStorage.setItem('pokeco-map-language', language); } catch { /* Storage is optional. */ }
  const url = new URL(location.href);
  url.searchParams.set('lang', language);
  history.replaceState(history.state, '', url);
  if (map) map.setLocale(language);
  else refreshMapLanguage();
});
applyMapLanguage();

function mapRegion(region = selectedRegion): Region | undefined {
  while (region && !region.placement) {
    region = region.parent ? regionById.get(region.parent) : undefined;
  }
  return region;
}

function cancelRegionalRequest(): void {
  map?.cancelPending();
  if (map) mapStatus.hidden = true;
}

function drawRegionSelection(): void {
  cancelRegionalRequest();
  const mapped = mapRegion();
  activeScene = undefined;
  activeRegional = undefined;
  if (map && map.getState().view.kind !== 'world') map.showWorld();
  map?.renderer.setRegion(mapped?.id ?? null);
  frameTitle.textContent = mapped ? regionName(mapped) : '';
  sceneLegend.hidden = true;
  updateMapLegend();
  canvas.setAttribute('aria-label', mapped ? regionName(mapped)
    : t('宝可梦世界示意地图。可用旁边的地区索引选择地区。'));
}

const TERRAIN_NAMES: Record<string, string> = {
  ocean: '外海', shallows: '浅海', deep_sea: '潜水深水区', seabed: '海床', water: '水域', lake: '湖泊',
  lagoon: '火山口海水', land: '陆地', grass: '草地', lowland: '低地', tropical: '热带草地',
  cold_grass: '寒地草原', dry_grass: '干燥草地', forest: '森林', mountain: '山地', foothill: '丘陵',
  summit: '山顶', cliff: '峭壁', snow: '雪地', sand: '沙地', marsh: '湿地', volcanic: '火山地带',
  basin: '盆地', city: '建成区', roof: '屋顶', cavefloor: '洞内地面', chasm: '深渊',
  crystal: '晶体', ether: '异空间晶体', void: '虚空',
};
let legendContext = '';
let legendModes = new Set<string>();

function renderLayerControls(): void {
  if (!map) return;
  const old = new Map(Array.from(layersPanel.querySelectorAll<HTMLInputElement>('input[data-layer]'),
    input => [input.dataset.layer!, input]));
  for (const layer of map.listLayers()) {
    const visible = !layer.id.startsWith('route:') || legendModes.has(layer.id.slice(6));
    const previous = old.get(layer.id);
    const name = localizedName(layer.names, map.language(layer.id));
    if (previous) {
      previous.closest('label')!.hidden = !visible;
      previous.checked = layer.visible !== false;
      previous.nextSibling!.textContent = name;
      old.delete(layer.id);
    } else {
      const label = element('label', layer.parent ? 'sub-layer' : '');
      label.hidden = !visible;
      const checkbox = element('input');
      checkbox.type = 'checkbox';
      checkbox.dataset.layer = layer.id;
      checkbox.checked = layer.visible !== false;
      checkbox.addEventListener('change', () => map?.setLayerVisibility(layer.id, checkbox.checked));
      label.append(checkbox, document.createTextNode(name));
      layersPanel.append(label);
    }
  }
  for (const input of old.values()) input.closest('label')?.remove();
}

function updateMapLegend(force = false): void {
  if (!map) return;
  const key = map.getState().view;
  const ids = key.kind === 'world' ? map.renderer.visibleWorldRoads() : [];
  const shownScene = activeScene ?? (key.kind === 'world' ? map.renderer.focusedSurfaceDetail() : undefined);
  const context = [viewKey(key), shownScene?.id, ...ids].join(',');
  if (!force && context === legendContext) return;
  legendContext = context;
  const sheets = ids.flatMap(id => {
    const sheet = map?.data.worldSheets.find(layer => layer.id === id)?.sheet;
    return sheet ? [{ id, sheet }] : [];
  });
  if (key.kind === 'region' && activeRegional) sheets.push({ id: key.sheetId, sheet: activeRegional });
  const style = map.data.terrainStyle;
  const hidden = new Set(map.listLayers().filter(layer => layer.visible === false).map(layer => layer.id));
  legendModes = new Set(sheets.flatMap(({ sheet }) => [
    ...sheet.segments.map(segment => segment.mode), ...(sheet.dive_points.length ? ['dive'] : []),
  ]));
  if (shownScene) for (const route of shownScene.routes) legendModes.add(route.kind);
  worldLegend.hidden = key.kind !== 'world' || Boolean(shownScene) || sheets.length > 0;
  regionalLegend.hidden = !sheets.length;
  sceneLegend.hidden = !shownScene;
  for (const item of mapLegend.querySelectorAll<HTMLElement>('[data-key-layer]')) {
    item.hidden = hidden.has(item.dataset.keyLayer!);
  }
  for (const item of [...regionalLegend.querySelectorAll<HTMLElement>('[data-regional-route]'),
    ...sceneLegend.querySelectorAll<HTMLElement>('[data-scene-route]')]) {
    const mode = (item.dataset.regionalRoute ?? item.dataset.sceneRoute)!;
    const layerMode = shownScene && !activeScene && mode === 'land' ? 'walk' : mode;
    item.hidden = !legendModes.has(mode) || hidden.has('routes') || hidden.has('route:' + layerMode);
  }
  const coordinateNote = sceneLegend.querySelector<HTMLElement>('[data-scene-coordinate]')!;
  const record = map.views.find(item => viewKey(item.view) === viewKey(key));
  coordinateNote.textContent = shownScene && !activeScene ? (map.views.some(item => item.view.kind === 'scene'
    && item.view.sceneId === shownScene.id && item.surfaceDetail?.kind === 'inset') ? t('独立地图插图') : t('与地表共用坐标'))
    : record?.coordinates ? t('与地表共用坐标')
    : activeScene?.layer === 'otherworld' ? t('独立坐标 · 通过传送口返回') : t('局部格坐标');
  const colors = new Map<string, string>();
  function add(material: string, fallback?: string): void {
    const color = style?.materials[material]?.fill ?? fallback;
    if (color) colors.set(material, color);
  }
  if (!hidden.has('terrain')) {
    for (const { id, sheet } of sheets) {
      add('ocean', surfaceColor('ocean'));
      const profile = terrainProfile(style, 'sheet:' + id);
      for (const { terrain } of sheet.layers) {
        add(terrain === 'land' ? profile.land ?? terrain : terrain, surfaceColor(terrain));
      }
    }
    if (shownScene) {
      add(shownScene.layer === 'underwater' ? 'deep_sea' : 'ocean');
      for (const { terrain } of shownScene.layers) add(sceneTerrainMaterial(shownScene, terrain));
    }
  }
  terrainLegend.hidden = colors.size === 0;
  terrainLegend.replaceChildren(...Array.from(colors, ([material, color]) => {
    const swatch = element('span', 'legend-water');
    swatch.setAttribute('aria-hidden', 'true');
    swatch.style.backgroundColor = color;
    const item = element('li');
    item.dataset.terrain = material;
    item.append(swatch, document.createTextNode(t(TERRAIN_NAMES[material] ?? material, 'terrain:' + material)));
    return item;
  }));
  renderLayerControls();
}

function renderScaleBar(): void {
  if (!map || mapAids.hidden || mapView.hidden) return;
  const { view, camera } = map.getState();
  const renderer = map.renderer;
  const bar = scaleBar(renderer.fitScale * camera.scale * renderer.referenceUnitSize);
  mapScale.hidden = !bar;
  if (!bar) return;
  const label = bar.distance + ' ' + t(view.kind === 'world' ? '图集单位' : '格');
  const width = Math.round(bar.width) + 'px';
  if (mapScaleLabel.textContent !== label) mapScaleLabel.textContent = label;
  if (mapScaleLine.style.width !== width) mapScaleLine.style.width = width;
}

byId<HTMLButtonElement>('map-context-directory').addEventListener('click', () => {
  const selected = regionIndex.querySelector<HTMLElement>('[data-region][aria-pressed="true"]');
  (selected ?? regionIndex.querySelector<HTMLElement>('[data-region]'))?.focus();
  regionIndex.scrollIntoView({ block: 'nearest' });
});
mapContextSource.addEventListener('click', async () => {
  const opening = mapContextLinks.hidden;
  const revision = ++contextRevision;
  mapContextLinks.hidden = !opening;
  mapContextSource.setAttribute('aria-expanded', String(opening));
  if (!opening || !map) return;
  const selection = map.getState().selection;
  const reference = selection?.namespace === 'pokeco' && selection.id.includes('/') ? selection : undefined;
  const local = sourcesForContext;
  const exact = reference ? (await atlasClient.getFeature(reference).catch(() => undefined))?.sources : undefined;
  if (revision !== contextRevision) return;
  const links = [...new Set([...(exact ?? []), ...local])];
  mapContextLinks.replaceChildren(...links.map(url => sourceLink(url, new URL(url).hostname + new URL(url).pathname.replaceAll('_', ' '))));
});

function renderMapCoverage(): void {
  if (!map) return;
  renderScaleBar();
  const { view, camera, selection } = map.getState();
  const renderer = map.renderer;
  const nearFieldScale = camera.scale >= renderer.maxCameraScale * 0.64;
  const regionId = selectedRegion?.role === 'region' ? selectedRegion.id : undefined;
  const surface = view.kind === 'world' ? renderer.focusedSurfaceDetail() : undefined;
  const town = renderer.focusedTownExterior();
  if (currentSurfaceId !== surface?.id) {
    currentSurfaceId = surface?.id;
    for (const button of regionPreview.querySelectorAll<HTMLElement>('[data-scene-detail]')) {
      if (button.dataset.sceneDetail === currentSurfaceId) button.setAttribute('aria-current', 'location');
      else button.removeAttribute('aria-current');
    }
  }

  const region = mapRegion();
  const focusId = selection?.namespace === 'pokeco' ? selection.id : undefined;
  const scene = activeScene ?? (surface && (!region || surface.regions.includes(region.id))
    ? scenes.find(item => item.id === surface.id) : undefined);
  const sheet = activeRegional ?? map.data.worldSheets.find(item => item.sheet.regions.includes(region?.id ?? ''))?.sheet;
  const sheetPlace = focusId && sheet?.places.find(item => item.id === focusId);
  const scenePlace = focusId && scene?.featureLabels?.[focusId];
  const regionPlace = selectedPlaceId && selectedRegion?.locations.find(item => item.id === selectedPlaceId);
  const selectionName = focusId && (sheetPlace ? mapName(focusId, { en: sheetPlace.en, name: sheetPlace.name })
    : scenePlace ? mapName(focusId, scenePlace) : undefined);
  if (view.kind === 'world') {
    const placeName = encounterFocus ? localizedName(encounterFocus.names, map.language('places'))
      : selectionName || (town && townName(town)) || (regionPlace && selectedRegion
        && mapName(selectedRegion.id + '/' + selectedPlaceId, regionPlace));
    const title = placeName ? [region && regionName(region), placeName].filter(Boolean).join(' · ')
      : scene ? mapName(scene.id, scene, 'scenes') : region ? regionName(region) : '';
    if (frameTitle.textContent !== title) frameTitle.textContent = title;
    updateMapLegend();
  }
  const active = view.kind !== 'world' || Boolean(region || scene || town);
  mapContext.hidden = !active;
  if (active) {
    const coverage = scene ? '示意几何' : selectedRegion?.coverage === 'catalogued' ? '资料待核' : '示意几何';
    const sharedDetail = scene && map.data.surfacePatches?.some(patch => patch.sceneId === scene.id && patch.kind === 'surface');
    const layer = scene?.layer === 'underwater' ? '水下图层' : scene?.layer === 'underground' ? '地下图层'
      : scene?.layer === 'crater' ? '巨坑图层' : scene?.layer === 'otherworld' ? '异空间图层'
        : sharedDetail ? '连续地表详图' : scene ? '独立地图' : nearFieldScale ? '近景' : '地区图';
    const label = [scene?.edition ?? sheet?.edition, view.kind !== 'world' && selectionName, t(layer), t(coverage)]
      .filter(Boolean).join(' · ');
    if (mapContextLabel.textContent !== label) mapContextLabel.textContent = label;
  }
  const sourceKey = [viewKey(view), scene?.id, selectedRegion?.id, focusId].join('/');
  if (contextKey !== sourceKey) {
    contextKey = sourceKey;
    ++contextRevision;
    sourcesForContext = scene?.sources ?? (sheetPlace && sheetPlace.url ? [sheetPlace.url] : selectedRegion?.source ? [selectedRegion.source] : []);
    mapContextSource.hidden = !sourcesForContext.length && !focusId?.includes('/');
    mapContextSource.setAttribute('aria-expanded', 'false');
    mapContextLinks.hidden = true;
    mapContextLinks.replaceChildren();
  }
  const needsNetwork = view.kind === 'world' && regionId && camera.scale >= 3 && !regionalMapFor(regionId);
  const needsDetail = view.kind === 'region' && nearFieldScale
    || view.kind === 'world' && !surface && regionId && renderer.worldDetailVisible(regionId);
  const message = town ? '' : needsNetwork ? t('示意地形 · 路网待绘') : needsDetail ? t('局部详图施工中') : '';
  if (mapWorkStatus.textContent !== message) mapWorkStatus.textContent = message;
  mapWorkStatus.hidden = !message;
}

function renderMapView(): void {
  if (!map) return;
  const current = map.currentData();
  activeRegional = current.kind === 'region' ? current.sheet : undefined;
  activeScene = current.kind === 'scene' ? current.scene : undefined;
  encounterFocus = undefined;
  updateEcologyVisibility();
  const { view: key, selection } = map.getState();
  if (key.kind === 'world' && selection?.namespace === 'pokeco') {
    const [regionId, placeId] = selection.id.split('/');
    selectedRegion = regionById.get(regionId);
    selectedPlaceId = placeId;
  }
  const record = map.views.find(item => viewKey(item.view) === viewKey(key));
  const region = mapRegion();
  const name = record && localizedName(record.names, map.language(key.kind === 'world' ? 'regions' : 'scenes'));
  frameTitle.textContent = current.kind === 'world' ? (region ? regionName(region) : '') : (name ?? '');
  canvas.setAttribute('aria-label', name ?? t('宝可梦世界示意地图。可用旁边的地区索引选择地区。'));
  updateMapLegend(true);
  renderRegionPreview();
  renderMapCoverage();
}

async function openScene(scene: TileScene, focus?: AtlasSelection): Promise<void> {
  if (!map) return;
  encounterFocus = undefined;
  cancelRegionalRequest();
  try {
    const metadata = map.views.find(({ view }) => view.kind === 'scene' && view.sceneId === scene.id);
    if (metadata?.surfaceDetail) {
      if (map.getState().view.kind !== 'world') map.showWorld();
      map.focusSurfaceDetail(scene.id);
      if (narrowLayout.matches) canvas.scrollIntoView({ block: 'nearest' });
    } else {
      await map.setView({ kind: 'scene', sceneId: scene.id });
      if (focus?.placeId) map.renderer.focusPlace(focus.regionId, focus.placeId);
    }
    canvas.focus({ preventScroll: true });
  } catch (error) {
    if (error instanceof AtlasError && error.code === 'ABORTED') return;
    loadingError(mapStatus, t('详图载入失败。'), () => openScene(scene, focus));
  }
}

function openWorldSheet(edition: RegionalMap, regionId = edition.regions[0]): void {
  if (!map) return;
  encounterFocus = undefined;
  const region = regionById.get(regionId);
  if (!region) return;
  selectedRegion = region;
  selectedPlaceId = undefined;
  activeLayers = 'core';
  drawRegionSelection();
  map.renderer.focusWorldSheet(edition.id);
  map.setSelection({ namespace: 'pokeco', id: regionId });
  renderRegions();
  canvas.focus({ preventScroll: true });
}

function transferFor(target: AtlasSelection) {
  if (!map || !target.placeId) return;
  const choices = map.transferChoices({ namespace: 'pokeco', id: target.regionId + '/' + target.placeId });
  return choices.length === 1 ? choices[0] : undefined;
}

async function followMapTransfer(transfer: AtlasTransfer): Promise<void> {
  try {
    if (!map) return;
    encounterFocus = undefined;
    await map.followTransfer(transfer.id);
    const destination = transfer.to.view;
    if (map.getState().view.kind === 'world' && destination.kind === 'scene' && map.views.some(record =>
      viewKey(record.view) === viewKey(destination) && record.surfaceDetail?.kind === 'inset')) {
      const [region, place] = transfer.to.feature.id.split('/');
      selectedRegion = regionById.get(region);
      selectedPlaceId = place;
      activeLayers = 'extra';
      renderRegions();
    }
    mapStatus.hidden = true;
    canvas.focus({ preventScroll: true });
    if (narrowLayout.matches) canvas.scrollIntoView({ block: 'nearest' });
  } catch (error) {
    if (!(error instanceof AtlasError && error.code === 'ABORTED')) {
      loadingError(mapStatus, t('地图转场失败。'), () => followMapTransfer(transfer));
    }
  }
}

function layerLinks(regionId?: string, sceneIds?: ReadonlySet<string>, preferredFeature?: string): HTMLElement | undefined {
  const transfers = map?.availableTransfers() ?? [];
  const named = new Set(transfers.filter(item => item.names).map(item => item.from.feature.id));
  const rows = transfers.filter(item => (!regionId || item.from.feature.id.split('/')[0] === regionId)
    && (!sceneIds || (item.to.view.kind === 'scene' && sceneIds.has(item.to.view.sceneId)))
    && (item.names || !named.has(item.from.feature.id)));
  if (!rows.length) return;
  if (preferredFeature) rows.sort((a, b) =>
    Number(b.from.feature.id === preferredFeature) - Number(a.from.feature.id === preferredFeature));
  const section = element('section', 'region-subsection');
  section.append(element('h4', '', t(activeScene || rows.every(transfer => transfer.mode === 'elevator') ? '入口与出口' : '水下、地下与异空间')));
  for (const transfer of rows) {
    const to = map?.views.find(view => viewKey(view.view) === viewKey(transfer.to.view));
    const [region] = transfer.from.feature.id.split('/');
    const title = transfer.names ? localizedName(transfer.names, map?.language('routes') ?? language)
      : activeScene?.layer ? t('返回地表') : to ? localizedName(to.names, map?.language('scenes') ?? language) : t('进入相连地图');
    const button = element('button', 'region-choice scene-choice layer-transfer');
    button.type = 'button';
    button.dataset.transfer = transfer.id;
    const sourceRegion = regionById.get(region);
    button.append(element('strong', '', title), element('small', '', !regionId && !activeScene?.layer && sourceRegion
      ? regionName(sourceRegion) : to ? localizedName(to.names, map?.language('scenes') ?? language) : ''));
    button.addEventListener('click', () => void followMapTransfer(transfer));
    section.append(button);
  }
  return section;
}

function regionalButton(edition: RegionalMap): HTMLButtonElement {
  const button = element('button', 'region-choice scene-choice');
  button.type = 'button';
  button.disabled = !map;
  button.append(element('strong', '', localizedName(edition.names, map?.language('scenes') ?? language) + ' · ' + t('线路示意')), element('small', '', edition.edition));
  button.addEventListener('click', () => {
    openWorldSheet(edition);
    if (narrowLayout.matches) canvas.scrollIntoView({ block: 'nearest' });
  });
  return button;
}

function townName(townId: string): string | undefined {
  const place = exteriorNames.get(townId);
  return place && mapName(townId, place, 'places');
}

function focusTown(townId: string): void {
  if (!map) return;
  encounterFocus = undefined;
  cancelRegionalRequest();
  map.focusTownExterior(townId);
  canvas.focus({ preventScroll: true });
  if (narrowLayout.matches) canvas.scrollIntoView({ block: 'nearest' });
}

function townExteriorLinks({ regionId, sheetId }: { regionId?: string; sheetId?: string } = {}): HTMLElement | undefined {
  const all = map?.data.townBuildings ?? [];
  const towns = regionId ? all.filter(town => town.townId.startsWith(regionId + '/'))
    : sheetId ? all.filter(town => town.sheetId === sheetId) : all.slice(0, 2);
  if (!towns.length) return;
  const section = element('section', 'region-subsection town-exterior-links');
  section.append(element('h4', '', t('城镇建筑')));
  for (const { townId } of towns) {
    const title = townName(townId);
    if (!title) continue;
    const button = element('button', 'region-choice scene-choice', title);
    button.type = 'button';
    button.dataset.townExterior = townId;
    button.addEventListener('click', () => focusTown(townId));
    section.append(button);
  }
  return section;
}

function sceneButton(scene: TileScene): HTMLButtonElement {
  const button = element('button', 'region-choice scene-choice');
  button.type = 'button';
  button.disabled = !map;
  const view = map?.views.find(item => item.view.kind === 'scene' && item.view.sceneId === scene.id);
  const name = view ? localizedName(view.names, map?.language('scenes') ?? language) : mapName(scene.id, scene, 'scenes');
  button.append(element('strong', '', (map?.language('scenes') ?? language) === 'zh' ? name + t('详图') : name), element('small', '', scene.edition));
  button.dataset.sceneDetail = scene.id;
  if (currentSurfaceId === scene.id) button.setAttribute('aria-current', 'location');
  button.addEventListener('click', () => void openScene(scene));
  return button;
}

function returnToOverview(): void {
  encounterFocus = undefined;
  const hasSelection = Boolean(selectedRegion || activeScene || activeRegional);
  selectedRegion = undefined;
  selectedPlaceId = undefined;
  map?.showWorld();
  drawRegionSelection();
  map?.renderer.reset();
  if (hasSelection) renderRegionPreview();
  canvas.focus({ preventScroll: true });
}

function returnFromMap(): void {
  if (activeScene?.layer && map?.canGoBack()) {
    void map.goBack().then(() => canvas.focus({ preventScroll: true }), error => {
      if (!(error instanceof AtlasError && error.code === 'ABORTED')) {
        loadingError(mapStatus, t('返回上一视图失败。'), returnFromMap);
      }
    });
  } else returnToOverview();
}

function sceneFor({ regionId, placeId }: AtlasSelection): TileScene | undefined {
  return scenes.find(scene => !scene.layer && (placeId
    ? scene.places.some(place => place.location === regionId + '/' + placeId)
    : scene.regions.includes(regionId)));
}

function selectMapTarget(target: AtlasSelection, open = false): void {
  encounterFocus = undefined;
  const { regionId, placeId } = target;
  const region = regionById.get(regionId);
  if (!region) return;
  if (placeId) ecologyPanel?.featureSelected(regionId + '/' + placeId);
  const regionChanged = selectedRegion !== region;
  const layer = region.role === 'region' ? 'core' : 'extra';
  const layersChanged = activeLayers !== layer;
  const transfer = open ? transferFor(target) : undefined;
  if (transfer && map) {
    void followMapTransfer(transfer);
    return;
  }
  const townId = target.regionId + '/' + target.placeId;
  if (open && map && map.getState().view.kind !== 'scene' && map.data.townBuildings?.some(item => item.townId === townId)) {
    focusTown(townId);
    return;
  }
  const scene = open ? sceneFor(target) : undefined;
  const edition = open && !placeId ? regionalMapFor(regionId) : undefined;
  selectedRegion = region;
  selectedPlaceId = placeId;
  activeLayers = layer;
  if (edition) {
    openWorldSheet(edition, regionId);
    return;
  } else if (scene && activeScene !== scene) {
    void openScene(scene, target);
  } else if (!activeRegional && (!activeScene || (placeId && !activeScene.places.some(place => place.location === `${regionId}/${placeId}`)))) {
    drawRegionSelection();
    if (!placeId) map?.renderer.focusRegion(undefined, open);
  }
  if (placeId && (!scene || activeScene === scene)) map?.renderer.focusPlace(regionId, placeId, open && !scene);
  if (layersChanged) {
    if (!activeRegional) regionIndex.scrollTop = 0;
    renderRegions();
  } else if (regionChanged && !activeRegional) {
    renderRegionPreview();
  }
  updatePlaceSelection();
  const id = placeId ? regionId + '/' + placeId : regionId;
  if (map?.renderer.featurePoint(id)) map.setSelection({ namespace: 'pokeco', id });
  renderMapCoverage();
}

function onDetailActivation(control: HTMLButtonElement, open: () => void): void {
  control.setAttribute('aria-keyshortcuts', 'Enter');
  control.addEventListener('dblclick', open);
  control.addEventListener('keydown', event => {
    if (event.key !== 'Enter') return;
    event.preventDefault();
    if (!event.repeat) open();
  });
}

function bindMapRow(button: HTMLButtonElement, target: AtlasSelection): void {
  button.addEventListener('click', () => {
    const focused = document.activeElement === button;
    selectMapTarget(target);
    if (focused && !button.isConnected && target.placeId) {
      const selector = `button[data-place="${CSS.escape(target.placeId)}"][data-place-region="${CSS.escape(target.regionId)}"]`;
      regionPreview.querySelector<HTMLButtonElement>(selector)?.focus({ preventScroll: true });
    }
    if (narrowLayout.matches) canvas.scrollIntoView({ block: 'nearest' });
  });
  if (transferFor(target) || sceneFor(target)) onDetailActivation(button, () => selectMapTarget(target, true));
}

function regionButton(region: Region): HTMLButtonElement {
  const button = element('button', 'region-choice');
  button.type = 'button';
  button.dataset.region = region.id;
  button.setAttribute('aria-pressed', String(region === selectedRegion));
  button.setAttribute('aria-controls', 'region-preview');
  const name = regionName(region);
  button.append(element('strong', '', name));
  if (name !== region.en) button.append(element('small', '', region.en));
  button.addEventListener('click', () => {
    selectMapTarget({ regionId: region.id });
    if (narrowLayout.matches && region.placement) canvas.scrollIntoView({ block: 'nearest' });
  });
  if (sceneFor({ regionId: region.id }) || regionalMapFor(region.id)) onDetailActivation(button, () => {
    selectMapTarget({ regionId: region.id }, true);
    canvas.scrollIntoView({ block: 'nearest' });
  });
  return button;
}

function regionConnections(region: Region): HTMLElement | undefined {
  if (!atlas) return;
  const connections = atlas.links.filter(link => [link.from, link.to].some(place => place.startsWith(`${region.id}/`)));
  if (!connections.length) return;
  const container = element('div', 'region-subsection');
  const list = element('ul', 'region-list');
  const placeName = (key: string) => {
    const [regionId, placeId] = key.split('/');
    const place = regionById.get(regionId)?.locations.find(item => item.id === placeId);
    return place ? mapName(key, place) : key;
  };
  for (const link of connections) {
    const label = `${placeName(link.from)} ↔ ${placeName(link.to)}`;
    const item = element('li', 'place-row');
    item.append(sourceLink(link.source, label), element('span', 'place-kind', t(CONNECTION_KINDS[link.kind] ?? link.kind)));
    list.append(item);
  }
  container.append(element('h4', '', t('已核实通路')), list);
  return container;
}

function regionDetail(region: Region): HTMLElement {
  const card = element('section', 'region-detail');
  card.append(element('h3', '', regionName(region)));

  if (region.placement) {
    const list = element('ul', 'region-list');
    for (const place of region.locations) {
      const item = element('li', 'place-row');
      const button = element('button', 'place-choice');
      button.type = 'button';
      button.disabled = !map;
      button.dataset.place = place.id;
      button.setAttribute('aria-pressed', String(place.id === selectedPlaceId));
      const names = element('span', 'place-names');
      const id = place.id.includes('/') ? place.id : region.id + '/' + place.id;
      const title = mapName(id, place, place.kind === 'route' ? 'routes' : 'places');
      names.append(element('strong', '', title));
      if (title !== place.en) names.append(element('small', '', place.en));
      button.append(names, element('span', 'place-kind', t(PLACE_KINDS[place.kind] ?? place.kind)));
      bindMapRow(button, { regionId: region.id, placeId: place.id });
      item.append(button);
      list.append(item);
    }
    const places = element('div', 'region-subsection');
    places.append(element('h4', '', t('已绘地点')), list);
    const edition = regionalMapFor(region.id);
    if (edition) card.append(regionalButton(edition));
    const towns = !activeScene && townExteriorLinks({ regionId: region.id });
    if (towns) card.append(towns);
    const layers = layerLinks(region.id, undefined, selectedPlaceId ? region.id + '/' + selectedPlaceId : undefined);
    if (layers) card.append(layers);
    for (const scene of scenes.filter(candidate => !candidate.layer && candidate.regions.includes(region.id))) {
      card.append(sceneButton(scene));
    }
    const worldSheet = map?.data.worldSheets.find(({ sheet }) => sheet.regions.includes(region.id));
    card.append(worldSheet && !activeScene ? regionalIndex(worldSheet.sheet) : places);
  } else {
    const portalScenes = region.role === 'portal' && new Set(scenes
      .filter(scene => scene.layer === 'otherworld' && (scene.regions.includes(region.id)
        || scene.places.some(place => place.location === region.parent + '/' + region.id)))
      .map(scene => scene.id));
    const entry = portalScenes ? layerLinks(region.parent ?? undefined, portalScenes) : layerLinks(region.id);
    const workMaps = scenes.filter(scene => !scene.layer && scene.regions.includes(region.id));
    if (workMaps.length) card.append(element('p', 'coverage-copy', t('独立地图 · 示意覆盖')), ...workMaps.map(sceneButton));
    if (entry) card.append(entry);
    else if (!workMaps.length) card.append(element('p', 'coverage-copy', region.role === 'announced'
      ? t('已公布舞台。地区名称、位置和可探索范围待核实。')
      : t('资料索引条目，局部地图与探索路线待绘。')));
    if (region.parent) {
      const parent = regionById.get(region.parent);
      if (parent) {
        const related = element('div', 'region-subsection');
        related.append(element('h4', '', t(parent.placement ? '所属地区' : '上级图层')), regionButton(parent));
        card.append(related);
      }
    }
  }

  const ridges = atlas?.ridges?.filter(ridge => ridge.regions.includes(region.id)) ?? [];
  if (ridges.length) {
    const terrain = element('div', 'region-subsection');
    const list = element('ul', 'region-list');
    for (const ridge of ridges) {
      const item = element('li', 'place-row');
      item.append(sourceLink(ridge.source, mapName('terrain:' + ridge.id, ridge, 'terrain')), element('span', 'place-kind', t('跨区山脉', 'terrain')));
      list.append(item);
    }
    terrain.append(element('h4', '', t('地形', 'terrain')), list);
    card.append(terrain);
  }
  const connections = regionConnections(region);
  if (connections) card.append(connections);
  const children = atlas?.regions.filter(candidate => candidate.parent === region.id) ?? [];
  if (children.length) {
    const layers = element('div', 'region-subsection');
    const grid = element('div', 'region-grid');
    grid.append(...children.map(regionButton));
    layers.append(element('h4', '', t('关联图层')), grid);
    card.append(layers);
  }
  card.append(sourceLink(region.source, t('资料来源')));
  return card;
}

function renderRegions(updatePreview = true): void {
  if (!atlas) return;
  coreLayers.setAttribute('aria-pressed', String(activeLayers === 'core'));
  extraLayers.setAttribute('aria-pressed', String(activeLayers === 'extra'));
  const fragment = document.createDocumentFragment();
  if (activeLayers === 'core') {
    const grid = element('div', 'region-grid');
    const regions = atlas.regions.filter(region => region.role === 'region');
    const order = (region: Region) => {
      const index = REGION_ORDER.indexOf(region.id);
      return index < 0 ? REGION_ORDER.length : index;
    };
    regions.sort((first, second) => order(first) - order(second));
    grid.append(...regions.map(regionButton));
    fragment.append(grid);
  } else {
    for (const [role, label] of Object.entries(LAYER_GROUPS)) {
      const regions = atlas.regions.filter(region => region.role === role);
      if (!regions.length) continue;
      const group = element('section', 'layer-group');
      const grid = element('div', 'region-grid');
      grid.append(...regions.map(regionButton));
      group.append(element('h3', '', t(label)), grid);
      fragment.append(group);
    }
  }
  regionChoices.replaceChildren(fragment);
  if (updatePreview) renderRegionPreview();
}

function regionalIndex(sheet: RegionalSheet): HTMLElement {
  const section = element('section', 'region-subsection');
  const search = element('input', 'region-search');
  search.type = 'search';
  search.placeholder = t('搜索城镇、道路或地标');
  search.setAttribute('aria-label', search.placeholder);
  const collator = new Intl.Collator(localeTags[map?.language('places') ?? language], { numeric: true });
  const places = sheet.places.map(place => ({
    place,
    names: normalizeMapSearch([place.name, place.en, place.id, map?.data.japanese?.[place.id] ?? ''].join(' ')),
    title: mapName(place.id, place, place.kind === 'route' ? 'routes' : 'places'),
  })).sort((a, b) => Number(b.place.kind === 'settlement') - Number(a.place.kind === 'settlement') || collator.compare(a.title, b.title));
  const status = element('p', 'region-search-status');
  status.setAttribute('role', 'status');
  const list = element('ul', 'region-list');
  const renderPlaces = () => {
    const query = normalizeMapSearch(search.value);
    const rows = document.createDocumentFragment();
    for (const { place, names: searchable, title } of places) {
      if (query && !searchable.includes(query)) continue;
      const [regionId, placeId] = place.id.split('/');
      const row = element('li', 'place-row');
      const button = element('button', 'place-choice');
      button.type = 'button';
      button.dataset.place = placeId;
      button.dataset.placeRegion = regionId;
      button.setAttribute('aria-pressed', String(regionId === selectedRegion?.id && placeId === selectedPlaceId));
      const names = element('span', 'place-names');
      names.append(element('strong', '', title));
      if (title !== place.en) names.append(element('small', '', place.en));
      button.append(names, element('span', 'place-kind', t(PLACE_KINDS[place.kind])));
      bindMapRow(button, { regionId, placeId });
      const source = sourceLink(place.url, '↗');
      source.setAttribute('aria-label', title + ' · ' + t('资料来源'));
      row.append(button, source);
      rows.append(row);
    }
    const count = rows.childElementCount;
    list.replaceChildren(rows);
    const currentLocale = map?.language() ?? language;
    const unit = currentLocale === 'zh' ? ' 个地点' : count === 1 && currentLocale === 'en' ? ' place' : t('地点数');
    status.textContent = count ? count + unit : t('未找到匹配的地点');
  };
  section.append(search, status, list);
  search.addEventListener('input', renderPlaces);
  renderPlaces();
  return section;
}

function renderRegionPreview(): void {
  for (const button of regionChoices.querySelectorAll<HTMLButtonElement>('button[data-region]')) {
    button.setAttribute('aria-pressed', String(button.dataset.region === selectedRegion?.id));
  }
  const layered = Boolean(activeScene?.layer);
  regionChoices.hidden = Boolean(activeRegional || layered);
  regionLayers.hidden = Boolean(activeRegional || layered);
  if (activeRegional) {
    const view = map?.getState().view;
    const towns = view?.kind === 'region' && townExteriorLinks({ sheetId: view.sheetId });
    regionPreview.replaceChildren(...(towns ? [towns] : []), regionalIndex(activeRegional));
    const linked = layerLinks();
    if (linked) regionPreview.prepend(linked);
    regionIndex.scrollTop = 0;
  } else if (layered && map) {
    const data = map.currentData();
    if (data.kind === 'scene') {
      const list = element('ul', 'region-list');
      for (const [id, record] of data.features) {
        const [regionId, placeId] = id.split('/');
        const row = element('li');
        const button = element('button', 'place-choice', mapName(id, record));
        button.type = 'button';
        bindMapRow(button, { regionId, placeId });
        row.append(button);
        list.append(row);
      }
      const back = element('button', 'region-choice scene-choice', t('返回上一视图'));
      back.type = 'button';
      back.addEventListener('click', returnFromMap);
      const linked = layerLinks();
      regionPreview.replaceChildren(back);
      if (linked) regionPreview.append(linked);
      regionPreview.append(list);
    }
  } else if (selectedRegion) {
    regionPreview.replaceChildren(regionDetail(selectedRegion));
  } else if (activeLayers === 'core') {
    const section = element('section', 'region-subsection');
    section.append(element('h4', '', t('局部详图')), ...scenes.filter(scene => !scene.layer).map(sceneButton));
    const layers = layerLinks();
    const directory = element('details', 'region-subsection layer-directory');
    directory.append(element('summary', '', t('探索水下、地下与异空间')));
    if (layers) directory.append(layers);
    const towns = townExteriorLinks();
    regionPreview.replaceChildren(...(towns ? [towns] : []), ...(layers ? [directory] : []), section);
  } else {
    regionPreview.replaceChildren();
  }
}

function updatePlaceSelection(): void {
  for (const button of regionPreview.querySelectorAll<HTMLButtonElement>('button[data-place]')) {
    const sameRegion = !button.dataset.placeRegion || button.dataset.placeRegion === selectedRegion?.id;
    button.setAttribute('aria-pressed', String(sameRegion && button.dataset.place === selectedPlaceId));
  }
}

function setLayers(layer: 'core' | 'extra'): void {
  if (activeLayers === layer) return;
  activeLayers = layer;
  if (selectedRegion && (selectedRegion.role === 'region') !== (layer === 'core')) {
    selectedRegion = undefined;
    selectedPlaceId = undefined;
  }
  renderRegions();
  regionIndex.scrollTop = 0;
}

async function loadMap(): Promise<void> {
  if (map || mapLoading) return;
  mapLoading = true;
  mapStatus.hidden = false;
  mapStatus.textContent = t('正在载入地图…');
  try {
    const initialLanguage = language;
    map = await attachAtlas(canvas, { client: atlasClient, target: selectMapTarget, back: returnFromMap, minimap, locale: language,
      terrainCloseup: new URLSearchParams(location.search).get('closeup') === '1',
      timeOfDay: demoClock.get().mode, lightingEnabled: demoClock.get().enabled });
    map.setTimeOfDay(demoClock.get().mode);
    map.setLightingEnabled(demoClock.get().enabled);
    atlas = map.data.atlas;
    scenes = map.data.scenes;
    const worldSheetIds = new Set(map.data.worldSheets.map(sheet => sheet.id));
    regionalMaps = map.views.flatMap(item => item.view.kind === 'region' && worldSheetIds.has(item.view.sheetId)
      ? [{ id: item.view.sheetId, names: item.names, edition: item.edition ?? '', regions: item.regions }]
      : []);
    regionById = new Map(atlas.regions.map(region => [region.id, region]));
    exteriorNames.clear();
    for (const town of map.data.townBuildings ?? []) {
      const place = map.data.worldSheets.find(({ id }) => id === town.sheetId)?.sheet.places.find(item => item.id === town.townId);
      if (place) exteriorNames.set(town.townId, place);
    }
    const regions = atlas.regions.filter(region => region.role === 'region');
    byId('region-count').textContent = String(regions.length);
    const sheets = map.data.worldSheets;
    const detailed = new Set(sheets.flatMap(({ sheet }) => sheet.regions));
    const count = regions.reduce((total, region) => total + (detailed.has(region.id) ? 0 : region.locations.length), 0)
      + sheets.reduce((total, { sheet }) => total + sheet.places.length, 0);
    byId('location-count').textContent = String(count);
    map.on('viewchange', () => { applyMapLanguage(); renderMapView(); });
    map.on('timechange', ({ payload }) => { if (!syncingTime) demoClock.set(payload.mode, payload.enabled); });
    map.on('localechange', ({ payload }) => {
      language = canonicalLocale(payload.locale.locale) ?? 'zh';
      refreshMapLanguage();
    });
    map.on('camerachange', renderMapCoverage);
    map.on('selectionchange', renderMapCoverage);
    map.on('layerchange', () => updateMapLegend(true));
    new ResizeObserver(renderScaleBar).observe(canvas);
    const parentOrigin = new URLSearchParams(location.search).get('parentOrigin');
    if (parentOrigin && window.parent !== window) {
      try {
        const closeBridge = exposeAtlasFrame(map, parentOrigin);
        window.addEventListener('pagehide', event => { if (!event.persisted) closeBridge(); });
      } catch (error) { console.error(error); }
    }
    if (language === initialLanguage) refreshMapLanguage();
    else map.setLocale(language);
    mapStatus.hidden = true;
    canvas.tabIndex = 0;
    for (const control of [zoomIn, zoomOut, resetMap, mapAidsToggle]) control.disabled = false;
    mapAids.hidden = false;
    renderScaleBar();
    ecologyToggle.disabled = false;
    const pilot = new URLSearchParams(location.search).get('terrain');
    if (location.hash.startsWith('#map/ecology')) void showMapEcology(encounterLink(location.hash));
    else if (pilot && map.renderer.hasTexturedWorldSheet(pilot)) map.renderer.focusWorldSheet(pilot);
    else if (pilot && scenes.some(scene => scene.id === pilot && scene.texture?.version === 1)) {
      await map.setView({ kind: 'scene', sceneId: pilot });
    }
  } catch (error) {
    console.error(error);
    loadingError(mapStatus, t('地图载入失败。'), loadMap);
    if (!atlas) regionChoices.replaceChildren(element('p', 'loading-copy', t('地区资料载入失败。')));
  } finally {
    mapLoading = false;
  }
}

function updateEcologyVisibility(): void {
  const view = map?.getState().view;
  const scopedEcology = view && ecologyPanel?.hasSelectedPlacement(view);
  const separateWorld = activeScene?.layer === 'otherworld' && !scopedEcology;
  mapEcology.hidden = separateWorld || !ecologyOpen;
  ecologyToggle.hidden = separateWorld;
  ecologyToggle.setAttribute('aria-pressed', String(ecologyOpen));
  mapView.classList.toggle('ecology-suspended', separateWorld);
}

function showEncounterLocation(focus: EncounterFocus): void {
  if (!map || map.getState().view.kind !== 'world') return;
  encounterFocus = focus;
  const [featureRegion, featurePlace] = focus.featureId?.split('/') ?? [];
  const region = regionById.get(focus.region ?? featureRegion ?? '');
  const place = region?.id === featureRegion ? featurePlace : undefined;
  if (region !== selectedRegion || place !== selectedPlaceId) {
    const regionChanged = selectedRegion !== region;
    selectedRegion = region;
    selectedPlaceId = place;
    if (regionChanged) {
      activeLayers = region && region.role !== 'region' ? 'extra' : 'core';
      map.renderer.setRegion(mapRegion()?.id ?? null);
      renderRegions();
    }
    updatePlaceSelection();
  }
  renderMapCoverage();
}

async function showMapEcology(next: EncounterLink = {}): Promise<void> {
  if (!map) return;
  const revision = ++ecologyRevision;
  ecologyOpen = true;
  updateEcologyVisibility();
  try {
    const { EncounterPanel } = await import('./encounters.js');
    if (revision !== ecologyRevision || !map) return;
    ecologyPanel ??= new EncounterPanel(mapEcology, atlasClient, 'map', map, canvas.parentElement ?? undefined, undefined, showEncounterLocation, state => {
      if (view === 'map' && ecologyOpen && (state.time !== undefined || state.lighting !== undefined || state.matchTime)) {
        history.replaceState(history.state, '', encounterHref('map', state));
      }
    }, demoClock);
    await ecologyPanel.show(next);
    if (revision === ecologyRevision) updateEcologyVisibility();
    if (revision === ecologyRevision && !next.location && selectedRegion && selectedPlaceId) {
      ecologyPanel.featureSelected(selectedRegion.id + '/' + selectedPlaceId);
    }
  } catch {
    if (revision === ecologyRevision) loadingError(mapEcology, t('生态图层载入失败。'), () => void showMapEcology(next));
  }
}

ecologyToggle.addEventListener('click', () => {
  if (ecologyOpen) {
    ++ecologyRevision;
    ecologyPanel?.destroy();
    ecologyPanel = undefined;
    ecologyOpen = false;
    encounterFocus = undefined;
    updateEcologyVisibility();
    renderMapCoverage();
    if (location.hash.startsWith('#map/ecology')) history.replaceState(history.state, '', '#map');
  } else void showMapEcology();
});

function loadingError(container: HTMLElement, message: string, retry: () => void): void {
  const button = element('button', 'subtle-button', container.closest('#map-view') ? t('重试') : '重试');
  button.type = 'button';
  button.addEventListener('click', retry);
  container.replaceChildren(element('span', '', message), button);
}

function numberLabel(id: number): string {
  return `#${String(id).padStart(4, '0')}`;
}

function generationName(generation: number): string {
  return `第 ${GENERATIONS[generation] ?? generation} 世代`;
}

function normalizeSearch(text: string): string {
  return text.normalize('NFKC').trim().toLowerCase();
}

function findSpecies(): Species[] {
  if (!pokedex) return [];
  const query = normalizeSearch(searchField.value);
  const numericQuery = /^#?\s*\d+$/.test(query) ? Number(query.replace('#', '')) : null;
  const generation = Number(generationField.value);
  const type = typeField.value;
  return pokedex.species.filter(species => {
    if (generation && species.generation !== generation) return false;
    if (type && !species.varieties.some(variety => variety.types.includes(type))) return false;
    if (!query) return true;
    if (numericQuery !== null) return numericQuery === species.id;
    return [species.slug, ...Object.values(species.names)].some(name => normalizeSearch(name).includes(query));
  });
}

function preferredVariety(species: Species): Variety | undefined {
  const type = typeField.value;
  const matching = type ? species.varieties.filter(variety => variety.types.includes(type)) : species.varieties;
  return matching.find(variety => variety.default) ?? matching[0];
}

function loadMoveCatalog(): Promise<MoveCatalog> {
  return moveCatalog ??= fetchJson<MoveCatalog>('./pokedex/moves.json').catch(error => {
    moveCatalog = undefined;
    throw error;
  });
}

function loadSpeciesDetail(species: Species, signal: AbortSignal): Promise<SpeciesDetail> {
  return fetch(new URL(`./pokedex/${species.id}.json`, import.meta.url), { signal }).then(response => {
    if (!response.ok) throw new Error(`Could not load species ${species.id}: ${response.status}`);
    return response.json() as Promise<SpeciesDetail>;
  });
}

function renderDexDetail(): void {
  entryNarration?.stop();
  entryNarration = undefined;
  detailRequest?.abort();
  dexDistribution?.destroy();
  dexDistribution = undefined;
  const species = selectedSpecies;
  const title = element('h2', '', species ? dexDetailUi!.speciesName(species) : '图鉴详情');
  title.id = 'dex-detail-title';
  title.tabIndex = -1;
  dexDetail.replaceChildren(title);
  if (!species) {
    dexDetail.append(element('p', 'empty-copy', '选择一只宝可梦查看详情。'));
    return;
  }
  const meta = element('div', 'detail-meta');
  meta.append(element('span', 'dex-number', numberLabel(species.id)), element('span', '', generationName(species.generation)));
  const masthead = element('header', 'dex-masthead');
  masthead.append(meta, title);
  dexDetail.replaceChildren(masthead);
  const translations = element('p', 'detail-names');
  const displayedNames = new Set([dexDetailUi!.speciesName(species)]);
  for (const locale of ['en', 'ja', 'zh-Hant']) {
    const name = species.names[locale];
    if (!name || displayedNames.has(name)) continue;
    if (translations.childNodes.length) translations.append(' · ');
    const localized = element('span', '', name);
    localized.lang = locale;
    translations.append(localized);
    displayedNames.add(name);
  }
  if (translations.childNodes.length) masthead.append(translations);

  const initial = dexResearchLink(location.hash);
  let research: EncounterLink = initial.link.species === species.id ? initial.link : { species: species.id };
  if (research.variety && !species.varieties.some(entry => entry.id === research.variety)) research.variety = undefined;
  const variety = species.varieties.find(entry => entry.id === research.variety)
    ?? species.varieties.find(entry => entry.id === selectedVarietyId) ?? preferredVariety(species);
  if (!variety) {
    dexDetail.append(element('p', 'empty-copy', '此物种的品种资料未收录。'));
    return;
  }
  const label = element('label', 'variety-select');
  label.hidden = species.varieties.length < 2;
  const select = element('select');
  select.id = 'variety-select';
  label.htmlFor = select.id;
  label.append(element('span', '', `品种（${species.varieties.length}）`), select);
  for (const entry of species.varieties) {
    const option = element('option', '', `${dexDetailUi!.titleSlug(entry.slug)}${entry.default ? ' · 默认品种' : ''}`);
    option.value = String(entry.id);
    select.append(option);
  }
  select.value = String(variety.id);
  const profile = element('section', 'dex-tab-panel');
  const info = element('div', 'dex-overview');
  const details = element('div', 'variety-detail');
  const evolution = element('div');
  const moves = element('section', 'dex-tab-panel dex-panel');
  const distribution = element('section', 'dex-tab-panel dex-distribution');
  const status = element('p', 'loading-copy');
  status.setAttribute('role', 'status');
  const tabs = element('div', 'dex-tabs');
  tabs.setAttribute('role', 'tablist');
  tabs.setAttribute('aria-label', '图鉴详情');
  const sections = [
    ['profile', '资料', profile],
    ['distribution', '分布', distribution],
    ['moves', '招式', moves],
  ] as const;
  type Tab = typeof sections[number][0];
  const buttons = new Map<Tab, HTMLButtonElement>();
  let selectedTab: Tab = 'profile';
  let distributionRevision = 0;
  profile.append(info, details, evolution);
  dexDetail.append(label, tabs, profile, distribution, moves, status);

  let data: SpeciesDetail | undefined;
  let catalog: MoveCatalog | undefined;
  let current = variety;
  const currentSpecies = species;
  function saveResearch(next: EncounterLink): void {
    research = { ...next, species: currentSpecies.id };
    history.replaceState(history.state, '', encounterHref('dex', research, selectedTab));
  }

  function showMoves(): void {
    if (catalog) dexDetailUi!.renderMoves(moves, data?.varieties[current.id], catalog, research.version, version => {
      saveResearch({ ...research, version });
      dexDistribution?.destroy();
      dexDistribution = undefined;
    });
    else moves.replaceChildren(element('h3', '', '可学招式'), element('p', 'loading-copy', '正在载入招式…'));
  }

  function renderCurrent(): void {
    dexDetailUi!.renderVariety(details, currentSpecies, current, data?.varieties[current.id]);
    if (data && selectedTab === 'moves') showMoves();
  }

  function getMoves(): void {
    moves.hidden = false;
    showMoves();
    void loadMoveCatalog().then(value => {
      if (!moves.isConnected) return;
      catalog = value;
      showMoves();
    }, error => {
      if (!moves.isConnected) return;
      console.error(error);
      const notice = element('p', 'loading-copy');
      loadingError(notice, '招式载入失败。', getMoves);
      moves.replaceChildren(element('h3', '', '可学招式'), notice);
    });
  }

  async function loadDistribution(next: EncounterLink): Promise<void> {
    const revision = ++distributionRevision;
    distribution.replaceChildren(element('p', 'loading-copy', '正在载入分布地图…'));
    try {
      const { EncounterPanel } = await import('./encounters.js');
      if (revision !== distributionRevision || !distribution.isConnected || distribution.hidden || dexView.hidden) return;
      dexDistribution ??= new EncounterPanel(distribution, atlasClient, 'dex', undefined, undefined, language, undefined, next => {
        if (selectedTab === 'distribution') saveResearch(next);
      }, demoClock);
      await dexDistribution.show({ ...next, species: currentSpecies.id });
    } catch {
      if (revision === distributionRevision && distribution.isConnected) {
        loadingError(distribution, '分布地图载入失败。', () => void loadDistribution(next));
      }
    }
  }

  function openTab(tab: Tab, fromHash = false): void {
    if (tab !== 'profile') entryNarration?.stop();
    selectedTab = tab;
    label.hidden = currentSpecies.varieties.length < 2;
    for (const [key, , panel] of sections) {
      panel.hidden = key !== tab;
      const button = buttons.get(key)!;
      button.setAttribute('aria-selected', String(key === tab));
      button.tabIndex = key === tab ? 0 : -1;
    }
    status.hidden = Boolean(data) || tab === 'distribution';
    if (!fromHash) saveResearch(research);
    if (tab === 'distribution') {
      if (!dexDistribution) void loadDistribution(research);
    } else {
      ++distributionRevision;
      if (tab === 'moves' && data) {
        if (catalog) showMoves();
        else getMoves();
      }
    }
  }
  for (const [key, caption, panel] of sections) {
    const button = element('button', '', caption);
    button.type = 'button';
    button.id = 'dex-tab-' + key;
    button.dataset.dexTab = key;
    button.setAttribute('role', 'tab');
    button.setAttribute('aria-controls', 'dex-pane-' + key);
    panel.id = 'dex-pane-' + key;
    panel.setAttribute('role', 'tabpanel');
    panel.setAttribute('aria-labelledby', button.id);
    button.addEventListener('click', () => openTab(key));
    buttons.set(key, button);
    tabs.append(button);
  }
  tabs.addEventListener('keydown', event => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
    event.preventDefault();
    const all = [...buttons.keys()];
    const index = all.indexOf(selectedTab);
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? all.length - 1
      : (index + (event.key === 'ArrowRight' ? 1 : all.length - 1)) % all.length;
    openTab(all[next]);
    buttons.get(all[next])?.focus();
  });
  openTab(initial.link.species === currentSpecies.id ? initial.tab : 'profile', true);
  renderCurrent();
  select.addEventListener('change', () => {
    const entry = species.varieties.find(candidate => candidate.id === Number(select.value));
    if (!entry) return;
    entryNarration?.stop();
    selectedVarietyId = entry.id;
    current = entry;
    saveResearch({ ...research, variety: entry.id });
    dexDistribution?.destroy();
    dexDistribution = undefined;
    if (selectedTab === 'distribution') void loadDistribution(research);
    renderCurrent();
    if (data && selectedTab === 'moves' && !catalog) getMoves();
  });

  const request = new AbortController();
  detailRequest = request;
  status.textContent = '正在载入图鉴资料…';
  void loadSpeciesDetail(species, request.signal).then(value => {
    if (request.signal.aborted) return;
    data = value;
    status.hidden = true;
    const facts = [data.genus, data.captureRate === null ? '' : `捕获率 ${data.captureRate}`].filter(Boolean);
    if (facts.length) info.append(element('p', 'detail-meta', facts.join(' · ')));
    if (data.flavor?.text) {
      const description = element('blockquote', 'dex-flavor');
      const entry = element('p', '', data.flavor.text);
      if (data.flavor.locale) entry.lang = data.flavor.locale;
      description.append(entry);
      if (data.flavor.version) description.append(element('cite', '', data.flavor.version));
      entryNarration = dexNarrationUi!.makeEntryNarration(data.flavor, language);
      info.append(description, entryNarration.root);
    }
    renderCurrent();
    evolution.replaceChildren(dexDetailUi!.renderEvolution(species, data, speciesById));
    if (selectedTab === 'moves') getMoves();
  }, error => {
    if (request.signal.aborted) return;
    console.error(error);
    loadingError(status, '图鉴资料载入失败。', renderDexDetail);
  });
}

function showDexReadout(open: boolean): void {
  dexLayout.dataset.readout = String(open);
}

function selectSpecies(species: Species, open = false, fromHash = false): void {
  if (!fromHash && location.hash !== dexHref(species.id)) {
    if (open && narrowLayout.matches && location.hash === '#pokedex') history.pushState(history.state, '', dexHref(species.id));
    else history.replaceState(history.state, '', dexHref(species.id));
  }
  if (open || fromHash) showDexReadout(true);
  if (selectedSpecies !== species) {
    dexList.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
    dexList.querySelector(`[data-species="${species.id}"]`)?.setAttribute('aria-pressed', 'true');
    selectedSpecies = species;
    selectedVarietyId = preferredVariety(species)?.id;
    renderDexDetail();
  }
  if (open) {
    const heading = byId('dex-detail-title');
    heading.focus({ preventScroll: true });
    heading.scrollIntoView({ block: narrowLayout.matches ? 'start' : 'nearest' });
  }
}

function pokemonResult(species: Species): HTMLLIElement {
  const item = element('li');
  const button = element('button', 'pokemon-result');
  button.type = 'button';
  button.setAttribute('aria-pressed', String(species === selectedSpecies));
  button.setAttribute('aria-controls', 'dex-detail');
  button.dataset.species = String(species.id);
  const name = element('span', 'pokemon-name');
  const english = element('small', '', species.names.en ?? dexDetailUi!.titleSlug(species.slug));
  english.lang = 'en';
  const label = dexDetailUi!.speciesName(species);
  name.append(element('span', 'dex-number', numberLabel(species.id)), element('strong', '', label));
  if (english.textContent !== label) name.append(english);
  const variety = preferredVariety(species);
  const types = variety?.types ?? [];
  button.append(dexDetailUi!.artwork(variety?.id ?? species.id, label, true), name, dexDetailUi!.typeTags(types));
  button.addEventListener('click', event => {
    const touch = event instanceof PointerEvent && event.pointerType === 'touch';
    selectSpecies(species, touch || narrowLayout.matches);
  });
  onDetailActivation(button, () => selectSpecies(species, true));
  item.append(button);
  return item;
}

function appendDexResults(): void {
  const start = dexList.children.length;
  const rows = dexResults.slice(start, start + PAGE_SIZE);
  dexList.append(...rows.map(pokemonResult));
  const count = start + rows.length;
  const hasMore = count < dexResults.length;
  byId('result-count').textContent = hasMore ? `显示 ${count} / ${dexResults.length} 种` : `${dexResults.length} 种`;
  dexEnd.hidden = !hasMore;
  dexObserver.unobserve(dexEnd);
  if (hasMore) dexObserver.observe(dexEnd);
}

const dexObserver = new IntersectionObserver(entries => {
  if (view === 'dex' && entries.some(entry => entry.isIntersecting)) appendDexResults();
}, { root: byId('dex-results-scroll'), rootMargin: '0px 0px 200px' });

function renderDexResults(target?: Species): void {
  if (!pokedex) return;
  dexResults = findSpecies();
  selectedSpecies = target ?? (selectedSpecies && dexResults.includes(selectedSpecies) ? selectedSpecies : dexResults[0]);
  selectedVarietyId = selectedSpecies && preferredVariety(selectedSpecies)?.id;
  dexList.replaceChildren();
  byId('dex-results-scroll').scrollTop = 0;
  byId('dex-empty').hidden = Boolean(dexResults.length);
  appendDexResults();
  clearFilters.hidden = !searchField.value && !generationField.value && !typeField.value;
  renderDexDetail();
}

function populateDexFilters(data: Pokedex): void {
  const generations = new Set(data.species.map(species => species.generation));
  for (const generation of [...generations].sort((first, second) => first - second)) {
    const option = element('option', '', generationName(generation));
    option.value = String(generation);
    generationField.append(option);
  }
  const types = new Set(data.species.flatMap(species => species.varieties.flatMap(variety => variety.types)));
  for (const type of [...types].sort((first, second) => dexDetailUi!.typeName(first).localeCompare(dexDetailUi!.typeName(second), 'zh-CN'))) {
    const option = element('option', '', dexDetailUi!.typeName(type));
    option.value = type;
    typeField.append(option);
  }
}

async function loadPokedex(): Promise<void> {
  if (pokedex || pokedexLoading) return;
  pokedexLoading = true;
  dexNotice.hidden = false;
  dexNotice.textContent = '正在载入全国图鉴…';
  try {
    const [data, detailUi, narrationUi] = await Promise.all([
      fetchJson<Pokedex>('./pokedex.json'),
      import('./pokedex-detail.js'),
      import('./dex-narration.js'),
    ]);
    dexDetailUi = detailUi;
    dexNarrationUi = narrationUi;
    byId('species-count').textContent = String(data.species.length);
    if (/^[0-9a-f]{40}$/i.test(data.source)) {
      const source = sourceLink(`https://github.com/PokeAPI/pokeapi/tree/${data.source}/data/v2/csv`, `数据快照 ${data.source.slice(0, 7)}`);
      document.querySelector('.source-links')?.append(source);
    }
    populateDexFilters(data);
    for (const control of [searchField, generationField, typeField]) control.disabled = false;
    pokedex = data;
    speciesById = new Map(data.species.map(species => [species.id, species]));
    dexLayout.hidden = false;
    const target = speciesById.get(speciesIdFromHash(location.hash) ?? 0);
    showDexReadout(Boolean(target));
    renderDexResults(target);
    dexNotice.hidden = true;
  } catch (error) {
    console.error(error);
    loadingError(dexNotice, '全国图鉴载入失败。', loadPokedex);
  } finally {
    pokedexLoading = false;
  }
}

function updateView(): void {
  const link = encounterLink(location.hash) ?? dexResearchLink(location.hash).link;
  if (link.time || link.lighting !== undefined) {
    syncingRouteTime = true;
    try { demoClock.set(link.time ?? demoClock.get().mode, link.lighting ?? true); }
    finally { syncingRouteTime = false; }
  }
  const speciesId = speciesIdFromHash(location.hash);
  const ecologicalMap = location.hash.startsWith('#map/ecology');
  const changingToDex = view !== 'dex';
  if (location.hash === '#map' || ecologicalMap || !location.hash) view = 'map';
  if (location.hash === '#pokedex' || speciesId !== undefined) view = 'dex';
  mapView.hidden = view !== 'map';
  dexView.hidden = view !== 'dex';
  if (view !== 'dex') entryNarration?.stop();
  mapNav.removeAttribute('aria-current');
  dexNav.removeAttribute('aria-current');
  if (view === 'dex') {
    cancelRegionalRequest();
    dexNav.setAttribute('aria-current', 'page');
    const target = speciesById.get(speciesId ?? 0);
    if (target) {
      const same = selectedSpecies === target;
      selectSpecies(target, !changingToDex, true);
      if (same) renderDexDetail();
    } else {
      showDexReadout(false);
      if (changingToDex && selectedSpecies) renderDexDetail();
    }
    void loadPokedex();
  } else {
    dexDistribution?.destroy();
    dexDistribution = undefined;
    mapNav.setAttribute('aria-current', 'page');
    if (ecologicalMap && map) void showMapEcology(encounterLink(location.hash));
    void loadMap();
  }
}

coreLayers.addEventListener('click', () => setLayers('core'));
extraLayers.addEventListener('click', () => setLayers('extra'));
canvas.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.repeat && selectedRegion) {
    const target = { regionId: selectedRegion.id, placeId: selectedPlaceId };
    if (transferFor(target) || sceneFor(target) || (!target.placeId && regionalMapFor(target.regionId))) {
      event.preventDefault();
      selectMapTarget(target, true);
    }
  }
});
zoomIn.addEventListener('click', () => map?.renderer.zoomBy(1.25));
zoomOut.addEventListener('click', () => map?.renderer.zoomBy(1 / 1.25));
mapAidsToggle.addEventListener('click', () => {
  mapAids.hidden = !mapAids.hidden;
  mapAidsToggle.setAttribute('aria-pressed', String(!mapAids.hidden));
  renderScaleBar();
});
resetMap.addEventListener('click', returnToOverview);
mapLegend.addEventListener('keydown', event => {
  if (event.key !== 'Escape' || !mapLegend.open) return;
  event.stopPropagation();
  mapLegend.open = false;
  mapLegend.querySelector('summary')?.focus();
});
function browseDex(): void {
  showDexReadout(false);
  if (speciesIdFromHash(location.hash) !== undefined) history.replaceState(history.state, '', '#pokedex');
}
dexBrowse.addEventListener('click', () => {
  browseDex();
  searchField.focus();
});
byId('dex-filters').addEventListener('submit', event => event.preventDefault());
for (const control of [searchField, generationField, typeField]) {
  control.addEventListener('input', () => {
    browseDex();
    renderDexResults();
  });
}
clearFilters.addEventListener('click', () => {
  searchField.value = generationField.value = typeField.value = '';
  browseDex();
  renderDexResults();
  searchField.focus();
});
dexList.addEventListener('focusin', event => {
  if (!dexEnd.hidden && dexList.lastElementChild?.contains(event.target as Node)) appendDexResults();
});
window.addEventListener('pagehide', () => entryNarration?.stop());
window.addEventListener('hashchange', updateView);
if (navigator.webdriver) {
  (window as Window & { pokecoTestMap?: () => MapController | undefined }).pokecoTestMap = () => map;
}
updateView();
initGitHubStar(() => language);
