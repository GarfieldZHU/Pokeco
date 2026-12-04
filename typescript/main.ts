import { AtlasMap, type Atlas, type AtlasSelection, type Geometry, type Region, type Terrain } from './map.js';
import type { TileScene } from './scene.js';
import type { RegionalSheet } from './regional.js';

type PokemonForm = { id: number; slug: string; default: boolean; battleOnly: boolean };
type Variety = {
  id: number;
  slug: string;
  default: boolean;
  types: string[];
  height: number;
  weight: number;
  forms: PokemonForm[];
};
type Species = { id: number; slug: string; generation: number; names: Record<string, string>; varieties: Variety[] };
type Pokedex = { source: string; species: Species[] };

const REGION_ORDER = ['kanto', 'johto', 'hoenn', 'sinnoh', 'unova', 'kalos', 'alola', 'galar', 'paldea'];
const LAYER_GROUPS = {
  inset: '局部图层', era: '历史时期', portal: '异空间', work: '作品与其他地区', announced: '已公布舞台',
};
const REGIONAL_PILOT = { regions: ['johto', 'kanto'], title: '城都—关都 · 线路示意', url: './regions/hgss.json', tiles: new URL('./regions/hgss/', import.meta.url).href };
const PLACE_KINDS: Record<string, string> = { city: '城市', town: '城镇', route: '道路', landmark: '地标', waterfall: '瀑布', settlement: '城镇', facility: '设施', connector: '通道', transport: '换乘' };
const CONNECTION_KINDS: Record<string, string> = {
  land: '陆路', surf: '冲浪', cave: '洞内通道', ferry: '水路', air: '空路', portal: '传送',
};
const REGIONAL_MAPS = [
  { ...REGIONAL_PILOT, id: 'hgss', edition: 'HeartGold / SoulSilver' },
  {
    id: 'emerald', regions: ['hoenn'], title: '丰缘 · 地区地图', edition: 'Emerald',
    url: './regions/emerald.json', tiles: './regions/emerald/',
  },
] as const;
type RegionalMap = typeof REGIONAL_MAPS[number];

function regionalMapFor(regionId: string): RegionalMap | undefined {
  return REGIONAL_MAPS.find(({ regions }) => regions.some(id => id === regionId));
}

const POKEMON_TYPES: Record<string, string> = {
  normal: '一般', fire: '火', water: '水', electric: '电', grass: '草', ice: '冰', fighting: '格斗',
  poison: '毒', ground: '地面', flying: '飞行', psychic: '超能力', bug: '虫', rock: '岩石', ghost: '幽灵',
  dragon: '龙', dark: '恶', steel: '钢', fairy: '妖精', stellar: '星晶', unknown: '未知', shadow: '暗影',
};
const GENERATIONS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
const PAGE_SIZE = 36;

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', text = ''): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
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

async function fetchGeometry(): Promise<Geometry> {
  const response = await fetchAsset('./world.wasm');
  const wasm = await WebAssembly.instantiate(await response.arrayBuffer());
  const { project_axis, snapped } = wasm.instance.exports;
  if (typeof project_axis !== 'function' || typeof snapped !== 'function') {
    throw new Error('Map projection is unavailable');
  }
  return {
    project_axis: (origin, extent, local) => project_axis(origin, extent, local),
    snapped: (value, grid) => snapped(value, grid),
  };
}

