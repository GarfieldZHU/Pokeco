import { element } from './dom.js';
import { STAT_BANDS, statRadius } from './stat-scale.js';
import type { BaseStats, MoveCatalog, Species, SpeciesDetail, Variety, VarietyDetail } from './pokedex-data.js';

const TYPES: Record<string, string> = {
  normal: '一般', fire: '火', water: '水', electric: '电', grass: '草', ice: '冰', fighting: '格斗',
  poison: '毒', ground: '地面', flying: '飞行', psychic: '超能力', bug: '虫', rock: '岩石', ghost: '幽灵',
  dragon: '龙', dark: '恶', steel: '钢', fairy: '妖精', stellar: '星晶', unknown: '未知', shadow: '暗影',
};
const STAT_LABELS = ['HP', '攻击', '防御', '特攻', '特防', '速度'];
const MOVE_CATEGORIES: Record<string, string> = { physical: '物理', special: '特殊', status: '变化' };
const SPRITES = 'https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon';

export function titleSlug(slug: string): string {
  return slug.split('-').map(word => word.charAt(0).toUpperCase() + word.slice(1)).join(' ');
}

export function speciesName(species: Species): string {
  return species.names.zh ?? species.names['zh-Hant'] ?? species.names.en ?? species.names.ja ?? titleSlug(species.slug);
}

export function typeName(type: string): string {
  return TYPES[type] ?? titleSlug(type);
}

export function typeTags(types: string[]): HTMLElement {
  const container = element('span', 'type-tags');
  for (const type of types) {
    const tag = element('span', 'type-tag', typeName(type));
    tag.dataset.type = type;
    container.append(tag);
  }
  return container;
}

export function dexHref(id: number): string {
  return `#pokedex/${id}`;
}

export function speciesIdFromHash(hash: string): number | undefined {
  const id = /^#pokedex\/(\d+)(?:\?.*)?$/.exec(hash)?.[1];
  return id === undefined ? undefined : Number(id);
}

function labeledSelect(text: string, select: HTMLSelectElement): HTMLLabelElement {
  const label = element('label', 'variety-select');
  label.append(element('span', '', text), select);
  return label;
}

function option(value: string | number, label: string): HTMLOptionElement {
  const entry = element('option', '', label);
  entry.value = String(value);
  return entry;
}

function detailsRow(term: string, value: string): HTMLElement {
  const row = element('div');
  row.append(element('dt', '', term), element('dd', '', value));
  return row;
}

export function artwork(id: number, name: string, thumbnail = false): HTMLElement {
  const frame = element('div', thumbnail ? 'evolution-image' : 'dex-artwork');
  const image = element('img');
  const unavailable = element('span', 'empty-copy', thumbnail ? '—' : '暂无图片');
  unavailable.hidden = true;
  image.alt = thumbnail ? '' : name;
  image.width = image.height = thumbnail ? 56 : 256;
  image.decoding = 'async';
  image.loading = thumbnail ? 'lazy' : 'eager';
  image.referrerPolicy = 'no-referrer';
  const sprite = `${SPRITES}/${id}.png`;
  image.addEventListener('error', () => {
    if (image.src !== sprite) {
      image.src = sprite;
    } else {
      image.hidden = true;
      unavailable.hidden = false;
    }
  });
  image.src = thumbnail ? sprite : `${SPRITES}/other/official-artwork/${id}.png`;
  frame.append(image, unavailable);
  return frame;
}

