import { createTimeControls, timeLabel, type TimeControls } from './time-controls.js';
import type { TimeClock, TimeState } from './time-of-day.js';
import { encounterTime, encounterTimeConditions, periodMask } from './encounter-time.js';
import { localizedName, normalizeMapSearch, localeTags } from './map-locale.js';
import { mapCopy } from './map-copy.js';
import type { AtlasClient } from './atlas-client.js';
import { attachAtlas, type MapController } from './atlas-controller.js';
import { viewKey, type AtlasLocale, type AtlasNames, type Bounds, type FeatureRef, type OverlayFeature, type Point, type ViewRef } from './atlas-types.js';
import { element } from './dom.js';
import { encounterCamera, encounterPlacementMatches, encounterHref, encounterLink, encounterEvidence, matchesEncounter, type Encounter, type EncounterIndex, type EncounterLink,
  type EncounterPlacement, type EncounterLocation, type EncounterOption } from './encounter-data.js';
import { drawEncounterPoint, encounterGrid, encounterRoute, wavePoints } from './encounter-map.js';

const PAGE = 30;
const NAMESPACE = 'ecology-';
const ROUTE_OVERLAY = NAMESPACE + 'route';
const POINT_ZOOM = 2.65;
export type EncounterFocus = { region: string | null; featureId?: string; names: AtlasNames };
type RecordKind = 'places' | 'species';
let indexRequest: Promise<EncounterIndex> | undefined;
const shardCache = new Map<string, Promise<Encounter[]>>();

async function read<T>(path: string): Promise<T> {
  const response = await fetch(new URL('./encounters/' + path, import.meta.url));
  if (!response.ok) throw new Error('Encounter data ' + response.status);
  return await response.json() as T;
}

function loadIndex(): Promise<EncounterIndex> {
  return indexRequest ??= read<EncounterIndex>('index.json').catch(error => {
    indexRequest = undefined;
    throw error;
  });
}

function loadRows(kind: RecordKind, id: number): Promise<Encounter[]> {
  const key = kind + '/' + id + '.json';
  const cached = shardCache.get(key);
  if (cached) {
    shardCache.delete(key);
    shardCache.set(key, cached);
    return cached;
  }
  const request = read<Encounter[]>(key).catch(error => {
    if (shardCache.get(key) === request) shardCache.delete(key);
    throw error;
  });
  shardCache.set(key, request);
  if (shardCache.size > 24) shardCache.delete(shardCache.keys().next().value!);
  return request;
}

function selector(caption: string, options: readonly EncounterOption[], all: string): [HTMLLabelElement, HTMLSelectElement] {
  const label = element('label', 'ecology-field');
  const select = element('select');
  select.setAttribute('aria-label', caption);
  select.append(element('option', '', all));
  select.options[0].value = '';
  for (const { id, name } of options) {
    const entry = element('option', '', name);
    entry.value = String(id);
    select.append(entry);
  }
  label.append(element('span', '', caption), select);
  return [label, select];
}

function link(label: string, href: string, className = 'ecology-link'): HTMLAnchorElement {
  const anchor = element('a', className, label);
  anchor.href = href;
  return anchor;
}

function action(label: string, run: () => void): HTMLButtonElement {
  const button = element('button', 'subtle-button', label);
  button.type = 'button';
  button.addEventListener('click', run);
  return button;
}