const mapView = byId('map-view');
const dexView = byId('dex-view');
const mapNav = byId('map-nav');
const dexNav = byId('dex-nav');
const canvas = byId<HTMLCanvasElement>('atlas-canvas');
const mapStatus = byId('map-status');
const regionIndex = byId('region-index');
const regionChoices = byId('region-choices');
const regionPreview = byId('region-preview');
const regionLayers = byId('region-layers');
const coreLayers = byId<HTMLButtonElement>('core-layers');
const extraLayers = byId<HTMLButtonElement>('extra-layers');
const zoomIn = byId<HTMLButtonElement>('zoom-in');
const zoomOut = byId<HTMLButtonElement>('zoom-out');
const resetMap = byId<HTMLButtonElement>('reset-map');
const frameTitle = byId('map-focus-title');
const worldLegend = byId('world-legend');
const sceneLegend = byId('scene-legend');
const regionalLegend = byId('regional-legend');
const searchField = byId<HTMLInputElement>('dex-search');
const generationField = byId<HTMLSelectElement>('dex-generation');
const typeField = byId<HTMLSelectElement>('dex-type');
const clearFilters = byId<HTMLButtonElement>('clear-filters');
const dexNotice = byId('dex-notice');
const dexLayout = byId('dex-layout');
const dexList = byId<HTMLUListElement>('dex-list');
const dexDetail = byId('dex-detail');
const dexEnd = byId('dex-end');
const narrowLayout = window.matchMedia('(max-width: 760px)');

let atlas: Atlas | undefined;
let regionById = new Map<string, Region>();
let scenes: readonly TileScene[] = [];
let map: AtlasMap | undefined;
let mapLoading = false;
let selectedRegion: Region | undefined;
let selectedPlaceId: string | undefined;
let activeScene: TileScene | undefined;
let activeRegional: RegionalSheet | undefined;
const regionalCache = new Map<string, Promise<RegionalSheet>>();
let regionalRequest: object | undefined;
let activeLayers: 'core' | 'extra' = 'core';
let pokedex: Pokedex | undefined;
let pokedexLoading = false;
let selectedSpecies: Species | undefined;
let selectedVarietyId: number | undefined;
let dexResults: Species[] = [];
let view: 'map' | 'dex' = 'map';

function mapRegion(region = selectedRegion): Region | undefined {
  while (region && !region.placement) {
    region = region.parent ? regionById.get(region.parent) : undefined;
  }
  return region;
}

function cancelRegionalRequest(): void {
  regionalRequest = undefined;
  if (map) mapStatus.hidden = true;
}

function drawRegionSelection(): void {
  cancelRegionalRequest();
  const mapped = mapRegion();
  activeScene = undefined;
  activeRegional = undefined;
  map?.closeScene();
  map?.setRegion(mapped?.id ?? null);
  frameTitle.textContent = mapped ? mapped.name : '';
  worldLegend.hidden = false;
  sceneLegend.hidden = true;
  regionalLegend.hidden = true;
  canvas.setAttribute('aria-label', mapped
    ? `宝可梦世界示意地图，当前标出${mapped.name}。可用地区索引浏览地点。`
    : '宝可梦世界示意地图。可用旁边的地区索引选择地区。');
}

function openScene(scene: TileScene): void {
  if (!map) return;
  cancelRegionalRequest();
  const fromRegional = Boolean(activeRegional);
  map.openScene(scene);
  activeScene = scene;
  activeRegional = undefined;
  frameTitle.textContent = scene.name;
  worldLegend.hidden = true;
  sceneLegend.hidden = false;
  regionalLegend.hidden = true;
  if (fromRegional) renderRegionPreview();
  canvas.setAttribute('aria-label', `${scene.name}的格网详图，${scene.en}。`);
  canvas.focus({ preventScroll: true });
}

