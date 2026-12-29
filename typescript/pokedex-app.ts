import type { AtlasClient } from './atlas-client.js';
import type { AtlasLocale } from './atlas-types.js';
import { byId, sourceLink, fetchAsset, fetchJson, loadingError, onDetailActivation } from './app-dom.js';
import { element } from './dom.js';
import { dexHref, speciesIdFromHash, type MoveCatalog, type Pokedex, type Species, type SpeciesDetail, type Variety } from './pokedex-data.js';
import type * as PokedexDetailModule from './pokedex-detail.js';
import type * as DexNarrationModule from './dex-narration.js';
import { demoClock, restoringTime } from './demo-clock.js';
import { dexResearchLink, encounterHref, type EncounterLink } from './encounter-data.js';
import type { EncounterPanel } from './encounters.js';

const GENERATIONS = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX'];
const PAGE_SIZE = 36;

export function createPokedexApp(atlasClient: AtlasClient, language: AtlasLocale) {
  const dexView = byId('dex-view');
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

  let dexDistribution: EncounterPanel | undefined;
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

  let dexResults: Species[] = [];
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
          if (!restoringTime && selectedTab === 'distribution' && location.hash.startsWith('#pokedex/')) saveResearch(next);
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
    if (!dexView.hidden && entries.some(entry => entry.isIntersecting)) appendDexResults();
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

  return {
    setLanguage(next: AtlasLocale) {
      language = next;
      dexDistribution?.setLanguage(language);
      entryNarration?.setLanguage(language);
    },
    enter(speciesId: number | undefined, changingToDex: boolean) {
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
    },
    leave() {
      entryNarration?.stop();
      dexDistribution?.destroy();
      dexDistribution = undefined;
    },
  };
}