export class EncounterPanel {
  private readonly root: HTMLElement;
  private readonly client: AtlasClient;
  private readonly lifetime = new AbortController();
  private readonly kind: 'map' | 'dex';
  private readonly controls = element('div', 'ecology-controls');
  private readonly summary = element('p', 'ecology-summary');
  private readonly records = element('section', 'ecology-records');
  private readonly places = element('div', 'ecology-places');
  private readonly atlasHost = element('div', 'ecology-atlas');
  private readonly canvas = element('canvas');
  private readonly lookup = element('input');
  private readonly legend = element('ul', 'ecology-legend');
  private readonly wave = element('div', 'ecology-wave');
  private readonly dock = element('div', 'ecology-dock');
  private readonly dockName = element('strong');
  private readonly dockPrecision = element('small');
  private readonly reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)');
  private readonly clusters = new Map<string, Bounds>();
  private readonly markerRefs = new Map<string, FeatureRef>();
  private index: EncounterIndex | undefined;
  private locations = new Map<number, EncounterLocation>();
  private speciesRows: Encounter[] | undefined;
  private map: MapController | undefined;
  private ownedMap = false;
  private unbind: Array<() => void> = [];
  private link: EncounterLink = {};
  private region: string | undefined;
  private revision = 0;
  private placeRevision = 0;
  private placeRequest: AbortController | undefined;
  private limit = PAGE;
  private searchResults: EncounterLocation[] = [];
  private markerKey: string | undefined;
  private markerGroups = 0;
  private markerFrame = 0;
  private waveTargets: Point[] = [];
  private waveFrame = 0;
  private routeKey: string | undefined;

  private language: AtlasLocale;
  private compareVersion?: number;
  private readonly comparison = element('div', 'ecology-comparison');
  private readonly onLocationFocus?: (focus: EncounterFocus) => void;
  private readonly onLinkChange?: (link: EncounterLink) => void;
  private readonly clock?: TimeClock;
  private timeState?: TimeState;
  private timeControls?: TimeControls;
  private timeConditions: ReadonlyMap<number, string> = new Map();
  private displayedRecord?: { item: EncounterLocation; rows: Encounter[]; status: HTMLElement; empty?: string };
  private t(key: string): string { return mapCopy(key, this.language); }
  private name(names: AtlasNames | undefined, fallback = ''): string {
    return names ? localizedName(names, this.language) : fallback;
  }
  private locationName(item: EncounterLocation): string { return this.name(item.names, item.name); }
  private areaName(item: EncounterLocation, id: number): string { return this.name(item.areaNames?.[id], item.areas[id]); }
  private speciesName(id: number): string {
    return this.name(this.index?.speciesNames?.[id], this.index?.species[id] ?? String(id));
  }

  constructor(root: HTMLElement, client: AtlasClient, kind: 'map' | 'dex', map?: MapController, viewport?: HTMLElement, language: AtlasLocale = map?.language() ?? 'zh',
    onLocationFocus?: (focus: EncounterFocus) => void, onLinkChange?: (link: EncounterLink) => void, clock?: TimeClock) {
    this.root = root;
    this.client = client;
    this.kind = kind;
    this.onLocationFocus = onLocationFocus;
    this.onLinkChange = onLinkChange;
    this.clock = clock;
    if (clock) {
      const unsubscribe = clock.subscribe(state => {
        if (!this.root.closest('[hidden]') && this.root.isConnected) this.setTimeState(state);
      });
      this.lifetime.signal.addEventListener('abort', unsubscribe, { once: true });
    }
    this.timeState = clock?.get();
    this.language = language;
    this.summary.setAttribute('role', 'status');
    this.records.setAttribute('aria-label', this.t('地点遭遇记录'));
    this.legend.setAttribute('aria-label', this.t('分布图例'));
    this.legend.hidden = true;
    this.wave.setAttribute('aria-hidden', 'true');
    this.dock.hidden = true;
    this.atlasHost.hidden = true;
    if (kind === 'dex') {
      this.canvas.setAttribute('aria-label', this.t('宝可梦分布地图'));
      const zoom = element('div', 'ecology-map-controls');
      const zoomIn = action('+', () => this.map?.renderer.zoomBy(1.3));
      const zoomOut = action('−', () => this.map?.renderer.zoomBy(1 / 1.3));
      zoomIn.dataset.localeLabel = '放大';
      zoomIn.setAttribute('aria-label', this.t('放大'));
      zoomOut.dataset.localeLabel = '缩小';
      zoomOut.setAttribute('aria-label', this.t('缩小'));
      const overview = action(this.t('总览'), () => {
        this.map?.showWorld();
        this.map?.renderer.reset();
      });
      overview.dataset.localeText = '总览';
      zoom.append(zoomIn, zoomOut, overview);
      this.atlasHost.append(this.canvas, this.wave, zoom);
    } else {
      const detail = action(this.t('看遭遇'), () => this.records.querySelector('h4')?.focus());
      detail.setAttribute('aria-label', this.t('查看当前地点的遭遇记录'));
      const place = element('div');
      place.append(this.dockName, this.dockPrecision);
      this.dock.append(place, detail);
      viewport?.append(this.wave, this.dock);
    }
    this.root.replaceChildren(this.controls, this.summary, this.atlasHost, this.legend, this.records, this.places);
    if (map) this.useMap(map);
  }

  async show(next: EncounterLink = {}): Promise<void> {
    const revision = ++this.revision;
    ++this.placeRevision;
    this.placeRequest?.abort();
    this.link = { ...next };
    this.timeState = this.clock?.get() ?? this.timeState;
    this.updateTimeLink();
    this.region = undefined;
    this.lookup.value = '';
    this.displayedRecord = undefined;
    this.limit = PAGE;
    this.speciesRows = undefined;
    this.records.replaceChildren();
    this.places.replaceChildren();
    this.controls.replaceChildren();
    this.dock.hidden = true;
    this.summary.textContent = this.t('正在载入生态分布…');
    try {
      const full = await loadIndex();
      const index = this.client.unova ? { ...full, locations: full.locations.filter(l => this.client.includesPlace(l.featureId)) } : full;
      const rows = next.species && index.speciesAvailable.includes(next.species)
        ? await loadRows('species', next.species) : [];
      if (revision !== this.revision || this.lifetime.signal.aborted) return;
      this.index = index;
      this.timeConditions = encounterTimeConditions(index.conditions);
      this.locations = new Map(index.locations.map(location => [location.id, location]));
      this.speciesRows = next.species ? rows : undefined;
      this.renderControls();
      this.refresh();
      if (next.location && this.locations.has(next.location)) await this.openLocation(next.location, this.kind === 'map', next.area);
      if (this.kind === 'dex') await this.openPreview();
    } catch {
      if (revision !== this.revision || this.lifetime.signal.aborted) return;
      this.summary.replaceChildren(this.t('生态分布载入失败。'), action(this.t('重试'), () => void this.show(next)));
    }
  }

  hasSelectedPlacement(view: ViewRef): boolean {
    const location = this.link.location ? this.locations.get(this.link.location) : undefined;
    if (!location) return false;
    const key = viewKey(view);
    const area = this.link.area && location.areaAnchors?.[this.link.area];
    return (area ? area.placements : location?.placements)?.some(spot =>
      viewKey(spot.view) === key && this.matchesPlacement(location, spot)) ?? false;
  }

  featureSelected(featureId: string): void {
    const view = this.map && viewKey(this.map.getState().view);
    for (const item of this.index?.locations ?? []) {
      const area = Object.entries(item.areaAnchors ?? {}).find(([, point]) => point.featureId === featureId
        && point.placements.some(spot => viewKey(spot.view) === view && this.matchesPlacement(item, spot)));
      if (area) {
        if (this.link.location !== item.id || this.link.area !== +area[0]) void this.openLocation(item.id, false, +area[0]);
        return;
      }
    }
    const location = this.index?.locations.find(item => item.featureId === featureId
      && (!this.link.version || item.versions.includes(this.link.version))
      && item.placements.some(spot => viewKey(spot.view) === view && this.matchesPlacement(item, spot)));
    if (location && (this.link.location !== location.id || this.link.area)) void this.openLocation(location.id);
  }

  private async openPreview(): Promise<void> {
    if (this.map || !this.candidates().some(item => this.isMappable(item))) return;
    this.atlasHost.hidden = false;
    const map = await attachAtlas(this.canvas, { client: this.client, activation: 'notify', locale: this.language, signal: this.lifetime.signal,
      sharedClock: this.clock });
    if (this.lifetime.signal.aborted) { map.destroy(); return; }
    this.ownedMap = true;
    this.useMap(map);
    this.renderMarkers();
    const active = this.link.location && this.locations.get(this.link.location);
    if (active) await this.focusLocation(map, active, this.lifetime.signal);
  }

  private useMap(map: MapController): void {
    this.map = map;
    this.unbind.push(
      map.presentOverlayPoints(NAMESPACE, { instanceKind: 'encounter', draw: drawEncounterPoint, pick: feature => this.pickMarker(feature) }),
      map.on('viewchange', () => {
        if (this.kind === 'map') queueMicrotask(() => this.setLanguage(map.language()));
        this.scheduleMarkers();
      }),
      map.on('localechange', () => {
        if (this.kind === 'map') queueMicrotask(() => this.setLanguage(map.language()));
      }),
      map.on('camerachange', ({ view, payload: { camera } }) => {
        if (this.wave.hasChildNodes()) this.wave.replaceChildren();
        const mode = this.clustersAt(view.kind, camera.scale) ? ':region' : ':places';
        if (!this.markerKey?.endsWith(mode)) this.scheduleMarkers();
      }),
      map.on('cameraidle', () => this.playWave()),
      map.on('layerchange', ({ payload }) => {
        if (payload.layerId !== 'annotations') return;
        this.scheduleMarkers(true);
        if (!payload.visible) this.wave.replaceChildren();
      }),
      map.on('selectionchange', ({ payload: { selection } }) => {
        if (this.kind === 'map' && selection?.namespace === 'pokeco') this.featureSelected(selection.id);
      }),
    );
  }

  private pickMarker({ id }: FeatureRef): void {
    const map = this.map!;
    const bounds = this.clusters.get(id);
    if (bounds) {
      const [left, top, right, bottom] = bounds;
      map.setCamera(encounterCamera({ view: { kind: 'world' }, anchor: [left, top], bounds }, map.renderer.viewportSize,
        map.renderer.fitScale, 90, 1, POINT_ZOOM + .1));
    } else {
      const point = /^loc-(\d+)(?:-area-(\d+))?$/.exec(id);
      if (point) void this.openLocation(+point[1], true, Number(point[2]) || undefined);
    }
  }

  setLanguage(language: AtlasLocale): void {
    if (this.language === language || this.lifetime.signal.aborted) return;
    this.language = language;
    if (this.ownedMap) this.map?.setLocale(language);
    this.records.setAttribute('aria-label', this.t('地点遭遇记录'));
    this.canvas.setAttribute('aria-label', this.t('宝可梦分布地图'));
    this.legend.setAttribute('aria-label', this.t('分布图例'));
    for (const button of this.atlasHost.querySelectorAll<HTMLButtonElement>('[data-locale-text], [data-locale-label]')) {
      if (button.dataset.localeText) button.textContent = this.t(button.dataset.localeText);
      if (button.dataset.localeLabel) button.setAttribute('aria-label', this.t(button.dataset.localeLabel));
    }
    const detail = this.dock.querySelector('button');
    if (detail) {
      detail.textContent = this.t('看遭遇');
      detail.setAttribute('aria-label', this.t('查看当前地点的遭遇记录'));
    }
    if (!this.index || !this.controls.childElementCount) return;
    this.renderControls();
    this.refresh();
    const title = this.records.querySelector('h4');
    const item = this.link.location && this.locations.get(this.link.location);
    if (title && item) title.textContent = this.link.area ? this.areaName(item, this.link.area) : this.locationName(item);
    const record = this.displayedRecord;
    if (record) {
      for (const child of [...this.records.children].slice(2)) child.remove();
      this.renderPlaceContext(record.item);
      this.renderRecordContent(record.item, record.rows, record.status, record.empty);
    }
  }

  private updateTimeLink(): void {
    const time = this.timeState;
    if (!time) return;
    if (time.enabled || time.mode !== 'day' || this.link.matchTime || this.link.time !== undefined) {
      this.link.time = time.mode;
      this.link.lighting = time.enabled;
    }
  }

  setTimeState(next: TimeState): void {
    const previous = this.timeState;
    this.timeState = next;
    this.updateTimeLink();
    this.timeControls?.refresh(next, key => this.t(key));
    this.updateTimeNotice();
    if (!this.index) return;
    if (this.link.matchTime && previous?.resolved !== next.resolved) this.refreshTimeFilter();
    else if (previous?.mode !== next.mode || previous?.enabled !== next.enabled) {
      this.onLinkChange?.(this.link);
      for (const anchor of this.root.querySelectorAll<HTMLAnchorElement>('a[href^="#map/ecology"], a[href^="#pokedex/"]')) {
        const target = encounterLink(anchor.hash);
        if (target) anchor.href = encounterHref(anchor.hash.startsWith('#map') ? 'map' : 'dex',
          { ...target, time: this.link.time, lighting: this.link.lighting, matchTime: this.link.matchTime });
      }
    }
  }

  private refreshTimeFilter(): void {
    this.updateTimeLink();
    this.onLinkChange?.(this.link);
    this.limit = PAGE;
    this.refresh();
    if (this.link.location) void this.openLocation(this.link.location, false, this.link.area);
  }

  private timeMatches(row: Encounter): boolean {
    if (!this.link.matchTime || !this.timeState) return true;
    const evidence = encounterTime(row, this.timeConditions, this.index?.duskVersions?.includes(row[3]));
    return Boolean(evidence.mask & periodMask(this.timeState.resolved));
  }

  private locationTimeMatches(location: EncounterLocation): boolean {
    if (!this.link.matchTime || !this.timeState || !location.timeByVersion) return true;
    const values = this.link.version ? [location.timeByVersion[this.link.version] ?? 0] : Object.values(location.timeByVersion);
    return values.some(value => value & periodMask(this.timeState!.resolved));
  }

  private timeSettings(open?: boolean): HTMLElement | undefined {
    if (!this.clock || !this.timeState) return;
    const host = element('div', 'ecology-time-settings');
    const details = element('details', 'ecology-lighting');
    details.append(element('summary', '', this.t('昼夜光照')));
    details.open = open ?? this.timeState.enabled;
    this.timeControls = createTimeControls(details, (mode, enabled) => this.clock!.set(mode, enabled));
    this.timeControls.refresh(this.timeState, key => this.t(key));
    const filter = element('label', 'ecology-time-filter');
    const input = element('input');
    input.type = 'checkbox';
    input.dataset.matchTime = '';
    input.checked = this.link.matchTime === true;
    filter.append(input, element('span', '', this.t('按地图时段筛选')));
    const notice = element('small', 'ecology-time-note');
    notice.dataset.timeFilterNote = '';
    input.addEventListener('change', () => {
      this.link.matchTime = input.checked || undefined;
      this.refreshTimeFilter();
      this.updateTimeNotice();
    });
    host.append(filter, notice, details);
    return host;
  }

  private updateTimeNotice(): void {
    const notice = this.controls.querySelector<HTMLElement>('[data-time-filter-note]');
    if (!notice || !this.timeState) return;
    const period = this.timeState.resolved;
    const version = this.link.version;
    const unknown = version && !this.index?.timedVersions?.includes(version);
    const duskFallback = period === 'dusk' && (!version || this.index?.dayFallbackVersions?.includes(version));
    notice.textContent = this.link.matchTime ? timeLabel(period, key => this.t(key)) + ' · '
      + this.t(unknown ? '无时段资料，保留全部记录' : duskFallback ? '黄昏沿用来源中的白天条件' : '已按当前时段筛选') : this.t('显示全部时段');
  }

  private renderControls(): void {
    const index = this.index!;
    const labels = (options: EncounterOption[]) => options.map(option => ({ ...option, name: this.name(option.names, option.name) }));
    const [version, versionInput] = selector(this.t('版本'), labels(index.versions), this.t('全部版本'));
    const [method, methodInput] = selector(this.t('方式'), labels(index.methods), this.t('全部方式'));
    const [condition, conditionInput] = selector(this.t('条件'), labels(index.conditions), this.t('全部条件'));
    const previousAdvanced = this.controls.querySelector<HTMLDetailsElement>('.ecology-advanced')?.open;
    const previousLighting = this.controls.querySelector<HTMLDetailsElement>('.ecology-lighting')?.open;
    const advanced = element('details', 'ecology-advanced');
    advanced.append(element('summary', '', this.t('方式与条件')), method, condition);
    const region = element('label', 'ecology-field');
    const regionInput = element('select');
    regionInput.setAttribute('aria-label', this.t('地区'));
    const any = element('option', '', this.t('全部地区'));
    any.value = '';
    regionInput.append(any);
    for (const [id, name] of Object.entries(index.regions)) {
      const option = element('option', '', this.name(index.regionNames?.[id], name));
      option.value = id;
      regionInput.append(option);
    }
    const unknown = element('option', '', this.t('待归属地点'));
    unknown.value = 'unassigned';
    regionInput.append(unknown);
    region.append(element('span', '', this.t('地区')), regionInput);
    const search = element('label', 'ecology-field ecology-search');
    this.lookup.type = 'search';
    this.lookup.setAttribute('aria-label', this.t('地点'));
    this.lookup.placeholder = this.t('搜索地点');
    search.append(element('span', '', this.t('地点')), this.lookup);
    regionInput.value = this.region ?? '';
    versionInput.value = String(this.link.version ?? '');
    methodInput.value = String(this.link.method ?? '');
    conditionInput.value = String(this.link.condition ?? '');
    advanced.open = previousAdvanced ?? Boolean(this.link.method || this.link.condition);
    const update = () => {
      const previousVersion = this.link.version;
      this.link.version = Number(versionInput.value) || undefined;
      this.link.method = Number(methodInput.value) || undefined;
      this.link.condition = Number(conditionInput.value) || undefined;
      this.onLinkChange?.(this.link);
      this.region = regionInput.value || undefined;
      this.limit = PAGE;
      this.updateTimeNotice();
      this.refresh();
      if (this.link.location) {
        const selected = this.locations.get(this.link.location);
        const followEdition = Boolean(selected?.placementSource && previousVersion !== this.link.version);
        void this.openLocation(this.link.location, followEdition, this.link.area);
      }
    };
    for (const control of [versionInput, methodInput, conditionInput, regionInput]) control.addEventListener('change', update);
    this.lookup.oninput = () => {
      this.limit = PAGE;
      this.refresh();
    };
    this.controls.replaceChildren(version, region, search, advanced);
    const time = this.timeSettings(previousLighting);
    if (time) this.controls.append(time);
    this.updateTimeNotice();
    if (this.kind === 'dex') {
      const [compare, pick] = selector(this.t('对比另一个版本'), labels(index.versions), this.t('选择对比版本'));
      pick.value = String(this.compareVersion ?? '');
      pick.addEventListener('change', () => {
        this.compareVersion = Number(pick.value) || undefined;
        this.renderComparison();
      });
      this.controls.append(compare, this.comparison);
    }
    if (this.kind === 'map' && this.link.species) {
      const active = element('p', 'ecology-active-species', this.speciesName(this.link.species));
      active.append(action(this.t('显示全部宝可梦'), () => {
        this.link.species = undefined;
        this.speciesRows = undefined;
        this.renderControls();
        this.refresh();
        if (this.link.location) void this.openLocation(this.link.location, false, this.link.area);
      }));
      this.controls.prepend(active);
    }
  }

  // Intersect scoped entrances with this species' evidence even in All versions.
  // A source location can contain records for unrelated games (e.g. 675).
  private readonly versionsByLocation = new Map<number, Set<number>>();

  private matchesPlacement(location: EncounterLocation, spot: EncounterPlacement): boolean {
    const games = this.versionsByLocation.get(location.id);
    if (this.speciesRows && !games) return false;
    return encounterPlacementMatches(spot, this.link.version, games);
  }

  private candidates(): EncounterLocation[] {
    if (!this.index) return [];
    this.versionsByLocation.clear();
    const known = this.versionsByLocation;
    if (this.speciesRows) for (const row of this.speciesRows) {
      if (!matchesEncounter(row, this.link) || !this.timeMatches(row)) continue;
      let games = known.get(row[1]);
      if (!games) known.set(row[1], games = new Set());
      games.add(row[3]);
    }
    return this.index.locations.filter(location =>
      (!this.region || (location.region ?? 'unassigned') === this.region)
      && (this.speciesRows ? known.has(location.id) : location.versions.length
        && (!this.link.version || location.versions.includes(this.link.version)) && this.locationTimeMatches(location)));
  }

  private refresh(): void {
    const candidates = this.candidates();
    const query = normalizeMapSearch(this.lookup.value);
    this.searchResults = query ? candidates.filter(item => normalizeMapSearch([
      item.featureId, this.regionName(item), item.name, ...Object.values(item.names ?? {}), ...Object.values(item.areas),
      ...Object.values(item.areaNames ?? {}).flatMap(Object.values),
    ].join(' ')).includes(query)) : candidates;
    const claimed = this.searchResults.filter(location => this.isMappable(location)).length;
    const hasVersion = !this.link.version || this.index?.locations.some(item => item.versions.includes(this.link.version!));
    const hasRegion = !this.region || this.index?.locations.some(item => (item.region ?? 'unassigned') === this.region && item.versions.length);
    this.summary.textContent = candidates.length
      ? (this.language === 'zh' ? `${this.searchResults.length} 个${query ? '匹配' : ''}地点 · ${claimed} 个可定位`
        : this.searchResults.length + this.t('地点数') + ' · ' + claimed + this.t('可定位数'))
      : this.speciesRows?.length === 0 ? this.t('当前快照没有收录此宝可梦的遭遇资料。')
        : !hasVersion ? this.t('当前快照没有收录此版本的遭遇资料。')
          : !hasRegion ? this.t('当前快照没有收录此地区的遭遇资料。') : this.t('当前筛选没有匹配的遭遇地点。');
    if (this.speciesRows?.length === 0) {
      const gap = this.index?.missingSpeciesEvidence?.find(item => item.id === this.link.species);
      if (gap?.predecessor) {
        this.summary.append(' ', this.t('资料已收录进化关系，可在资料页查看。'));
      }
    }
    this.renderPlaceList();
    this.renderComparison();
    this.markerKey = undefined;
    this.renderMarkers();
  }

  private renderComparison(): void {
    const index = this.index;
    const primary = this.link.version;
    const secondary = this.compareVersion;
    this.comparison.replaceChildren();
    this.comparison.hidden = this.kind !== 'dex' || !secondary;
    if (this.comparison.hidden || !index || !secondary) return;
    if (!primary || primary === secondary) {
      this.comparison.append(element('p', 'empty-copy', this.t('请选择两个不同的版本。')));
      return;
    }
    const names = new Map(index.versions.map(row => [row.id, this.name(row.names, row.name)]));
    const methodNames = new Map(index.methods.map(row => [row.id, row]));
    const special = new Set(['gift', 'gift-egg', 'npc-trade', 'colosseum-bonus-disc-us', 'colosseum-bonus-disc-jpn',
      'pokemon-channel-pal', 'pokemon-ranger', 'pokemon-battle-revolution', 'new-york-pokecenter-wish-eggs', 'snag', 'snag-rematch', 'reviewed-tera-raid-event']);
    for (const version of [primary, secondary]) {
      const available = (this.speciesRows ?? []).filter(row => matchesEncounter(row, { version, variety: this.link.variety }));
      const rows = available.filter(row => this.timeMatches(row));
      const section = element('section', 'ecology-edition-card');
      section.dataset.editionComparison = String(version);
      section.append(element('h4', '', names.get(version) ?? String(version)));
      if (!rows.length) {
        section.append(element('p', 'empty-copy', this.t(available.length ? '当前筛选没有匹配的遭遇地点。' : '当前快照没有收录此版本的遭遇资料。')));
      } else {
        const methodIds = new Set(rows.map(row => row[6]));
        const locations = new Set(rows.map(row => row[1]));
        const mappable = [...locations].filter(id => this.locations.get(id)?.placements
          .some(spot => encounterPlacementMatches(spot, version))).length;
        section.append(element('p', 'ecology-summary', `${locations.size}${this.t('地点数')} · ${mappable}${this.t('可定位数')}`));
        for (const isSpecial of [false, true]) {
          const options = [...methodIds].map(id => methodNames.get(id)).filter(option => option && special.has(option.slug ?? '') === isSpecial);
          if (!options.length) continue;
          const list = element('ul', '');
          for (const option of options) {
            if (!option) continue;
            const item = element('li', '', this.name(option.names, option.name));
            item.title = option.names?.en ?? option.name;
            list.append(item);
          }
          section.append(element('strong', '', this.t(isSpecial ? '特殊取得' : '野外或固定遭遇')), list);
        }
      }
      this.comparison.append(section);
    }
    const source = link(this.t('查看遭遇来源'), index.source.repository + '/blob/' + index.source.commit + '/data/v2/csv/encounters.csv');
    source.className = 'ecology-source';
    this.comparison.append(source);
    if (this.speciesRows?.some(row => encounterEvidence(index, row))) this.appendEvidenceLinks(this.comparison);
  }

  private renderPlaceList(): void {
    const matches = [...this.searchResults];
    matches.sort((a, b) => Number(this.isMappable(b)) - Number(this.isMappable(a))
      || this.regionName(a).localeCompare(this.regionName(b), localeTags[this.language]) || this.locationName(a).localeCompare(this.locationName(b), localeTags[this.language], { numeric: true }));
    const list = element('ul', 'ecology-list');
    for (const item of matches.slice(0, this.limit)) {
      const row = element('li', 'ecology-location');
      const button = element('button', 'ecology-location-button');
      button.type = 'button';
      button.dataset.encounterLocation = String(item.id);
      button.setAttribute('aria-pressed', String(item.id === this.link.location));
      button.append(element('strong', '', this.locationName(item)), element('small', '',
        this.regionName(item) + (this.isMappable(item) ? '' : ' · ' + this.t('坐标待绘'))));
      button.addEventListener('click', () => void this.openLocation(item.id, this.isMappable(item)));
      row.append(button);
      if (this.kind === 'dex') row.append(link(this.t('在大地图查看'), encounterHref('map', {
        ...this.link, location: item.id, area: this.link.location === item.id ? this.link.area : undefined,
      })));
      list.append(row);
    }
    this.places.replaceChildren(list);
    if (!matches.length && this.lookup.value.trim()) this.places.append(element('p', 'empty-copy', this.t('没有匹配的地点。')));
    if (matches.length > this.limit) this.places.append(action(this.t('查看更多地点'), () => {
      this.limit += PAGE;
      this.renderPlaceList();
    }));
  }

  private regionName(location: EncounterLocation): string {
    return this.name(this.index?.regionNames?.[location.region ?? ''], this.index?.regions[location.region ?? ''] ?? location.region ?? this.t('待归属'));
  }

  private scheduleMarkers(force = false): void {
    if (force) this.markerKey = undefined;
    if (this.markerFrame) return;
    this.markerFrame = requestAnimationFrame(() => {
      this.markerFrame = 0;
      this.renderMarkers();
    });
  }

  private clustersAt(view: 'world' | 'region' | 'scene', scale: number): boolean {
    return view === 'world' && scale < POINT_ZOOM && this.searchResults.length > (this.kind === 'map' ? 16 : 24);
  }

  private renderMarkers(): void {
    const map = this.map;
    if (!map || !this.index) return;
    const { view, camera } = map.getState();
    const currentView = viewKey(view);
    const clustered = this.clustersAt(view.kind, camera.scale);
    const key = currentView + (clustered ? ':region' : ':places');
    if (this.markerKey === key) return;
    this.markerKey = key;
    this.clusters.clear();
    this.markerRefs.clear();
    const matchingAreas = this.speciesRows && new Set(this.speciesRows.filter(row => matchesEncounter(row, this.link) && this.timeMatches(row)).map(row => row[2]));
    const points = this.searchResults.flatMap<{ at: Point; location: EncounterLocation; area?: number }>(location => {
      const spot = location.placements.find(item => viewKey(item.view) === currentView && this.matchesPlacement(location, item));
      let mappedFloor = false;
      const areas = Object.entries(location.areaAnchors ?? {}).flatMap(([id, area]) => {
        const areaId = Number(id);
        const placement = area.placements.find(item => viewKey(item.view) === currentView);
        if (placement) mappedFloor = true;
        return placement && (!matchingAreas || matchingAreas.has(areaId)) ? [{ at: placement.anchor, location, area: areaId }] : [];
      });
      // A mapped floor supersedes the cave-wide pin, even when the species only occurs elsewhere.
      if (spot && !mappedFloor) return [{ at: spot.anchor, location }];
      return areas;
    });
    const features: OverlayFeature[] = clustered
      ? [...Map.groupBy(points, item => item.location.region ?? 'other')].map(([region, group]) => {
        const id = 'region-' + region;
        const xs = group.map(point => point.at[0]);
        const ys = group.map(point => point.at[1]);
        const bounds: Bounds = [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
        this.clusters.set(id, bounds);
        return { id, label: `${this.regionName(group[0].location)} · ${group.length} 个分布地点`, interactive: true,
          geometry: { type: 'Point', coordinates: [(bounds[0] + bounds[2]) / 2, (bounds[1] + bounds[3]) / 2] },
          style: { markerSize: group.length > 99 ? 15 : 12 }, properties: { count: group.length } };
      })
      : points.map(({ location, at, area }) => ({
        id: 'loc-' + location.id + (area ? '-area-' + area : ''), label: area ? this.areaName(location, area) : this.locationName(location), interactive: true,
        geometry: { type: 'Point', coordinates: at }, style: { markerSize: area ? 8 : 6.5 }, properties: { area: Boolean(area) },
      }));
    const groups = Math.ceil(features.length / 512);
    for (let index = 0; index < groups; index++) {
      const namespace = NAMESPACE + index;
      const batch = features.slice(index * 512, (index + 1) * 512);
      for (const feature of batch) this.markerRefs.set(feature.id, { namespace, id: feature.id });
      map.setOverlay({ id: namespace, view, order: 2, features: batch });
    }
    for (let index = groups; index < this.markerGroups; index++) map.removeOverlay(NAMESPACE + index);
    this.markerGroups = groups;
    this.waveTargets = features.flatMap(({ geometry }) => geometry.type === 'Point' ? [geometry.coordinates] : []);
    this.updateMapDetail();
    this.playWave();
  }

  private playWave(): void {
    cancelAnimationFrame(this.waveFrame);
    if (this.reducedMotion.matches || !this.waveTargets.length) {
      this.wave.replaceChildren();
      return;
    }
    this.waveFrame = requestAnimationFrame(() => {
      const map = this.map;
      if (!map || !this.wave.getClientRects().length || !map.listLayers().some(layer => layer.id === 'annotations' && layer.visible)) return;
      const points = wavePoints(this.waveTargets.map(point => map.project(point)), map.renderer.viewportSize);
      this.wave.replaceChildren(...points.map(([x, y], index) => {
        const ring = element('span');
        ring.style.left = x + 'px';
        ring.style.top = y + 'px';
        ring.style.animationDelay = index * 88 + 'ms';
        ring.addEventListener('animationend', () => ring.remove(), { once: true });
        return ring;
      }));
    });
  }

  private updateMapDetail(): void {
    const map = this.map;
    if (!map) return;
    const { view } = map.getState();
    const currentView = viewKey(view);
    const item = this.link.location && this.locations.get(this.link.location);
    const area = this.link.area && item && item.areaAnchors?.[this.link.area] ? this.link.area : undefined;
    const id = 'loc-' + this.link.location + (area ? '-area-' + area : '');
    const ref = this.markerRefs.get(id);
    const visible = map.listLayers().some(layer => layer.id === 'annotations' && layer.visible);
    const selected = ref && item && visible ? item : undefined;
    if (selected && ref) map.setSelection(ref);
    const bounds = selected && !area && selected.placements.find(spot => viewKey(spot.view) === currentView && this.matchesPlacement(selected, spot))?.bounds;
    const routeKey = bounds && selected.featureId ? currentView + ':' + selected.featureId : undefined;
    if (routeKey !== this.routeKey) {
      if (this.routeKey) map.removeOverlay(ROUTE_OVERLAY);
      this.routeKey = routeKey;
      const grid = routeKey && encounterGrid(map, selected?.region);
      if (grid && selected?.featureId) {
        map.setOverlay({ id: ROUTE_OVERLAY, view, order: 1, features: encounterRoute(map, grid, selected.featureId) });
      }
    }
    const entries: [string, string][] = this.clusters.size
      ? [['cluster', '数字为地区内地点数']]
      : [['place', '地点定位']];
    if ([...this.markerRefs.keys()].some(key => key.includes('-area-'))) entries.push(['area', '已绘遭遇分区']);
    if (routeKey) entries.push(['route', '已绘线路范围']);
    this.legend.replaceChildren(...entries.map(([kind, label]) => {
      const entry = element('li', '', this.t(label));
      const icon = element('span', 'ecology-key-' + kind);
      icon.setAttribute('aria-hidden', 'true');
      entry.prepend(icon);
      return entry;
    }));
    this.legend.hidden = !this.markerRefs.size || !visible;
    this.dock.hidden = !selected;
    if (selected) {
      this.dockName.textContent = area ? this.areaName(selected, area) : this.locationName(selected);
      this.dockPrecision.textContent = this.t(area ? '已绘遭遇分区' : routeKey ? '已绘线路范围' : '地点定位');
    }
  }

  private async openLocation(id: number, locate = false, area?: number): Promise<void> {
    const item = this.locations.get(id);
    if (!item) return;
    const areaName = area ? this.areaName(item, area) : undefined;
    this.link.area = areaName ? area : undefined;
    this.link.location = id;
    this.onLinkChange?.(this.link);
    this.placeRequest?.abort();
    const request = new AbortController();
    this.placeRequest = request;
    const revision = ++this.placeRevision;
    this.displayedRecord = undefined;
    const title = element('h4', '', areaName ?? this.locationName(item));
    title.tabIndex = -1;
    const status = element('p', 'ecology-summary', this.t('正在载入地点…'));
    status.setAttribute('role', 'status');
    this.records.replaceChildren(title, status);
    this.updateMapDetail();
    this.renderPlaceContext(item);
    for (const button of this.places.querySelectorAll<HTMLButtonElement>('[data-encounter-location]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.encounterLocation) === id));
    }
    try {
      if (locate && this.map) await this.focusLocation(this.map, item, request.signal);
      const all = this.speciesRows ?? (item.versions.length ? await loadRows('places', id) : []);
      if (revision !== this.placeRevision || this.lifetime.signal.aborted) return;
      const rows = all.filter(row => row[1] === id && (!this.link.area || row[2] === this.link.area) && matchesEncounter(row, this.link) && this.timeMatches(row));
      const empty = rows.length ? undefined : all.some(row => row[1] === id)
        ? '当前筛选没有匹配的记录。' : '快照未收录此地点的遭遇资料。';
      this.displayedRecord = { item, rows, status, empty };
      this.renderRecordContent(item, rows, status, empty);
    } catch {
      if (revision !== this.placeRevision || this.lifetime.signal.aborted) return;
      status.replaceChildren(this.t('遭遇记录载入失败。'), action(this.t('重试'), () => void this.openLocation(id, locate, area)));
    }
  }

  private async focusLocation(map: MapController, item: EncounterLocation, signal: AbortSignal): Promise<void> {
    const current = map.getState().view;
    const area = this.link.area && item.areaAnchors?.[this.link.area] || undefined;
    const positions = (area?.placements ?? item.placements).filter(spot => this.matchesPlacement(item, spot));
    const spot = positions.find(candidate => viewKey(candidate.view) === viewKey(current))
      ?? positions.find(candidate => candidate.view.kind === 'world') ?? positions[0];
    if (!spot) return;
    const sameView = viewKey(spot.view) === viewKey(current);
    if (!sameView) await map.setView(spot.view, { signal });
    if (signal.aborted || this.lifetime.signal.aborted) return;
    const { renderer } = map;
    const grid = encounterGrid(map, item.region);
    const cell = grid?.cell ?? map.views.find(({ view }) => viewKey(view) === viewKey(spot.view))?.coordinates?.cell ?? 1;
    const context = spot.view.kind === 'world' && !grid ? 100 : cell * (this.link.area ? 22 : spot.bounds ? 42 : 46);
    map.setCamera(encounterCamera(spot, renderer.viewportSize, renderer.fitScale * renderer.cellScale,
      context, sameView ? map.getState().camera.scale : 1, spot.view.kind === 'world' ? POINT_ZOOM + .1 : 1));
    this.updateMapDetail();
    const areaId = area ? this.link.area : undefined;
    const label = areaId ? this.areaName(item, areaId) : item.name;
    this.onLocationFocus?.({
      region: item.region,
      featureId: area?.featureId ?? item.featureId,
      names: (areaId ? item.areaNames?.[areaId] : item.names) ?? { en: label, zh: label },
    });
  }

  private isMappable(item: EncounterLocation): boolean {
    return item.placements.some(spot => this.matchesPlacement(item, spot));
  }

  private renderPlaceContext(item: EncounterLocation): void {
    const mappedArea = this.link.area && item.areaAnchors?.[this.link.area];
    if (this.isMappable(item)) this.records.append(element('p', 'ecology-precision', this.t(mappedArea
      ? '定位到已绘制的遭遇分区。' : item.placements.some(spot => spot.bounds && this.matchesPlacement(item, spot))
        ? '沿已绘线路定位，具体遇敌条件见下方版本记录。' : '定位到地点，具体遇敌分区见下方版本记录。')));
    if (this.kind === 'dex' && this.link.area && item.areaAnchors?.[this.link.area]) {
      this.records.append(link(this.t('在大地图查看此处'), encounterHref('map', this.link)));
    }
  }

  private renderRecordContent(item: EncounterLocation, rows: Encounter[], status: HTMLElement, empty?: string): void {
    status.textContent = empty ? this.t(empty) : rows.length
      + (this.language === 'zh' ? ' 条来源记录' : this.t('来源记录数'))
      + (this.isMappable(item) ? '' : ' · ' + this.t('坐标待绘'));
    if (rows.length) {
      if (rows.some(row => encounterEvidence(this.index!, row))) this.appendEvidenceLinks(this.records, rows);
      this.renderRecords(item, rows);
    }
  }

  private appendEvidenceLinks(host: HTMLElement, rows = this.speciesRows ?? []): void {
    const sources = new Set(rows.map(row => encounterEvidence(this.index!, row)).filter(source => source !== undefined));
    const note = element('p', 'ecology-precision', sources.size && [...sources].some(source => source.id === 'pkhex-sv')
      ? this.t('共用版本证据只表示该游戏组合的合法遭遇，不能确认单独版本或精确生成点。') : this.t('活动记录注明主机版本，刷新地点待绘。'));
    for (const source of sources) {
      const reference = link(`${source.name} · ${source.license}`, source.url, 'ecology-supplemental-source');
      reference.target = '_blank';
      reference.rel = 'noopener noreferrer';
      note.append(' ', reference);
    }
    host.append(note);
  }

  private renderRecords(item: EncounterLocation, rows: Encounter[]): void {
    const data = this.index!;
    const versions = new Map(data.versions.map(option => [option.id, this.name(option.names, option.name)]));
    const methods = new Map(data.methods.map(option => [option.id, this.name(option.names, option.name)]));
    const conditions = new Map(data.conditions.map(option => [option.id, this.name(option.names, option.name)]));
    const groups = [...Map.groupBy(rows, row => row[4])].sort((a, b) => a[0] - b[0]);
    if (!this.link.area) for (const area of [...new Set(rows.map(row => row[2]))]) {
      if (!item.areaAnchors?.[area]) continue;
      this.records.append(action(this.language === 'ja' ? this.areaName(item, area) + 'を表示' : this.t('查看') + (this.language === 'en' ? ' ' : '') + this.areaName(item, area), () => void this.openLocation(item.id, true, area)));
    }
    const list = element('ul', 'ecology-list ecology-species-list');
    let cursor = 0;
    const more = action(this.t('查看更多宝可梦'), () => append());
    const append = () => {
      const end = Math.min(groups.length, cursor + PAGE);
      for (; cursor < end; cursor++) {
        const [species, found] = groups[cursor];
        const block = element('li', 'ecology-record');
        const name = this.speciesName(species);
        const title = this.kind === 'map' ? link(name, encounterHref('dex', { ...this.link, location: item.id, species,
        variety: this.link.species === species ? this.link.variety : undefined }))
          : element('strong', '', name);
        block.append(title);
        const signatures = new Map<string, Encounter>();
        for (const row of found) signatures.set((encounterEvidence(data, row)?.id ?? 'pokeapi') + '/' + row.slice(2).join('/'), row);
        const details = element('details', 'ecology-encounter-details');
        details.append(element('summary', '', (signatures.size + (this.language === 'zh' ? ' 种记录组合' : this.t('记录组合数')))));
        details.addEventListener('toggle', () => {
          if (!details.open || details.childElementCount > 1) return;
          const entries = element('ul', 'ecology-conditions');
          for (const row of signatures.values()) {
            const [, , area, version, , variety, method, low, high, ...flags] = row;
            const level = low === high ? `Lv. ${low}` : `Lv. ${low}–${high}`;
            const evidence = encounterEvidence(data, row);
            const entry = element('li', '', [versions.get(version), this.areaName(item, area), methods.get(method), level,
              variety !== species ? data.varieties[variety] : '', ...flags.map(id => conditions.get(id)), evidence?.name].filter(Boolean).join(' · '));
            entry.dataset.encounterSource = evidence?.id ?? 'pokeapi';
            if (this.link.matchTime) {
              const { evidence } = encounterTime(row, this.timeConditions, data.duskVersions?.includes(version));
              entry.append(element('small', 'ecology-time-evidence', this.t(!data.timedVersions?.includes(version) || evidence === 'unknown' ? '无时段资料' : evidence === 'restricted' ? '指定时段'
                : evidence === 'detailed' ? '来源含精细时间条件' : '来源未限定时段')));
            }
            entries.append(entry);
          }
          details.append(entries);
        });
        block.append(details);
        list.append(block);
      }
      more.hidden = cursor === groups.length;
    };
    append();
    this.records.append(list, more);
  }

  destroy(): void {
    this.lifetime.abort();
    this.placeRequest?.abort();
    ++this.revision;
    ++this.placeRevision;
    cancelAnimationFrame(this.waveFrame);
    cancelAnimationFrame(this.markerFrame);
    this.wave.remove();
    this.dock.remove();
    for (const stop of this.unbind) stop();
    if (this.ownedMap) this.map?.destroy();
    else {
      if (this.routeKey) this.map?.removeOverlay(ROUTE_OVERLAY);
      for (let index = 0; index < this.markerGroups; index++) this.map?.removeOverlay(NAMESPACE + index);
    }
    this.root.replaceChildren();
  }
}