async function openRegional(edition: RegionalMap): Promise<void> {
  if (!map || activeRegional) return;
  const request = {};
  regionalRequest = request;
  mapStatus.hidden = false;
  mapStatus.textContent = '正在载入地区地图…';
  try {
    let pending = regionalCache.get(edition.id);
    if (!pending) {
      pending = fetchJson<RegionalSheet>(edition.url).catch(error => {
        regionalCache.delete(edition.id);
        throw error;
      });
      regionalCache.set(edition.id, pending);
    }
    const sheet = await pending;
    if (regionalRequest !== request) return;
    activeScene = undefined;
    activeRegional = sheet;
    selectedPlaceId = undefined;
    map.openRegional(sheet, new URL(edition.tiles, import.meta.url).href);
    frameTitle.textContent = edition.title;
    worldLegend.hidden = true;
    sceneLegend.hidden = true;
    regionalLegend.hidden = false;
    for (const item of regionalLegend.querySelectorAll<HTMLElement>('[data-regional-legend]')) {
      item.hidden = item.dataset.regionalLegend !== edition.id;
    }
    canvas.setAttribute('aria-label', `${edition.title}，${sheet.edition}。可用旁边的地点搜索定位。`);
    cancelRegionalRequest();
    renderRegionPreview();
    canvas.focus({ preventScroll: true });
  } catch (error) {
    if (regionalRequest !== request) return;
    console.error(error);
    loadingError(mapStatus, '地区地图载入失败。', () => openRegional(edition));
  }
}

function regionalButton(edition: RegionalMap): HTMLButtonElement {
  const button = element('button', 'region-choice scene-choice');
  button.type = 'button';
  button.disabled = !map;
  button.append(element('strong', '', edition.title), element('small', '', edition.edition));
  button.addEventListener('click', () => {
    void openRegional(edition);
    if (narrowLayout.matches) canvas.scrollIntoView({ block: 'nearest' });
  });
  return button;
}

function sceneButton(scene: TileScene): HTMLButtonElement {
  const button = element('button', 'region-choice scene-choice');
  button.type = 'button';
  button.disabled = !map;
  button.append(element('strong', '', `${scene.name}详图`), element('small', '', scene.edition));
  button.addEventListener('click', () => openScene(scene));
  return button;
}

function returnToOverview(): void {
  const hasSelection = Boolean(selectedRegion || activeScene || activeRegional);
  selectedRegion = undefined;
  selectedPlaceId = undefined;
  drawRegionSelection();
  map?.reset();
  if (hasSelection) renderRegionPreview();
  canvas.focus({ preventScroll: true });
}

function sceneFor({ regionId, placeId }: AtlasSelection): TileScene | undefined {
  return scenes.find(scene => placeId
    ? scene.places.some(place => place.location === `${regionId}/${placeId}`)
    : scene.regions.includes(regionId));
}

function selectMapTarget(target: AtlasSelection, open = false, moveCamera = true): void {
  const { regionId, placeId } = target;
  const region = regionById.get(regionId);
  if (!region) return;
  const regionChanged = selectedRegion !== region;
  const layer = region.role === 'region' ? 'core' : 'extra';
  const layersChanged = activeLayers !== layer;
  const scene = open ? sceneFor(target) : undefined;
  const edition = open && !placeId ? regionalMapFor(regionId) : undefined;
  selectedRegion = region;
  selectedPlaceId = placeId;
  activeLayers = layer;
  if (moveCamera) {
    if (edition) {
      void openRegional(edition);
    } else if (scene && activeScene !== scene) {
      openScene(scene);
    } else if (!activeRegional && (!activeScene || (placeId && !activeScene.places.some(place => place.location === `${regionId}/${placeId}`)))) {
      drawRegionSelection();
      if (!placeId) map?.focusRegion(undefined, open);
    }
    if (placeId) map?.focusPlace(regionId, placeId, open && !scene);
  }
  if (layersChanged) {
    renderRegions();
    regionIndex.scrollTop = 0;
  } else if (regionChanged && !activeRegional) {
    renderRegionPreview();
  }
  updatePlaceSelection();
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
    selectMapTarget(target);
    if (narrowLayout.matches) canvas.scrollIntoView({ block: 'nearest' });
  });
  if (sceneFor(target)) onDetailActivation(button, () => selectMapTarget(target, true));
}

