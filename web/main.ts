import { AtlasMap, type Atlas, type Geometry, type Region, type Terrain } from './map.js';
import type { TileScene } from './scene.js';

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
const PLACE_KINDS: Record<string, string> = { city: '城市', town: '城镇', route: '道路', landmark: '地标', waterfall: '瀑布' };
const CONNECTION_KINDS: Record<string, string> = {
  land: '陆路', surf: '冲浪', cave: '洞内通道', ferry: '水路', air: '空路', portal: '传送',
};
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
  const link = element('a', 'reference-link', `${label} ↗`);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

async function fetchAsset(url: string): Promise<Response> {
  const response = await fetch(url);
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
const coreLayers = byId<HTMLButtonElement>('core-layers');
const extraLayers = byId<HTMLButtonElement>('extra-layers');
const zoomIn = byId<HTMLButtonElement>('zoom-in');
const zoomOut = byId<HTMLButtonElement>('zoom-out');
const resetMap = byId<HTMLButtonElement>('reset-map');
const closeScene = byId<HTMLButtonElement>('close-scene');
const frameTitle = byId('map-frame-title');
const worldLegend = byId('world-legend');
const sceneLegend = byId('scene-legend');
const searchField = byId<HTMLInputElement>('dex-search');
const generationField = byId<HTMLSelectElement>('dex-generation');
const typeField = byId<HTMLSelectElement>('dex-type');
const clearFilters = byId<HTMLButtonElement>('clear-filters');
const dexNotice = byId('dex-notice');
const dexLayout = byId('dex-layout');
const dexList = byId<HTMLUListElement>('dex-list');
const dexDetail = byId('dex-detail');
const showMore = byId<HTMLButtonElement>('show-more');

let atlas: Atlas | undefined;
let regionById = new Map<string, Region>();
let scenes: readonly TileScene[] = [];
let map: AtlasMap | undefined;
let mapLoading = false;
let selectedRegion: Region | undefined;
let activeLayers: 'core' | 'extra' = 'core';
let pokedex: Pokedex | undefined;
let pokedexLoading = false;
let selectedSpecies: Species | undefined;
let selectedVarietyId: number | undefined;
let resultLimit = PAGE_SIZE;
let view: 'map' | 'dex' = 'map';

function mapRegion(region = selectedRegion): Region | undefined {
  while (region && !region.placement) {
    region = region.parent ? regionById.get(region.parent) : undefined;
  }
  return region;
}

function drawRegionSelection(): void {
  const mapped = mapRegion();
  map?.closeScene();
  map?.setRegion(mapped?.id ?? null);
  frameTitle.textContent = mapped ? `${mapped.name}地区` : '世界总览';
  closeScene.hidden = true;
  worldLegend.hidden = false;
  sceneLegend.hidden = true;
  canvas.setAttribute('aria-label', mapped
    ? `宝可梦世界示意地图，当前标出${mapped.name}。可用地区索引浏览地点。`
    : '宝可梦世界示意地图。可用旁边的地区索引选择地区。');
}

function sceneButton(scene: TileScene): HTMLButtonElement {
  const button = element('button', 'region-choice');
  button.type = 'button';
  button.append(element('strong', '', `${scene.name}详图`), element('small', '', scene.edition));
  button.addEventListener('click', () => {
    if (!map) return;
    map.openScene(scene);
    frameTitle.textContent = scene.name;
    closeScene.hidden = false;
    worldLegend.hidden = true;
    sceneLegend.hidden = false;
    canvas.setAttribute('aria-label', `${scene.name}的格网详图，${scene.en}。`);
    canvas.focus({ preventScroll: true });
  });
  return button;
}

closeScene.addEventListener('click', () => {
  drawRegionSelection();
  canvas.focus({ preventScroll: true });
});

function selectRegion(region: Region, focus = false): void {
  selectedRegion = region;
  activeLayers = region.role === 'region' ? 'core' : 'extra';
  drawRegionSelection();
  renderRegions();
  regionIndex.scrollTop = 0;
  if (focus) regionIndex.querySelector<HTMLElement>('.region-detail h3')?.focus();
}

function regionButton(region: Region): HTMLButtonElement {
  const button = element('button', 'region-choice');
  button.type = 'button';
  button.setAttribute('aria-pressed', String(region === selectedRegion));
  button.append(element('strong', '', region.name), element('small', '', region.en));
  button.addEventListener('click', () => selectRegion(region, true));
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
  const title = element('div', 'region-detail-heading');
  const back = element('button', 'subtle-button text-button', '返回索引');
  back.type = 'button';
  back.addEventListener('click', () => {
    selectedRegion = undefined;
    drawRegionSelection();
    renderRegions();
    (activeLayers === 'core' ? coreLayers : extraLayers).focus();
  });
  const heading = element('h3', '', region.name);
  heading.tabIndex = -1;
  title.append(heading, back);
  card.append(title, element('p', 'region-english', region.en));

  if (region.placement) {
    const list = element('ul', 'region-list');
    for (const place of region.locations) {
      const item = element('li', 'place-row');
      const names = element('span', 'place-names');
      names.append(element('strong', '', place.name), element('small', '', place.en));
      item.append(names, element('span', 'place-kind', PLACE_KINDS[place.kind] ?? place.kind));
      list.append(item);
    }
    const focusButton = element('button', 'subtle-button', '聚焦地区');
    focusButton.type = 'button';
    focusButton.disabled = !map;
    focusButton.addEventListener('click', () => map?.focusRegion());
    const places = element('div', 'region-subsection');
    places.append(element('h4', '', '已绘地点'), list);
    card.append(focusButton);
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
  if (selectedRegion) fragment.append(regionDetail(selectedRegion));
  if (activeLayers === 'core') {
    if (!selectedRegion) {
      const intro = element('div', 'region-prompt');
      const icon = element('span', 'index-compass');
      icon.setAttribute('aria-hidden', 'true');
      intro.append(icon, element('h3', '', '从地区开始探索'), element('p', '', '选择地图或索引中的地区，查看已绘地点、跨区通路和关联图层。'));
      fragment.append(intro);
    }
    const grid = element('div', 'region-grid');
    const regions = atlas.regions.filter(region => region.role === 'region');
    const order = (region: Region) => {
      const index = REGION_ORDER.indexOf(region.id);
      return index < 0 ? REGION_ORDER.length : index;
    };
    regions.sort((first, second) => order(first) - order(second));
    grid.append(...regions.map(regionButton));
    fragment.append(grid);
    if (!selectedRegion && scenes.length) {
      const section = element('section', 'region-subsection');
      section.append(element('h4', '', '格网详图'), ...scenes.map(sceneButton));
      fragment.append(section);
    }
  } else {
    if (!selectedRegion) fragment.append(element('p', 'layer-intro', '浏览局部图层、历史时期和其他作品的资料索引。'));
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
  regionIndex.replaceChildren(fragment);
}

function setLayers(layer: 'core' | 'extra'): void {
  activeLayers = layer;
  if (selectedRegion && (selectedRegion.role === 'region') !== (layer === 'core')) {
    selectedRegion = undefined;
    drawRegionSelection();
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
      byId('region-count').textContent = String(regions.length).padStart(2, '0');
      byId('location-count').textContent = String(regions.reduce((total, region) => total + region.locations.length, 0));
      renderRegions();
      return data;
    });
    const [data, terrain, geometry, tileScenes] = await Promise.all([
      atlasRequest, fetchJson<Terrain>('./terrain.json'), fetchGeometry(), fetchJson<TileScene[]>('./scenes.json'),
    ]);
    scenes = tileScenes;
    map = new AtlasMap(canvas, data, terrain, geometry, id => {
      const region = regionById.get(id);
      if (region) selectRegion(region);
    });
    drawRegionSelection();
    renderRegions();
    mapStatus.hidden = true;
    canvas.tabIndex = 0;
    for (const control of [zoomIn, zoomOut, resetMap]) control.disabled = false;
  } catch (error) {
    console.error(error);
    loadingError(mapStatus, '地图载入失败。', loadMap);
    if (!atlas) regionIndex.replaceChildren(element('p', 'loading-copy', '地区资料载入失败。'));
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

function selectSpecies(species: Species): void {
  selectedSpecies = species;
  selectedVarietyId = preferredVariety(species)?.id;
  for (const button of dexList.querySelectorAll('button')) {
    button.setAttribute('aria-pressed', String(button.dataset.species === String(species.id)));
  }
  renderDexDetail();
  if (window.matchMedia('(max-width: 760px)').matches) {
    const heading = byId('dex-detail-title');
    heading.focus({ preventScroll: true });
    dexDetail.scrollIntoView({ block: 'start' });
  }
}

function pokemonResult(species: Species): HTMLLIElement {
  const item = element('li');
  const button = element('button', 'pokemon-result');
  button.type = 'button';
  button.dataset.species = String(species.id);
  button.setAttribute('aria-pressed', String(species === selectedSpecies));
  button.setAttribute('aria-controls', 'dex-detail');
  const name = element('span', 'pokemon-name');
  const english = element('small', '', species.names.en ?? titleSlug(species.slug));
  english.lang = 'en';
  name.append(element('strong', '', speciesName(species)));
  if (english.textContent !== speciesName(species)) name.append(english);
  const types = preferredVariety(species)?.types ?? [];
  button.append(element('span', 'dex-number', numberLabel(species.id)), name, typeTags(types));
  button.addEventListener('click', () => selectSpecies(species));
  item.append(button);
  return item;
}

function renderDexResults(filtersChanged = false): void {
  if (!pokedex) return;
  const results = findSpecies();
  if (!selectedSpecies || !results.includes(selectedSpecies)) {
    selectedSpecies = results[0];
    selectedVarietyId = undefined;
  }
  if (filtersChanged && selectedSpecies) selectedVarietyId = preferredVariety(selectedSpecies)?.id;
  const rows = results.slice(0, resultLimit);
  dexList.replaceChildren(...rows.map(pokemonResult));
  byId('result-count').textContent = rows.length < results.length ? `显示 ${rows.length} / ${results.length} 种` : `${results.length} 种`;
  byId('dex-empty').hidden = Boolean(results.length);
  showMore.hidden = rows.length >= results.length;
  clearFilters.disabled = !searchField.value && !generationField.value && !typeField.value;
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
    byId('variety-count').textContent = String(data.species.reduce((total, species) => total + species.varieties.length, 0));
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
    dexNav.setAttribute('aria-current', 'page');
    void loadPokedex();
  } else {
    mapNav.setAttribute('aria-current', 'page');
    void loadMap();
  }
}

coreLayers.addEventListener('click', () => setLayers('core'));
extraLayers.addEventListener('click', () => setLayers('extra'));
zoomIn.addEventListener('click', () => map?.zoomBy(1.25));
zoomOut.addEventListener('click', () => map?.zoomBy(1 / 1.25));
resetMap.addEventListener('click', () => map?.reset());
byId('dex-filters').addEventListener('submit', event => event.preventDefault());
for (const control of [searchField, generationField, typeField]) {
  control.addEventListener('input', () => {
    resultLimit = PAGE_SIZE;
    renderDexResults(true);
  });
}
clearFilters.addEventListener('click', () => {
  searchField.value = generationField.value = typeField.value = '';
  resultLimit = PAGE_SIZE;
  renderDexResults(true);
  searchField.focus();
});
showMore.addEventListener('click', () => {
  const previousLimit = resultLimit;
  resultLimit += PAGE_SIZE;
  renderDexResults();
  if (showMore.hidden) dexList.querySelectorAll('button')[previousLimit]?.focus();
});
window.addEventListener('hashchange', updateView);
updateView();
