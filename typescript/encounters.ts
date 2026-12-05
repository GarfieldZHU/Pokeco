import type { AtlasClient } from './atlas-client.js';
import { attachAtlas, type MapController } from './atlas-controller.js';
import { viewKey, type OverlayFeature, type Point } from './atlas-types.js';
import { element } from './dom.js';
import { encounterHref, matchesEncounter, type Encounter, type EncounterIndex, type EncounterLink,
  type EncounterLocation, type EncounterOption } from './encounter-data.js';

const PAGE = 30;
const NAMESPACE = 'ecology-';
type RecordKind = 'places' | 'species';
type LocationPoint = { at: Point; location: EncounterLocation };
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
  private readonly overrides = new Map<string, LocationPoint[]>();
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
  private markerKey: string | undefined;
  private markerGroups = 0;

  constructor(root: HTMLElement, client: AtlasClient, kind: 'map' | 'dex', map?: MapController) {
    this.root = root;
    this.client = client;
    this.kind = kind;
    this.summary.setAttribute('role', 'status');
    this.records.setAttribute('aria-label', '地点遭遇记录');
    this.atlasHost.hidden = true;
    if (kind === 'dex') {
      this.canvas.setAttribute('aria-label', '宝可梦分布地图');
      const zoom = element('div', 'ecology-map-controls');
      zoom.append(action('放大', () => this.map?.renderer.zoomBy(1.3)), action('缩小', () => this.map?.renderer.zoomBy(1 / 1.3)),
        action('世界总览', () => this.map?.showWorld()));
      this.atlasHost.append(this.canvas, zoom);
    }
    this.root.replaceChildren(this.controls, this.summary, this.atlasHost, this.records, this.places);
    if (map) this.useMap(map);
  }

  async show(next: EncounterLink = {}): Promise<void> {
    const revision = ++this.revision;
    ++this.placeRevision;
    this.placeRequest?.abort();
    this.link = { ...next };
    this.region = undefined;
    this.limit = PAGE;
    this.speciesRows = undefined;
    this.records.replaceChildren();
    this.places.replaceChildren();
    this.controls.replaceChildren();
    this.summary.textContent = '正在载入生态分布…';
    try {
      const index = await loadIndex();
      const rows = next.species && index.speciesAvailable.includes(next.species)
        ? await loadRows('species', next.species) : [];
      if (revision !== this.revision || this.lifetime.signal.aborted) return;
      this.index = index;
      this.locations = new Map(index.locations.map(location => [location.id, location]));
      this.speciesRows = next.species ? rows : undefined;
      this.renderControls();
      this.refresh();
      if (next.location && this.locations.has(next.location)) await this.openLocation(next.location, this.kind === 'map', next.area);
      if (this.kind === 'dex') await this.openPreview();
    } catch {
      if (revision !== this.revision || this.lifetime.signal.aborted) return;
      this.summary.replaceChildren('生态分布载入失败。', action('重试', () => void this.show(next)));
    }
  }

  featureSelected(featureId: string): void {
    const view = this.map && viewKey(this.map.getState().view);
    for (const item of this.index?.locations ?? []) {
      const area = Object.entries(item.areaAnchors ?? {}).find(([, point]) => point.featureId === featureId
        && point.placements.some(spot => viewKey(spot.view) === view));
      if (area) {
        if (this.link.location !== item.id || this.link.area !== +area[0]) void this.openLocation(item.id, false, +area[0]);
        return;
      }
    }
    const location = this.index?.locations.find(item => item.featureId === featureId
      && (!this.link.version || item.versions.includes(this.link.version)))
      ?? this.index?.locations.find(item => item.featureId === featureId);
    if (location && (this.link.location !== location.id || this.link.area)) void this.openLocation(location.id);
  }

  private async openPreview(): Promise<void> {
    if (this.map || !this.candidates().some(item => item.placements.length)) return;
    this.atlasHost.hidden = false;
    const map = await attachAtlas(this.canvas, { client: this.client, activation: 'notify', signal: this.lifetime.signal });
    if (this.lifetime.signal.aborted) { map.destroy(); return; }
    this.ownedMap = true;
    this.useMap(map);
    this.renderMarkers();
    const activeArea = this.link.area && this.link.location && this.locations.get(this.link.location);
    if (activeArea) await this.focusLocation(map, activeArea, this.lifetime.signal);
  }

  private useMap(map: MapController): void {
    this.map = map;
    this.unbind.push(
      map.on('viewchange', () => this.renderMarkers()),
      map.on('camerachange', () => this.renderMarkers()),
      map.on('selectionchange', ({ payload: { selection } }) => {
        if (selection?.namespace.startsWith(NAMESPACE)) {
          const id = selection.id;
          if (id.startsWith('region-')) {
            const group = this.overrides.get(id);
            if (!group?.length) return;
            const xs = group.map(point => point.at[0]);
            const ys = group.map(point => point.at[1]);
            map.fitBounds([Math.min(...xs) - 18, Math.min(...ys) - 18, Math.max(...xs) + 18, Math.max(...ys) + 18]);
          } else {
            const location = /^loc-(\d+)(?:-area-(\d+))?$/.exec(id);
            if (location) void this.openLocation(+location[1], false, Number(location[2]) || undefined);
          }
        } else if (this.kind === 'map' && selection?.namespace === 'pokeco') this.featureSelected(selection.id);
      }),
    );
  }

  private renderControls(): void {
    const index = this.index!;
    const [version, versionInput] = selector('版本', index.versions, '全部版本');
    const [method, methodInput] = selector('方式', index.methods, '全部方式');
    const [condition, conditionInput] = selector('条件', index.conditions, '全部条件');
    const advanced = element('details', 'ecology-advanced');
    advanced.append(element('summary', '', '方式与条件'), method, condition);
    const region = element('label', 'ecology-field');
    const regionInput = element('select');
    regionInput.setAttribute('aria-label', '地区');
    const any = element('option', '', '全部地区');
    any.value = '';
    regionInput.append(any);
    for (const [id, name] of Object.entries(index.regions)) {
      const option = element('option', '', name);
      option.value = id;
      regionInput.append(option);
    }
    const unknown = element('option', '', '待归属地点');
    unknown.value = 'unassigned';
    regionInput.append(unknown);
    region.append(element('span', '', '地区'), regionInput);
    const search = element('label', 'ecology-field ecology-search');
    this.lookup.type = 'search';
    this.lookup.setAttribute('aria-label', '地点');
    this.lookup.value = '';
    this.lookup.placeholder = '搜索地点';
    search.append(element('span', '', '地点'), this.lookup);
    versionInput.value = String(this.link.version ?? '');
    methodInput.value = String(this.link.method ?? '');
    conditionInput.value = String(this.link.condition ?? '');
    advanced.open = Boolean(this.link.method || this.link.condition);
    const update = () => {
      this.link.version = Number(versionInput.value) || undefined;
      this.link.method = Number(methodInput.value) || undefined;
      this.link.condition = Number(conditionInput.value) || undefined;
      this.region = regionInput.value || undefined;
      this.limit = PAGE;
      this.refresh();
      if (this.link.location) void this.openLocation(this.link.location, false, this.link.area);
    };
    for (const control of [versionInput, methodInput, conditionInput, regionInput]) control.addEventListener('change', update);
    this.lookup.oninput = () => {
      this.limit = PAGE;
      this.renderPlaceList();
    };
    this.controls.replaceChildren(version, region, search, advanced);
    if (this.kind === 'map' && this.link.species) {
      const active = element('p', 'ecology-active-species', index.species[this.link.species] ?? '当前宝可梦');
      active.append(action('显示全部宝可梦', () => {
        this.link.species = undefined;
        this.speciesRows = undefined;
        this.renderControls();
        this.refresh();
        if (this.link.location) void this.openLocation(this.link.location, false, this.link.area);
      }));
      this.controls.prepend(active);
    }
  }

  private candidates(): EncounterLocation[] {
    if (!this.index) return [];
    const known = this.speciesRows && new Set(this.speciesRows.filter(row => matchesEncounter(row, this.link)).map(row => row[1]));
    return this.index.locations.filter(location =>
      (!this.region || (location.region ?? 'unassigned') === this.region)
      && (known ? known.has(location.id) : location.versions.length
        && (!this.link.version || location.versions.includes(this.link.version))));
  }

  private refresh(): void {
    const candidates = this.candidates();
    const claimed = candidates.filter(location => location.placements.length).length;
    const hasVersion = !this.link.version || this.index?.locations.some(item => item.versions.includes(this.link.version!));
    const hasRegion = !this.region || this.index?.locations.some(item => (item.region ?? 'unassigned') === this.region && item.versions.length);
    this.summary.textContent = candidates.length
      ? `${candidates.length} 个地点 · ${claimed} 个可定位`
      : this.speciesRows?.length === 0 ? '当前快照没有收录此宝可梦的遭遇资料。'
        : !hasVersion ? '当前快照没有收录此版本的遭遇资料。'
          : !hasRegion ? '当前快照没有收录此地区的遭遇资料。' : '当前筛选没有匹配的遭遇地点。';
    this.renderPlaceList(candidates);
    this.markerKey = undefined;
    this.renderMarkers(candidates);
  }

  private renderPlaceList(locations = this.candidates()): void {
    const query = this.lookup.value.trim().normalize('NFKC').toLowerCase();
    const matches = locations.filter(item => !query || item.name.toLowerCase().includes(query)
      || item.featureId?.includes(query) || this.regionName(item).toLowerCase().includes(query));
    if (query && locations.length) {
      const anchored = matches.filter(item => item.placements.length).length;
      this.summary.textContent = `${matches.length} 个匹配地点 · ${anchored} 个可定位`;
    } else if (locations.length) {
      const anchored = locations.filter(item => item.placements.length).length;
      this.summary.textContent = `${locations.length} 个地点 · ${anchored} 个可定位`;
    }
    matches.sort((a, b) => Number(Boolean(b.placements.length)) - Number(Boolean(a.placements.length))
      || this.regionName(a).localeCompare(this.regionName(b), 'zh') || a.name.localeCompare(b.name, 'zh', { numeric: true }));
    const list = element('ul', 'ecology-list');
    for (const item of matches.slice(0, this.limit)) {
      const row = element('li', 'ecology-location');
      const button = element('button', 'ecology-location-button');
      button.type = 'button';
      button.dataset.encounterLocation = String(item.id);
      button.setAttribute('aria-pressed', String(item.id === this.link.location));
      button.append(element('strong', '', item.name), element('small', '',
        this.regionName(item) + (item.placements.length ? '' : ' · 坐标待绘')));
      button.addEventListener('click', () => void this.openLocation(item.id, Boolean(item.placements.length)));
      row.append(button);
      if (this.kind === 'dex') row.append(link('在大地图查看', encounterHref('map', {
        ...this.link, location: item.id, area: this.link.location === item.id ? this.link.area : undefined,
      })));
      list.append(row);
    }
    this.places.replaceChildren(list);
    if (!matches.length && query) this.places.append(element('p', 'empty-copy', '没有匹配的地点。'));
    if (matches.length > this.limit) this.places.append(action('查看更多地点', () => {
      this.limit += PAGE;
      this.renderPlaceList(locations);
    }));
  }

  private regionName(location: EncounterLocation): string {
    return this.index?.regions[location.region ?? ''] ?? location.region ?? '待归属';
  }

  private renderMarkers(candidates?: EncounterLocation[]): void {
    const map = this.map;
    if (!map || !this.index) return;
    const { view, camera } = map.getState();
    const clustered = view.kind === 'world' && camera.scale < 2.65 && this.kind === 'map';
    const key = viewKey(view) + (clustered ? ':region' : ':places');
    if (this.markerKey === key) return;
    this.markerKey = key;
    this.overrides.clear();
    const matchingAreas = this.speciesRows && new Set(this.speciesRows.filter(row => matchesEncounter(row, this.link)).map(row => row[2]));
    const points = (candidates ?? this.candidates()).flatMap(location => {
      const spot = location.placements.find(item => viewKey(item.view) === viewKey(view));
      const areas = Object.entries(location.areaAnchors ?? {}).flatMap(([id, area]) => {
        const areaId = Number(id);
        const placement = area.placements.find(item => viewKey(item.view) === viewKey(view));
        return placement && (!matchingAreas || matchingAreas.has(areaId)) ? [{ at: placement.anchor, location, area: areaId }] : [];
      });
      return spot ? [{ at: spot.anchor, location, area: undefined }, ...areas] : areas;
    });
    const features: OverlayFeature[] = clustered
      ? [...Map.groupBy(points, item => item.location.region ?? 'other')].map(([region, group]) => {
        const id = 'region-' + region;
        this.overrides.set(id, group);
        const mean = (axis: number) => group.reduce((total, item) => total + item.at[axis], 0) / group.length;
        return { id, label: this.regionName(group[0].location), interactive: true,
          geometry: { type: 'Point', coordinates: [mean(0), mean(1)] },
          style: { color: '#45ae85', markerSize: Math.min(14, 7 + Math.sqrt(group.length) / 2) } };
      })
      : points.map(({ location, at, area }) => ({
        id: 'loc-' + location.id + (area ? '-area-' + area : ''), label: area ? location.areas[area] : location.name, interactive: true,
        geometry: { type: 'Point', coordinates: at }, style: { color: '#45ae85', markerSize: this.kind === 'dex' ? 4 : 4.5, alpha: 0.94 },
      }));
    const groups = Math.ceil(features.length / 512);
    for (let index = 0; index < groups; index++) {
      map.setOverlay({ id: NAMESPACE + index, view, order: 2, features: features.slice(index * 512, (index + 1) * 512) });
    }
    for (let index = groups; index < this.markerGroups; index++) map.removeOverlay(NAMESPACE + index);
    this.markerGroups = groups;
  }

  private async openLocation(id: number, locate = false, area?: number): Promise<void> {
    const item = this.locations.get(id);
    if (!item) return;
    const areaName = area ? item.areas[area] : undefined;
    this.link.area = areaName ? area : undefined;
    this.link.location = id;
    this.placeRequest?.abort();
    const request = new AbortController();
    this.placeRequest = request;
    const revision = ++this.placeRevision;
    const title = element('h4', '', areaName ?? item.name);
    const status = element('p', 'ecology-summary', '正在载入地点…');
    status.setAttribute('role', 'status');
    this.records.replaceChildren(title, status);
    if (this.kind === 'dex' && this.link.area && item.areaAnchors?.[this.link.area]) {
      this.records.append(link('在大地图查看此处', encounterHref('map', this.link)));
    }
    for (const button of this.places.querySelectorAll<HTMLButtonElement>('[data-encounter-location]')) {
      button.setAttribute('aria-pressed', String(Number(button.dataset.encounterLocation) === id));
    }
    try {
      if (locate && this.map) await this.focusLocation(this.map, item, request.signal);
      const all = this.speciesRows ?? (item.versions.length ? await loadRows('places', id) : []);
      if (revision !== this.placeRevision || this.lifetime.signal.aborted) return;
      const rows = all.filter(row => row[1] === id && (!this.link.area || row[2] === this.link.area) && matchesEncounter(row, this.link));
      if (!rows.length) {
        status.textContent = all.some(row => row[1] === id) ? '当前筛选没有匹配的记录。' : '快照未收录此地点的遭遇资料。';
        return;
      }
      status.textContent = rows.length + ' 条来源记录' + (item.placements.length ? '' : ' · 坐标待绘');
      this.renderRecords(item, rows);
    } catch {
      if (revision !== this.placeRevision || this.lifetime.signal.aborted) return;
      status.replaceChildren('遭遇记录载入失败。', action('重试', () => void this.openLocation(id, locate, area)));
    }
  }

  private async focusLocation(map: MapController, item: EncounterLocation, signal: AbortSignal): Promise<void> {
    const current = map.getState().view;
    const positions = (this.link.area && item.areaAnchors?.[this.link.area]?.placements) || item.placements;
    const spot = positions.find(candidate => viewKey(candidate.view) === viewKey(current))
      ?? positions.find(candidate => candidate.view.kind === 'world') ?? positions[0];
    if (!spot) return;
    if (viewKey(spot.view) !== viewKey(current)) await map.setView(spot.view, { signal });
    if (signal.aborted || this.lifetime.signal.aborted) return;
    const scale = map.getState().camera.scale;
    const minimum = spot.view.kind === 'world' ? this.kind === 'map' ? 4 : 3.1 : scale;
    map.setCamera({ center: spot.anchor, scale: Math.max(minimum, scale) });
  }

  private renderRecords(item: EncounterLocation, rows: Encounter[]): void {
    const data = this.index!;
    const versions = new Map(data.versions.map(option => [option.id, option.name]));
    const methods = new Map(data.methods.map(option => [option.id, option.name]));
    const conditions = new Map(data.conditions.map(option => [option.id, option.name]));
    const groups = [...Map.groupBy(rows, row => row[4])].sort((a, b) => a[0] - b[0]);
    if (!this.link.area) for (const area of [...new Set(rows.map(row => row[2]))]) {
      if (!item.areaAnchors?.[area]) continue;
      this.records.append(action('查看' + item.areas[area], () => void this.openLocation(item.id, true, area)));
    }
    const list = element('ul', 'ecology-list ecology-species-list');
    let cursor = 0;
    const more = action('查看更多宝可梦', () => append());
    const append = () => {
      const end = Math.min(groups.length, cursor + PAGE);
      for (; cursor < end; cursor++) {
        const [species, found] = groups[cursor];
        const block = element('li', 'ecology-record');
        const name = data.species[species] ?? String(species);
        const title = this.kind === 'map' ? link(name, encounterHref('dex', { ...this.link, location: item.id, species }))
          : element('strong', '', name);
        block.append(title);
        const signatures = new Map<string, Encounter>();
        for (const row of found) signatures.set(row.slice(2).join('/'), row);
        const details = element('details', 'ecology-encounter-details');
        details.append(element('summary', '', `${signatures.size} 种记录组合`));
        details.addEventListener('toggle', () => {
          if (!details.open || details.childElementCount > 1) return;
          const entries = element('ul', 'ecology-conditions');
          for (const [, , area, version, , variety, method, low, high, ...flags] of signatures.values()) {
            const level = low === high ? `Lv. ${low}` : `Lv. ${low}–${high}`;
            entries.append(element('li', '', [versions.get(version), item.areas[area], methods.get(method), level,
              variety !== species ? data.varieties[variety] : '', ...flags.map(id => conditions.get(id))].filter(Boolean).join(' · ')));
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
    for (const stop of this.unbind) stop();
    if (this.ownedMap) this.map?.destroy();
    else for (let index = 0; index < this.markerGroups; index++) this.map?.removeOverlay(NAMESPACE + index);
    this.root.replaceChildren();
  }
}