function regionButton(region: Region): HTMLButtonElement {
  const button = element('button', 'region-choice');
  button.type = 'button';
  button.dataset.region = region.id;
  button.setAttribute('aria-pressed', String(region === selectedRegion));
  button.setAttribute('aria-controls', 'region-preview');
  button.append(element('strong', '', region.name), element('small', '', region.en));
  button.addEventListener('click', () => selectMapTarget({ regionId: region.id }, false, false));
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
    return regionById.get(regionId)?.locations.find(place => place.id === placeId)?.name ?? key;
  };
  for (const link of connections) {
    const label = `${placeName(link.from)} ↔ ${placeName(link.to)}`;
    const item = element('li', 'place-row');
    item.append(sourceLink(link.source, label), element('span', 'place-kind', CONNECTION_KINDS[link.kind] ?? link.kind));
    list.append(item);
  }
  container.append(element('h4', '', '已核实通路'), list);
  return container;
}

function regionDetail(region: Region): HTMLElement {
  const card = element('section', 'region-detail');
  card.append(element('h3', '', region.name));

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
      names.append(element('strong', '', place.name), element('small', '', place.en));
      button.append(names, element('span', 'place-kind', PLACE_KINDS[place.kind] ?? place.kind));
      bindMapRow(button, { regionId: region.id, placeId: place.id });
      item.append(button);
      list.append(item);
    }
    const places = element('div', 'region-subsection');
    places.append(element('h4', '', '已绘地点'), list);
    const edition = regionalMapFor(region.id);
    if (edition) card.append(regionalButton(edition));
    for (const scene of scenes.filter(candidate => candidate.regions.includes(region.id))) {
      card.append(sceneButton(scene));
    }
    card.append(places);
  } else {
    card.append(element('p', 'coverage-copy', region.role === 'announced'
      ? '已公布舞台。地区名称、位置和可探索范围待核实。'
      : '资料索引条目，局部地图与探索路线待绘。'));
    if (region.parent) {
      const parent = regionById.get(region.parent);
      if (parent) {
        const related = element('div', 'region-subsection');
        related.append(element('h4', '', parent.placement ? '所属地区' : '上级图层'), regionButton(parent));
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
      item.append(sourceLink(ridge.source, `${ridge.name} · ${ridge.en}`), element('span', 'place-kind', '跨区山脉'));
      list.append(item);
    }
    terrain.append(element('h4', '', '地形'), list);
    card.append(terrain);
  }
  const connections = regionConnections(region);
  if (connections) card.append(connections);
  const children = atlas?.regions.filter(candidate => candidate.parent === region.id) ?? [];
  if (children.length) {
    const layers = element('div', 'region-subsection');
    const grid = element('div', 'region-grid');
    grid.append(...children.map(regionButton));
    layers.append(element('h4', '', '关联图层'), grid);
    card.append(layers);
  }
  card.append(sourceLink(region.source, '资料来源'));
  return card;
}

function renderRegions(): void {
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
      group.append(element('h3', '', label), grid);
      fragment.append(group);
    }
  }
  regionChoices.replaceChildren(fragment);
  renderRegionPreview();
}