function renderStats(values: BaseStats): HTMLElement {
  const section = element('section', 'dex-panel');
  section.append(element('h3', '', '六维种族值'));
  const hasAll = values.length === STAT_LABELS.length && values.every(value => value !== null);
  const chart = element('div', 'dex-stat-chart');
  if (hasAll) {
    const polygon = (radii: number[]) => radii.map((radius, index) => {
      const angle = index * Math.PI / 3;
      return `${50 + Math.sin(angle) * radius * 50}% ${50 - Math.cos(angle) * radius * 50}%`;
    }).join(', ');
    const graph = element('div', 'dex-radar');
    graph.setAttribute('aria-hidden', 'true');
    for (const value of STAT_BANDS.slice(1).reverse()) {
      const radius = statRadius(value);
      for (const edge of [radius, radius - 0.018]) {
        const ring = element('div', 'dex-radar-ring');
        ring.style.clipPath = `polygon(${polygon(STAT_LABELS.map(() => edge))})`;
        graph.append(ring);
      }
    }
    const area = element('div', 'dex-radar-area');
    area.style.clipPath = `polygon(${polygon(values.map(value => statRadius(value ?? 0)))})`;
    graph.append(area);
    for (const [index, label] of STAT_LABELS.entries()) {
      const axis = element('span', 'dex-radar-label', label);
      const angle = index * Math.PI / 3;
      axis.style.left = `${50 + Math.sin(angle) * 56}%`;
      axis.style.top = `${50 - Math.cos(angle) * 57}%`;
      graph.append(axis);
    }
    chart.append(graph, element('p', 'dex-radar-scale', '参考刻度 ' + STAT_BANDS.slice(1).join(' · ')));
  }
  const stats = element('dl', 'dex-stat-values');
  for (const [index, label] of STAT_LABELS.entries()) {
    stats.append(detailsRow(label, String(values[index] ?? '—')));
  }
  chart.append(stats);
  section.append(chart);
  if (hasAll) {
    section.append(element('p', 'dex-stat-total', `合计 ${values.reduce<number>((total, value) => total + (value ?? 0), 0)}`));
  }
  return section;
}

export function renderVariety(container: HTMLElement, species: Species, variety: Variety, detail: VarietyDetail | undefined): void {
  const hero = element('div', 'dex-profile-grid');
  const profile = element('section', 'dex-panel dex-profile-art');
  profile.append(artwork(variety.id, variety.default ? speciesName(species) : `${speciesName(species)} · ${titleSlug(variety.slug)}`));
  if (variety.types.length) profile.append(typeTags(variety.types));
  const measurements = element('dl', 'variety-stats');
  measurements.append(detailsRow('身高', variety.height > 0 ? `${variety.height / 10} m` : '—'),
    detailsRow('体重', variety.weight > 0 ? `${variety.weight / 10} kg` : '—'));
  profile.append(measurements);
  hero.append(profile, renderStats(detail?.stats ?? []));
  container.replaceChildren(hero);

  const facts = element('dl', 'variety-stats');
  if (detail?.abilities.length) {
    facts.append(detailsRow('特性', detail.abilities.map(({ name, hidden }) => hidden ? `${name}（隐藏）` : name).join('、')));
  }
  if (variety.forms.length) {
    facts.append(detailsRow('形态', variety.forms.map(form => {
      const flags = [form.default && '默认形态', form.battleOnly && '仅对战'].filter(Boolean);
      return titleSlug(form.slug) + (flags.length ? `（${flags.join('、')}）` : '');
    }).join('、')));
  }
  if (facts.childElementCount) container.append(facts);
}

export function renderEvolution(
  species: Species, detail: SpeciesDetail, speciesById: ReadonlyMap<number, Species>,
): HTMLElement {
  const panel = element('section', 'dex-panel');
  panel.append(element('h3', '', '进化链'));
  const members = detail.evolution.filter(member => speciesById.has(member.id));
  if (members.length < 2) {
    panel.append(element('p', 'empty-copy', '快照中暂无其他进化阶段。'));
    return panel;
  }

  const ids = new Set(members.map(member => member.id));
  const branches = Map.groupBy(members, member => member.parent !== null && ids.has(member.parent) ? member.parent : null);
  function renderBranch(parent: number | null, visited: ReadonlySet<number>): HTMLElement {
    const list = element('ul', 'evolution-branch');
    for (const { id } of branches.get(parent) ?? []) {
      const member = speciesById.get(id);
      if (!member || visited.has(id)) continue;
      const item = element('li');
      const link = element('a', 'evolution-link');
      link.href = dexHref(id);
      if (id === species.id) link.setAttribute('aria-current', 'page');
      const variety = member.varieties.find(entry => entry.default) ?? member.varieties[0];
      if (variety) link.append(artwork(variety.id, '', true));
      link.append(element('span', '', speciesName(member)));
      item.append(link);
      if (branches.has(id)) item.append(renderBranch(id, new Set([...visited, id])));
      list.append(item);
    }
    return list;
  }
  panel.append(renderBranch(null, new Set()));
  return panel;
}

