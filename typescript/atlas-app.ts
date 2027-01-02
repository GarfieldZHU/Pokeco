import { demoClock, restoringTime } from './demo-clock.js';
import { createTimeControls, timeLabel } from './time-controls.js';
import { isTimeMode } from './time-of-day.js';
import { canonicalLocale, localeTags, localizedName, normalizeMapSearch } from './map-locale.js';
import { mapCopy } from './map-copy.js';
import type { Atlas, AtlasSelection, Region } from './map.js';
import type { AtlasClient } from './atlas-client.js';
import { attachAtlas, type MapController } from './atlas-controller.js';
import { AtlasError, viewKey, type AtlasLocale, type AtlasNames, type AtlasTransfer } from './atlas-types.js';
import { sceneTerrainMaterial, type TileScene } from './scene.js';
import { surfaceColor } from './regional-terrain.js';
import { terrainProfile } from './terrain-appearance.js';
import { scaleBar } from './map-display.js';
import type { RegionalSheet } from './regional.js';

import { element } from './dom.js';
import { byId, sourceLink, onDetailActivation, loadingError as showLoadingError } from './app-dom.js';
import { encounterHref, encounterLink, type EncounterLink } from './encounter-data.js';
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

export function createAtlasApp(atlasClient: AtlasClient, language: AtlasLocale, onLanguageChange: (language: AtlasLocale) => void) {
  const mapView = byId('map-view');
  let regionalMaps: RegionalMap[] = [];

  function regionalMapFor(regionId: string): RegionalMap | undefined {
    return regionalMaps.find(({ regions }) => regions.some(id => id === regionId));
  }

  const languageInput = byId<HTMLSelectElement>('map-language');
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
  let contextFeature: string | undefined;
  let sourcesForContext: readonly string[] = [];
  let contextKey = '';
  let contextRevision = 0;

  const worldLegend = byId('world-legend');
  const sceneLegend = byId('scene-legend');
  const regionalLegend = byId('regional-legend');
  const layersPanel = byId('view-layers');
  const terrainLegend = byId('terrain-legend');
  const mapLegend = byId<HTMLDetailsElement>('map-legend');
  const narrowLayout = window.matchMedia('(max-width: 760px)');

  let atlas: Atlas | undefined;
  let regionById = new Map<string, Region>();
  const exteriorNames = new Map<string, { name: string; en: string }>();
  let scenes: readonly TileScene[] = [];
  let map: MapController | undefined;
  const ecologyToggle = byId<HTMLButtonElement>('ecology-toggle');
  const mapEcology = byId('map-ecology');
  let ecologyPanel: EncounterPanel | undefined;
  let ecologyRevision = 0;
  let ecologyOpen = false;
  let encounterFocus: EncounterFocus | undefined;
  let mapLoading = false;
  let selectedRegion: Region | undefined;
  let selectedPlaceId: string | undefined;
  let activeScene: TileScene | undefined;
  let currentSurfaceId: string | undefined;
  let activeRegional: RegionalSheet | undefined;
  let activeLayers: 'core' | 'extra' = 'core';
  const t = (key: string, layer = 'ui') => mapCopy(key, map?.language(layer) ?? language);
  const mapName = (id: string, names: AtlasNames | { name: string; en: string }, layer = 'places') =>
    map?.name(id, names, layer) ?? localizedName(names, language);
  const regionName = (region: Region) => mapName(region.id, region, 'regions');

  const timeControls = createTimeControls(byId('map-lighting-controls'), (mode,enabled) => demoClock.set(mode,enabled));
  function syncTimeControls() {
    const state = demoClock.get();
    timeControls.refresh(state,t);
    byId('map-lighting-status').textContent = ' · ' + (state.enabled ? timeLabel(state.resolved,t) : t('关闭'));
  }
  demoClock.subscribe(syncTimeControls);
  function applyMapLanguage(): void {
    syncTimeControls();
    const locale = map?.language() ?? language;
    languageInput.value = language;
    document.documentElement.lang = localeTags[locale];
    document.title = t('Pokéco · 宝可梦世界地图');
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
    onLanguageChange(language);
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
    waterfall: '瀑布', basin: '盆地', city: '建成区', roof: '屋顶', cavefloor: '洞内地面', chasm: '深渊',
    crystal: '晶体', ether: '异空间晶体', void: '虚空',
  };
  let legendContext = '';
  let showMoor = false;
  let legendModes = new Set<string>();

  function renderLayerControls(): void {
    if (!map) return;
    const old = new Map(Array.from(layersPanel.querySelectorAll<HTMLInputElement>('input[data-layer]'),
      input => [input.dataset.layer!, input]));
    for (const layer of map.listLayers()) {
      const visible = layer.id === 'terrain:unova-winter' ? showMoor : !layer.id.startsWith('route:') || legendModes.has(layer.id.slice(6));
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
    showMoor = sheets.some(s => s.id === 'black-white');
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
    const reference = contextFeature ? {namespace:'pokeco', id:contextFeature} : undefined;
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

    // A programmatic town focus can cross sheets without changing selection.
    const townRegion = view.kind === 'world' && town ? regionById.get(town.split('/')[0]) : undefined;
    const context = townRegion ?? selectedRegion;
    const region = mapRegion(context);
    const selectedId = selection?.namespace === 'pokeco' ? selection.id : undefined;
    const focusId = townRegion && !selectedId?.startsWith(townRegion.id+'/') ? town : selectedId;
    const scene = activeScene ?? (surface && (!region || surface.regions.includes(region.id) || surface.id === 'za-lumiose-districts')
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
      const title = scene?.id === 'za-lumiose-districts' ? mapName(scene.id,scene,'scenes') : placeName ? [region && regionName(region), placeName].filter(Boolean).join(' · ')
        : scene ? mapName(scene.id, scene, 'scenes') : region ? regionName(region) : '';
      if (frameTitle.textContent !== title) frameTitle.textContent = title;
      updateMapLegend();
    }
    const active = view.kind !== 'world' || Boolean(region || scene || town);
    mapContext.hidden = !active;
    if (active) {
      const coverage = scene ? '示意几何' : context?.coverage === 'catalogued' ? '资料待核' : '示意几何';
      const sharedDetail = scene && map.data.surfacePatches?.some(patch => patch.sceneId === scene.id && patch.kind === 'surface');
      const layer = scene?.layer === 'underwater' ? '水下图层' : scene?.layer === 'underground' ? '地下图层'
        : scene?.layer === 'crater' ? '巨坑图层' : scene?.layer === 'otherworld' ? '异空间图层'
          : sharedDetail ? '连续地表详图' : scene ? '独立地图' : nearFieldScale ? '近景' : '地区图';
      const label = [scene?.edition ?? sheet?.edition, view.kind !== 'world' && selectionName, t(layer), t(coverage)]
        .filter(Boolean).join(' · ');
      if (mapContextLabel.textContent !== label) mapContextLabel.textContent = label;
    }
    const sourceKey = [viewKey(view), scene?.id, context?.id, focusId].join('/');
    if (contextKey !== sourceKey) {
      contextKey = sourceKey;
      ++contextRevision;
      contextFeature = focusId?.includes('/') ? focusId : undefined;
      sourcesForContext = scene?.sources ?? (sheetPlace && sheetPlace.url ? [sheetPlace.url] : context?.source ? [context.source] : []);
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
    map.setLayerVisibility('buildings', true);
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
    if (sheet.regions.includes('galar') && sheet.places.some(p => p.id === 'galar/tower-platform')) {
      void import('./wyndon.js').then(({stagePicker}) => {
        section.insertBefore(stagePicker(map?.language() ?? language, atlasClient.wyndon),search);
      });
    }
    if (sheet.regions.includes('unova')) {
      const locale = map?.language() ?? language;
      const titles = locale === 'zh' ? ['共址 · 黑色市／白色森林','黑 · 不足4位训练家','黑 · 至少4位训练家','白 · 白色森林']
        : locale === 'ja' ? ['共通地点 · ブラック／ホワイト','ブラック · 4人未満','ブラック · 4人以上','ホワイト · ホワイトフォレスト']
        : ['Shared site · Black / White','Black · under 4 Trainers','Black · 4+ Trainers','White · White Forest'];
      const select = element('select', 'region-search');
      select.id = 'unova-edition';
      select.setAttribute('aria-label', titles[0]);
      ['', 'black', 'black-market', 'white'].forEach((v,i) => select.append(new Option(titles[i],v)));
      select.value = atlasClient.unova ?? '';
      select.addEventListener('change', () => {
        const url = new URL(location.href);
        url.searchParams.delete('wyndon');
        url.searchParams.set('unova', select.value || 'both');
        url.hash = 'map';
        location.assign(url);
      });
      section.append(select);
      if (atlasClient.unova === 'white') section.append(element('p','region-search-status', locale === 'zh'
        ? '草丛、水域与野生宝可梦随居民变化。' : locale === 'ja' ? '住民によって草むら・水辺・野生ポケモンが変わります。'
        : 'Grass, water and wild Pokémon depend on residents.'));
    }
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
      const params = new URLSearchParams(location.search);
      const effectsRequested = params.get('effects') === '1' || params.has('water') || params.has('fields') || params.has('light') || params.has('instances');
      const useGpu = params.get('gpu') === '1';
      map = await attachAtlas(canvas, { client: atlasClient, target: selectMapTarget, back: returnFromMap, minimap, locale: language,
        terrainArchive: params.get('pmtiles') === '1',
        terrainCloseup: params.get('closeup') === '1', renderer: useGpu ? 'webgl2' : 'canvas2d',
        terrainEffects: effectsRequested ? { water: params.get('water') === '1', semanticFields: params.get('fields') === '1', instances: params.get('instances') === '1' } : undefined,
        sharedClock: demoClock });
      const roads = byId<HTMLSelectElement>('road-style');
      let current = 'legacy';
      const applyRoads = async () => {
        const mode = roads.value as 'surface' | 'schematic' | 'legacy';
        try {
          await map!.setRoadStyle({mode});
          if (roads.value === mode) current = mode;
        } catch {
          if (roads.value === mode) roads.value = current;
        }
      };
      roads.addEventListener('change', applyRoads);
      const requested = params.get('roads');
      if (requested === 'surface' || requested === 'schematic') {
        roads.value = requested;
        await applyRoads();
      }
      if (effectsRequested) {
        const controls = byId('terrain-effects-controls');
        const water = byId<HTMLInputElement>('water-effect-toggle');
        const fields = byId<HTMLInputElement>('semantic-effect-toggle');
        const lighting = byId<HTMLSelectElement>('terrain-light-select');
        const instances = byId<HTMLInputElement>('terrain-instance-toggle');
        controls.hidden = false;
        water.checked = params.get('water') === '1'; fields.checked = params.get('fields') === '1';
        instances.checked = params.get('instances') === '1';
        water.disabled = fields.disabled = instances.disabled = !useGpu;
        const syncLight = () => { const s = demoClock.get(); lighting.value = s.enabled ? s.mode : 'off'; };
        syncLight();
        demoClock.subscribe(syncLight);
        water.addEventListener('change', () => map?.setTerrainEffects({ water: water.checked }));
        fields.addEventListener('change', () => map?.setTerrainEffects({ semanticFields: fields.checked }));
        instances.addEventListener('change', () => map?.setTerrainEffects({ instances: instances.checked }));
        lighting.addEventListener('change', () => {
          if (isTimeMode(lighting.value)) { map?.setTimeOfDay(lighting.value, true); }
          else map?.setLightingEnabled(false);
        });
      }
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
      map.on('localechange', ({ payload }) => {
        language = canonicalLocale(payload.locale.locale) ?? 'zh';
        refreshMapLanguage();
      });
      map.on('camerachange', renderMapCoverage);
      map.on('selectionchange', renderMapCoverage);
      map.on('layerchange', () => updateMapLegend(true));
      new ResizeObserver(renderScaleBar).observe(canvas);
      const parentOrigin = params.get('parentOrigin');
      if (parentOrigin && window.parent !== window) {
        try {
          const { exposeAtlasFrame } = await import('./atlas-frame.js');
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
      else if (atlasClient.wyndon || params.get('wyndon') === 'default') {
        const edition = regionalMapFor('galar');
        if (edition) openWorldSheet(edition);
      }
      else if (atlasClient.unova || params.get('unova') === 'both') {
        const edition = regionalMapFor('unova');
        if (edition) openWorldSheet(edition);
        if (atlasClient.unova) map.focusTownExterior(atlasClient.unova === 'white' ? 'unova/white-forest' : 'unova/black-city', { animate: false });
      }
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
      ecologyPanel ??= new EncounterPanel(mapEcology, atlasClient, 'map', map, canvas.parentElement ?? undefined, undefined, showEncounterLocation, next => {
        if (!restoringTime && ecologyOpen && location.hash.startsWith('#map') && (next.time || next.matchTime || next.lighting !== undefined))
          history.replaceState(history.state, '', encounterHref('map', next));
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

  function loadingError(container: HTMLElement, message: string, retry: () => void): void {
    showLoadingError(container, message, retry, t('重试'));
  }

  return {
    getMap: () => map,
    getLanguage: () => language,
    cancelRegionalRequest,
    enter(ecologicalMap: boolean) {
      if (ecologicalMap && map) void showMapEcology(encounterLink(location.hash));
      void loadMap();
    },
  };
}