function regionalIndex(sheet: RegionalSheet): HTMLElement {
  const section = element('section', 'region-subsection');
  const search = element('input', 'region-search');
  search.type = 'search';
  search.placeholder = '搜索城镇、道路或地标';
  search.setAttribute('aria-label', search.placeholder);
  const places = [...sheet.places].sort((a, b) => (
    Number(b.kind === 'settlement') - Number(a.kind === 'settlement') || a.en.localeCompare(b.en, 'en', { numeric: true })
  ));
  const status = element('p', 'region-search-status');
  status.setAttribute('role', 'status');
  const list = element('ul', 'region-list');
  const renderPlaces = () => {
    const query = search.value.trim().toLowerCase();
    const rows = document.createDocumentFragment();
    for (const place of places) {
      if (query && !`${place.name} ${place.en} ${place.id}`.toLowerCase().includes(query)) continue;
      const [regionId, placeId] = place.id.split('/');
      const row = element('li', 'place-row');
      const button = element('button', 'place-choice');
      button.type = 'button';
      button.dataset.place = placeId;
      button.dataset.placeRegion = regionId;
      button.setAttribute('aria-pressed', String(regionId === selectedRegion?.id && placeId === selectedPlaceId));
      const names = element('span', 'place-names');
      names.append(element('strong', '', place.name), element('small', '', place.en));
      button.append(names, element('span', 'place-kind', PLACE_KINDS[place.kind]));
      bindMapRow(button, { regionId, placeId });
      const source = sourceLink(place.url, '↗');
      source.setAttribute('aria-label', `${place.name}的资料来源`);
      row.append(button, source);
      rows.append(row);
    }
    const count = rows.childElementCount;
    list.replaceChildren(rows);
    status.textContent = count ? `找到 ${count} 个地点` : '未找到匹配的地点';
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
  regionChoices.hidden = Boolean(activeRegional);
  regionLayers.hidden = Boolean(activeRegional);
  if (activeRegional) {
    regionPreview.replaceChildren(regionalIndex(activeRegional));
    regionIndex.scrollTop = 0;
  } else if (selectedRegion) {
    regionPreview.replaceChildren(regionDetail(selectedRegion));
  } else if (activeLayers === 'core') {
    const section = element('section', 'region-subsection');
    section.append(element('h4', '', '地区地图'), ...REGIONAL_MAPS.map(regionalButton), ...scenes.map(sceneButton));
    regionPreview.replaceChildren(section);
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
  mapStatus.textContent = '正在载入地图…';
  try {
    const atlasRequest = (atlas ? Promise.resolve(atlas) : fetchJson<Atlas>('./atlas.json')).then(data => {
      atlas = data;
      regionById = new Map(atlas.regions.map(region => [region.id, region]));
      const regions = atlas.regions.filter(region => region.role === 'region');
      byId('region-count').textContent = String(regions.length);
      byId('location-count').textContent = String(regions.reduce((total, region) => total + region.locations.length, 0));
      renderRegions();
      return data;
    });
    const [data, terrain, geometry, tileScenes] = await Promise.all([
      atlasRequest, fetchJson<Terrain>('./terrain.json'), fetchGeometry(), fetchJson<TileScene[]>('./scenes.json'),
    ]);
    scenes = tileScenes;
    map = new AtlasMap(canvas, data, terrain, geometry, selectMapTarget, returnToOverview);
    renderRegions();
    mapStatus.hidden = true;
    canvas.tabIndex = 0;
    for (const control of [zoomIn, zoomOut, resetMap]) control.disabled = false;
  } catch (error) {
    console.error(error);
    loadingError(mapStatus, '地图载入失败。', loadMap);
    if (!atlas) regionChoices.replaceChildren(element('p', 'loading-copy', '地区资料载入失败。'));
  } finally {
    mapLoading = false;
  }
}

function loadingError(container: HTMLElement, message: string, retry: () => void): void {
  const button = element('button', 'subtle-button', '重试');
  button.type = 'button';
  button.addEventListener('click', retry);
  container.replaceChildren(element('span', '', message), button);
}

function numberLabel(id: number): string {
  return `#${String(id).padStart(4, '0')}`;
}

function speciesName(species: Species): string {
  return species.names.zh ?? species.names['zh-Hant'] ?? species.names.en ?? species.names.ja ?? titleSlug(species.slug);
}

function titleSlug(slug: string): string {
  return slug.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

function typeTags(types: string[]): HTMLElement {
  const container = element('span', 'type-tags');
  for (const type of types) {
    const tag = element('span', 'type-tag', POKEMON_TYPES[type] ?? titleSlug(type));
    tag.dataset.type = type;
    container.append(tag);
  }
  return container;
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

function detailsRow(term: string, value: string): HTMLElement {
  const row = element('div');
  row.append(element('dt', '', term), element('dd', '', value));
  return row;
}

function renderVariety(container: HTMLElement, variety: Variety): void {
  const stats = element('dl', 'variety-stats');
  stats.append(detailsRow('身高', variety.height > 0 ? `${variety.height / 10} m` : '未收录'),
    detailsRow('体重', variety.weight > 0 ? `${variety.weight / 10} kg` : '未收录'));
  if (variety.types.length) {
    const types = element('div', 'variety-types');
    const labels = element('dd');
    labels.append(typeTags(variety.types));
    types.append(element('dt', '', '属性'), labels);
    stats.prepend(types);
  }
  const forms = element('ul', 'form-list');
  for (const form of variety.forms) {
    const item = element('li');
    const name = element('span', 'form-name', titleSlug(form.slug));
    const flags = element('span', 'form-flags');
    if (form.default) flags.append(element('span', '', '默认形态'));
    if (form.battleOnly) flags.append(element('span', '', '仅对战'));
    item.append(name, flags);
    forms.append(item);
  }
  container.replaceChildren(stats, element('h3', '', `形态（${variety.forms.length}）`),
    variety.forms.length ? forms : element('p', 'empty-copy', '此品种的形态资料未收录。'));
}

function renderDexDetail(): void {
  const species = selectedSpecies;
  const title = element('h2', '', species ? speciesName(species) : '图鉴详情');
  title.id = 'dex-detail-title';
  title.tabIndex = -1;
  dexDetail.replaceChildren(title);
  if (!species) {
    dexDetail.append(element('p', 'empty-copy', '选择一只宝可梦查看详情。'));
    return;
  }
  const meta = element('div', 'detail-meta');
  meta.append(element('span', 'dex-number', numberLabel(species.id)), element('span', '', generationName(species.generation)));
  dexDetail.prepend(meta);
  const translations = element('p', 'detail-names');
  const displayedNames = new Set([speciesName(species)]);
  for (const locale of ['en', 'ja', 'zh-Hant']) {
    const name = species.names[locale];
    if (!name || displayedNames.has(name)) continue;
    if (translations.childNodes.length) translations.append(' · ');
    const localized = element('span', '', name);
    localized.lang = locale;
    translations.append(localized);
    displayedNames.add(name);
  }
  if (translations.childNodes.length) dexDetail.append(translations);

  const variety = species.varieties.find(entry => entry.id === selectedVarietyId) ?? preferredVariety(species);
  if (!variety) {
    dexDetail.append(element('p', 'empty-copy', '此物种的品种资料未收录。'));
    return;
  }
  const label = element('label', 'variety-select');
  const select = element('select');
  select.id = 'variety-select';
  label.htmlFor = select.id;
  label.append(element('span', '', `品种（${species.varieties.length}）`), select);
  for (const entry of species.varieties) {
    const option = element('option', '', `${titleSlug(entry.slug)}${entry.default ? ' · 默认品种' : ''}`);
    option.value = String(entry.id);
    select.append(option);
  }
  select.value = String(variety.id);
  const details = element('div', 'variety-detail');
  renderVariety(details, variety);
  dexDetail.append(label, details);
  select.addEventListener('change', () => {
    const entry = species.varieties.find(candidate => candidate.id === Number(select.value));
    if (!entry) return;
    selectedVarietyId = entry.id;
    renderVariety(details, entry);
  });
}

function selectSpecies(species: Species, button: HTMLButtonElement, open = false): void {
  if (selectedSpecies !== species) {
    dexList.querySelector('[aria-pressed="true"]')?.setAttribute('aria-pressed', 'false');
    button.setAttribute('aria-pressed', 'true');
    selectedSpecies = species;
    selectedVarietyId = preferredVariety(species)?.id;
    renderDexDetail();
    dexDetail.scrollTop = 0;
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
  const name = element('span', 'pokemon-name');
  const english = element('small', '', species.names.en ?? titleSlug(species.slug));
  english.lang = 'en';
  name.append(element('strong', '', speciesName(species)));
  if (english.textContent !== speciesName(species)) name.append(english);
  const types = preferredVariety(species)?.types ?? [];
  button.append(element('span', 'dex-number', numberLabel(species.id)), name, typeTags(types));
  button.addEventListener('click', event => {
    const touch = event instanceof PointerEvent && event.pointerType === 'touch';
    selectSpecies(species, button, touch || narrowLayout.matches);
  });
  onDetailActivation(button, () => selectSpecies(species, button, true));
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
}, { rootMargin: '0px 0px 240px' });

function renderDexResults(): void {
  if (!pokedex) return;
  dexResults = findSpecies();
  if (!selectedSpecies || !dexResults.slice(0, PAGE_SIZE).includes(selectedSpecies)) {
    selectedSpecies = dexResults[0];
  }
  selectedVarietyId = selectedSpecies && preferredVariety(selectedSpecies)?.id;
  dexList.replaceChildren();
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
  const typeLabel = (type: string) => POKEMON_TYPES[type] ?? titleSlug(type);
  for (const type of [...types].sort((first, second) => typeLabel(first).localeCompare(typeLabel(second), 'zh-CN'))) {
    const option = element('option', '', typeLabel(type));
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
    const data = await fetchJson<Pokedex>('./pokedex.json');
    byId('species-count').textContent = String(data.species.length);
    if (/^[0-9a-f]{40}$/i.test(data.source)) {
      const source = sourceLink(`https://github.com/PokeAPI/pokeapi/tree/${data.source}/data/v2/csv`, `数据快照 ${data.source.slice(0, 7)}`);
      document.querySelector('.source-links')?.append(source);
    }
    populateDexFilters(data);
    for (const control of [searchField, generationField, typeField]) control.disabled = false;
    pokedex = data;
    renderDexResults();
    dexNotice.hidden = true;
    dexLayout.hidden = false;
  } catch (error) {
    console.error(error);
    loadingError(dexNotice, '全国图鉴载入失败。', loadPokedex);
  } finally {
    pokedexLoading = false;
  }
}

function updateView(): void {
  if (location.hash === '#map') view = 'map';
  if (location.hash === '#pokedex') view = 'dex';
  mapView.hidden = view !== 'map';
  dexView.hidden = view !== 'dex';
  mapNav.removeAttribute('aria-current');
  dexNav.removeAttribute('aria-current');
  if (view === 'dex') {
    cancelRegionalRequest();
    dexNav.setAttribute('aria-current', 'page');
    void loadPokedex();
  } else {
    mapNav.setAttribute('aria-current', 'page');
    void loadMap();
  }
}

coreLayers.addEventListener('click', () => setLayers('core'));
extraLayers.addEventListener('click', () => setLayers('extra'));
canvas.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.repeat && !activeScene && selectedRegion) {
    const target = { regionId: selectedRegion.id, placeId: selectedPlaceId };
    if (sceneFor(target) || (!target.placeId && regionalMapFor(target.regionId))) {
      event.preventDefault();
      selectMapTarget(target, true);
    }
  }
});
zoomIn.addEventListener('click', () => map?.zoomBy(1.25));
zoomOut.addEventListener('click', () => map?.zoomBy(1 / 1.25));
resetMap.addEventListener('click', returnToOverview);
byId('dex-filters').addEventListener('submit', event => event.preventDefault());
for (const control of [searchField, generationField, typeField]) {
  control.addEventListener('input', renderDexResults);
}
clearFilters.addEventListener('click', () => {
  searchField.value = generationField.value = typeField.value = '';
  renderDexResults();
  searchField.focus();
});
dexList.addEventListener('focusin', event => {
  if (!dexEnd.hidden && dexList.lastElementChild?.contains(event.target as Node)) appendDexResults();
});
window.addEventListener('hashchange', updateView);
updateView();