export function renderMoves(tableSection: HTMLElement, detail: VarietyDetail | undefined, catalog: MoveCatalog,
  selectedVersion?: number, onVersion?: (id: number) => void): void {
  const heading = element('h3', '', '可学招式');
  tableSection.replaceChildren(heading);
  const learnsets = detail?.learnsets ?? {};
  const editions = (catalog.versions ?? catalog.editions.map(row => ({ ...row, groupId: row.id })))
    .filter(({ id, groupId }) => id === selectedVersion || learnsets[groupId]?.length);
  const groups = new Map(editions.map(({ id, groupId }) => [id, groupId]));
  const currentLearnset = () => learnsets[groups.get(Number(version.value)) ?? 0] ?? [];
  if (!editions.length) {
    tableSection.append(element('p', 'empty-copy', '此品种在快照中暂无招式学习记录。'));
    return;
  }

  const version = element('select');
  const method = element('select');
  version.append(...editions.map(({ id, name }) => option(id, name)));
  if (selectedVersion && groups.has(selectedVersion)) version.value = String(selectedVersion);
  const controls = element('div', 'dex-move-controls');
  controls.append(labeledSelect('游戏版本', version), labeledSelect('学习方式', method));
  const scroll = element('div', 'dex-moves-scroll');
  scroll.tabIndex = 0;
  scroll.setAttribute('role', 'region');
  scroll.setAttribute('aria-label', '招式表');
  const count = element('p', 'dex-move-caption');
  count.setAttribute('role', 'status');
  tableSection.append(controls, count, scroll);

  function updateTable(): void {
    const learnset = currentLearnset();
    if (!learnset.length) {
      scroll.replaceChildren(element('p', 'empty-copy', '快照没有收录此版本下该品种的可学招式。'));
      count.textContent = '';
      return;
    }
    const rows = learnset.filter(([, id]) => !method.value || Number(method.value) === id)
      .toSorted((left, right) => left[1] - right[1] || (left[2] ?? 0) - (right[2] ?? 0)
        || catalog.moves[left[0]].name.localeCompare(catalog.moves[right[0]].name, 'zh-CN'));
    const hasEnhancement = rows.some(row => row[3] !== undefined);
    const columns = ['招式', '属性', '分类', '习得', '威力', '命中', 'PP'];
    if (hasEnhancement) columns.splice(4, 0, '强化');
    const table = element('table', 'dex-move-table');
    const header = table.createTHead().insertRow();
    for (const label of columns) {
      const cell = element('th', '', label);
      cell.scope = 'col';
      header.append(cell);
    }
    const body = table.createTBody();
    for (const [id, methodId, level, enhancement] of rows) {
      const move = catalog.moves[id];
      const learning = catalog.methods[methodId];
      const row = body.insertRow();
      const link = element('a', '', move.name);
      link.href = `https://pokeapi.co/api/v2/move/${id}/`;
      link.target = '_blank';
      link.rel = 'noopener noreferrer';
      const moveLabel = element('th');
      moveLabel.scope = 'row';
      moveLabel.append(link);
      row.append(moveLabel);
      row.insertCell().append(typeTags([move.type]));
      row.insertCell().textContent = MOVE_CATEGORIES[move.category] ?? '—';
      row.insertCell().textContent = level && level > 0 ? `${learning.name} Lv.${level}` : learning.name;
      if (hasEnhancement) row.insertCell().textContent = enhancement === undefined ? '—' : `Lv.${enhancement}`;
      row.insertCell().textContent = String(move.power ?? '—');
      row.insertCell().textContent = move.accuracy === null ? '—' : `${move.accuracy}%`;
      row.insertCell().textContent = String(move.pp ?? '—');
    }
    scroll.replaceChildren(table);
    scroll.scrollTop = 0;
    count.textContent = `${new Set(rows.map(([id]) => id)).size} 个招式 · 威力、命中与 PP 采用快照中的招式资料`;
  }

  function updateMethods(): void {
    const ids = new Set(currentLearnset().map(([, id]) => id));
    const selected = method.value;
    method.replaceChildren(option('', '全部方式'), ...[...ids].sort((left, right) => left - right)
      .map(id => option(id, catalog.methods[id].name)));
    method.value = ids.has(Number(selected)) ? selected : '';
    updateTable();
  }

  version.addEventListener('change', () => {
    onVersion?.(Number(version.value));
    updateMethods();
  });
  method.addEventListener('change', updateTable);
  updateMethods();
}
