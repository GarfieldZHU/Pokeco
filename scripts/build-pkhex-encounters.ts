import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { AtlasNames } from '../typescript/atlas-types.ts';
import type { Encounter, EncounterOption, EncounterEvidenceSource } from '../typescript/encounter-data.ts';
import type { CsvRow } from './pokeapi-csv.ts';

export const PKHEX_SOURCE = new URL('../data/encounter-sources/pkhex-sv/', import.meta.url);
const ROW_BASE = 400_000_000;
const STATIC_BASE = 500_000_000;
const FAMILY = { paldea: 90001, kitakami: 90002, indigo: 90003 };
const WILD_METHOD = 90001;
const CONDITION_BASE = 9_000_000;
const option = (id: number, slug: string, en: string, zh: string, ja: string): EncounterOption => ({ id, slug, name: zh, names: { en, zh, ja } });

const familyVersions: EncounterOption[] = [
  { ...option(FAMILY.paldea, 'pkhex-sv-family-paldea', 'Scarlet / Violet · shared Paldea evidence', '朱／紫 · 帕底亚共用证据', 'スカーレット・バイオレット · パルデア共通資料'), scope: 'edition-family', versionIds: [40, 41] },
  { ...option(FAMILY.kitakami, 'pkhex-sv-family-teal-mask', 'The Teal Mask · shared edition evidence', '碧之假面 · 共用版本证据', '碧の仮面 · 共通資料'), scope: 'edition-family', versionIds: [42, 52] },
  { ...option(FAMILY.indigo, 'pkhex-sv-family-indigo-disk', 'The Indigo Disk · shared edition evidence', '蓝之圆盘 · 共用版本证据', '藍の円盤 · 共通資料'), scope: 'edition-family', versionIds: [43, 53] },
];

type CrosswalkLocation = { location: number; sourceName: string; region?: string; feature?: string; names?: AtlasNames };
type Crosswalk = { locations: Record<string, CrosswalkLocation>; varieties: Record<string, string>; references: string[] };
type Manifest = { repository: string; commit: string; tag: string; license: string; files: Record<string, { path: string; bytes: number; sha256: string }> };
export type SupplementalArea = CrosswalkLocation & { area: number };
export type SupplementalEncounters = {
  rows: Encounter[];
  versions: EncounterOption[];
  methods: EncounterOption[];
  conditions: EncounterOption[];
  areas: Map<number, SupplementalArea[]>;
  source: EncounterEvidenceSource;
  audit: { rawWildSlots: number; uniqueWildRows: number; skippedWildSlots: number; staticRows: number; skippedStaticTemplates: number; unmappedForms: Record<string, number> };
};

function namedMask(mask: number, names: AtlasNames[], prefix: AtlasNames, fallback: AtlasNames): AtlasNames {
  const selected = names.filter((_, i) => mask & (1 << i));
  return { en: `${prefix.en}${selected.map(n => n.en).join(', ') || fallback.en}`, zh: `${prefix.zh}${selected.map(n => n.zh).join('、') || fallback.zh}`,
    ja: `${prefix.ja}${selected.map(n => n.ja).join('・') || fallback.ja}` };
}

/** Parse PKHeX's little-endian bin linker, retaining actual-location and source slot fields. */
export function readWildSlots(bytes: Buffer) {
  if (bytes.length < 8 || bytes.toString('ascii', 0, 2) !== 'sv') throw new Error('Unknown PKHeX wild slot format');
  const count = bytes.readUInt16LE(2);
  const header = 4 + (count + 1) * 4;
  if (header > bytes.length || bytes.readUInt32LE(4) !== header || bytes.readUInt32LE(4 + count * 4) !== bytes.length) throw new Error('Invalid PKHeX bin linker bounds');
  const result: { sourceId: number; metLocation: number; location: number; species: number; form: number; gender: number; min: number; max: number; time: number; weather: number }[] = [];
  for (let i = 0; i < count; i++) {
    const start = bytes.readUInt32LE(4 + i * 4), end = bytes.readUInt32LE(8 + i * 4);
    if (start < header || end < start + 4 || end > bytes.length || (end - start - 4) % 8) throw new Error(`Invalid PKHeX area ${i}`);
    const metLocation = bytes[start], location = bytes[start + 2] || metLocation;
    for (let offset = start + 4; offset < end; offset += 8) {
      const [form, gender, min, max, time, weather] = bytes.subarray(offset + 2, offset + 8);
      const species = bytes.readUInt16LE(offset);
      if (!species || min < 1 || max < min || max > 100 || time > 15) throw new Error(`Invalid PKHeX wild slot at ${offset}`);
      result.push({ sourceId: offset, metLocation, location, species, form, gender, min, max, time, weather });
    }
  }
  return result;
}

function familyFor(location: number): number {
  return location >= 174 ? FAMILY.indigo : location >= 132 ? FAMILY.kitakami : FAMILY.paldea;
}

function staticClassification(version: string, section: string, species: number, level: number) {
  if (version === 'SL' || version === 'VL') {
    const scarlet = version === 'SL';
    const indigo = species >= 1020 && species <= 1023;
    return { versions: [indigo ? (scarlet ? 43 : 53) : (scarlet ? 40 : 41)], method: species === 52 || ((species === 1007 || species === 1008) && level === 68) ? 18 : 20,
      condition: indigo ? 5 : species === 984 || species === 990 ? 2 : 1 };
  }
  if (section === 'Sudachi 1') {
    const exact = [58, 446, 901].includes(species) || (species >= 1014 && species <= 1017);
    return { versions: exact ? [42, 52] : [FAMILY.kitakami], method: species === 446 || species === 58 ? 18 : 20, condition: 3 };
  }
  if (section === 'Sudachi 2') return { versions: [43, 53], method: 20, condition: species === 1025 ? 6 : 4 };
  const starter = [906, 909, 912].includes(species);
  return { versions: starter ? [40, 41] : [FAMILY.paldea], method: starter ? 18 : 20, condition: starter ? 7 : 1 };
}

export async function readSupplementalEncounters(pokemon: readonly CsvRow[], locations: readonly CsvRow[], sourceDirectory = PKHEX_SOURCE): Promise<SupplementalEncounters> {
  const manifest = JSON.parse(await readFile(new URL('manifest.json', sourceDirectory), 'utf8')) as Manifest;
  if (manifest.license !== 'GPL-3.0' || !/^[a-f0-9]{40}$/.test(manifest.commit)) throw new Error('Invalid supplemental encounter source');
  const files = new Map(await Promise.all(Object.entries(manifest.files).map(async ([name, record]) => {
    const bytes = await readFile(new URL(name, sourceDirectory));
    if (bytes.length !== record.bytes || createHash('sha256').update(bytes).digest('hex') !== record.sha256) throw new Error('Corrupt supplemental encounter source ' + name);
    return [name, bytes] as const;
  })));
  const crosswalk = JSON.parse(await readFile(new URL('crosswalk.json', sourceDirectory), 'utf8')) as Crosswalk;
  const sourceNames = files.get('locations-en.txt')!.toString('utf8').split(/\r?\n/);
  const locationIds = new Set(locations.map(row => +row.id));
  const varieties = new Map(pokemon.map(row => [row.identifier, row]));
  const bySpecies = Map.groupBy(pokemon, row => +row.species_id);
  for (const [id, mapping] of Object.entries(crosswalk.locations)) {
    if (sourceNames[+id]?.trim() !== mapping.sourceName || (!locationIds.has(mapping.location) && !mapping.names)) throw new Error('Invalid PKHeX location crosswalk ' + id);
  }
  for (const [id, slug] of Object.entries(crosswalk.varieties)) {
    if (varieties.get(slug)?.species_id !== id.split('/')[0]) throw new Error('Invalid PKHeX variety crosswalk ' + id);
  }
  const conditions = new Map<number, EncounterOption>();
  function flag(id: number, slug: string, names: AtlasNames): number {
    conditions.set(id, { id, slug, name: names.zh, names });
    return id;
  }
  const timeNames = [{ en: 'day', zh: '白天', ja: '昼' }, { en: 'night', zh: '夜晚', ja: '夜' }, { en: 'dusk', zh: '黄昏', ja: '夕方' }, { en: 'dawn', zh: '清晨', ja: '朝' }];
  const weatherNames = [{ en: 'clear', zh: '晴朗', ja: '晴れ' }, { en: 'overcast', zh: '阴天', ja: '曇り' }, { en: 'rain', zh: '雨', ja: '雨' }, { en: 'thunderstorm', zh: '雷雨', ja: '雷雨' },
    { en: 'mist', zh: '雾', ja: '霧' }, { en: 'snow', zh: '雪', ja: '雪' }, { en: 'snowstorm', zh: '暴雪', ja: '吹雪' }, { en: 'sandstorm', zh: '沙暴', ja: '砂嵐' }];
  const unmappedForms: Record<string, number> = {};
  const pickVariety = (species: number, form: number): CsvRow | undefined => {
    const entries = bySpecies.get(species) ?? [];
    const explicit = crosswalk.varieties[`${species}/${form}`];
    const normal = entries.find(entry => entry.is_default === '1');
    // A cosmetic source form with one PokéAPI variety remains that variety, retaining its original form index as a condition.
    const result = explicit ? varieties.get(explicit) : form === 0 || entries.length === 1 ? normal : undefined;
    if (!result) unmappedForms[`${species}/${form}`] = (unmappedForms[`${species}/${form}`] ?? 0) + 1;
    return result;
  };
  const areas = new Map<number, SupplementalArea[]>();
  const useArea = (id: number) => {
    const mapping = crosswalk.locations[id];
    if (!mapping) return;
    const area = { ...mapping, area: 900_000 + id };
    const existing = areas.get(mapping.location) ?? [];
    if (!existing.some(item => item.area === area.area)) areas.set(mapping.location, [...existing, area]);
    return area;
  };
  const formFlag = (form: number) => flag(CONDITION_BASE + 512 + form, `pkhex-form-${form}`, { en: `Source form index ${form}`, zh: `来源形态编号 ${form}`, ja: `資料のフォルム番号 ${form}` });
  const wild = readWildSlots(files.get('wild-paldea.pkl')!);
  const rows: Encounter[] = [];
  const seen = new Set<string>();
  let skippedWildSlots = 0;
  for (const slot of wild) {
    // PKHeX's dynamic Minior slot draws shell/core colours 7–13. Preserve the source form index and expand only the explicitly supported core varieties.
    const candidates = slot.species === 774 && slot.form === 31
      ? ['red', 'orange', 'yellow', 'green', 'blue', 'indigo', 'violet'].map(color => varieties.get('minior-' + color))
      : [pickVariety(slot.species, slot.form)];
    const area = useArea(slot.location);
    if (!area || candidates.some(variety => !variety)) { skippedWildSlots++; continue; }
    const flags: number[] = [];
    if (slot.time) flags.push(flag(CONDITION_BASE + slot.time, `time-pkhex-sv-mask-${slot.time}`, namedMask(15 ^ slot.time, timeNames,
      { en: 'Source time: ', zh: '来源时段：', ja: '資料の時間帯：' }, { en: 'unspecified', zh: '未指定', ja: '指定なし' })));
    flags.push(flag(CONDITION_BASE + 32 + slot.weather, `pkhex-weather-mask-${slot.weather}`, namedMask(slot.weather, weatherNames,
      { en: 'Source weather: ', zh: '来源天气：', ja: '資料の天候：' }, { en: 'unspecified', zh: '未指定', ja: '指定なし' })));
    if (slot.gender !== 255) flags.push(flag(CONDITION_BASE + 300 + slot.gender, `pkhex-gender-${slot.gender}`, slot.gender === 0 ? { en: 'Male', zh: '雄性', ja: 'オス' } : slot.gender === 1 ? { en: 'Female', zh: '雌性', ja: 'メス' } : { en: 'Genderless', zh: '无性别', ja: '性別不明' }));
    if (slot.form) flags.push(formFlag(slot.form));
    for (const [index, variety] of candidates.entries()) {
      const row: Encounter = [ROW_BASE + slot.sourceId * 8 + index, area.location, area.area, familyFor(slot.location), slot.species, +variety!.id, WILD_METHOD, slot.min, slot.max, ...flags];
      const signature = row.slice(1).join('/');
      if (seen.has(signature)) continue;
      seen.add(signature);
      rows.push(row);
    }
  }
  const uniqueWildRows = rows.length;
  let section = '';
  let skippedStaticTemplates = 0;
  const story: AtlasNames[] = [
    { en: 'Fixed encounter; see the source for availability', zh: '固定遭遇，取得条件见来源', ja: '固定遭遇・入手条件は資料を参照' },
    { en: 'After defeating the Titan', zh: '击败宝主后', ja: 'ヌシ撃破後' },
    { en: 'Kitakami story or quest', zh: '北上乡剧情或任务', ja: 'キタカミの里のストーリー・依頼' },
    { en: 'Indigo Disk story or special unlock', zh: '蓝之圆盘剧情或特殊解锁', ja: '藍の円盤のストーリー・特別な解放' },
    { en: 'Perrin quest', zh: '沙俪任务', ja: 'サザレの依頼' },
    { en: 'Special epilogue event', zh: '特别篇事件', ja: '番外編イベント' },
    { en: 'Starter choice', zh: '初始伙伴选择', ja: '最初のパートナーの選択' },
    { en: 'One random Sinnoh starter egg from Jacq (level after hatching)', zh: '吉尼亚随机赠送一颗神奥初始伙伴蛋（孵化后的等级）', ja: 'ジニアからランダムなシンオウ御三家のタマゴ（孵化後のレベル）' },
    { en: 'Legendary treat from Snacksworth, solo quest milestones', zh: '完成单人蓝乐活任务后取得对应传说宝可梦点心', ja: 'ソロのブルレク達成後に対応するおやつを入手' },
    { en: 'Legendary treat from Snacksworth, group quests', zh: '完成多人蓝乐活任务后取得对应传说宝可梦点心', ja: 'グループのブルレク達成後に対応するおやつを入手' },
  ];
  const soloBoth = new Set([144, 145, 146, 891]);
  const soloScarlet = new Set([250, 243, 244, 245, 381, 383, 643, 791, 896]);
  const soloViolet = new Set([249, 638, 639, 640, 380, 382, 644, 792, 897]);
  const groupOnly = new Set([384, 646, 800]);
  for (const [lineIndex, line] of files.get('Encounters9.cs')!.toString('utf8').split(/\r?\n/).entries()) {
    if (line.includes('private const string tradeSV')) break;
    if (line.includes('#region Sudachi 1')) section = 'Sudachi 1';
    if (line.includes('#region Sudachi 2')) section = 'Sudachi 2';
    if (line.includes('#endregion')) section = '';
    const template = /new\((SV|SL|VL)\)\s*\{([^}]+)\}/.exec(line);
    if (!template) continue;
    const number = (key: string) => Number(new RegExp(`\\b${key} = (\\d+)`).exec(template[2])?.[1] ?? 0);
    const species = number('Species'), level = number('Level'), form = number('Form'), location = number('Location');
    const jacqEgg = section === 'Sudachi 1' && [387, 390, 393].includes(species) && template[2].includes('EggLocation = 60005');
    const area = useArea(jacqEgg ? 140 : location);
    const variety = pickVariety(species, form);
    if (!area || !variety || !level || (!jacqEgg && template[2].includes('EggLocation'))) { skippedStaticTemplates++; continue; }
    const classified = jacqEgg ? { versions: [42, 52], method: 19, condition: 8 } : staticClassification(template[1], section, species, level);
    for (const version of classified.versions) {
      const snack = section === 'Sudachi 2' && (soloBoth.has(species) || soloScarlet.has(species) || soloViolet.has(species) || groupOnly.has(species));
      const solo = soloBoth.has(species) || (version === 43 ? soloScarlet.has(species) : soloViolet.has(species));
      const condition = snack ? (solo ? 9 : 10) : classified.condition;
      const flags = [flag(CONDITION_BASE + 600 + condition, `pkhex-story-${condition}`, story[condition - 1])];
      if (form) flags.push(formFlag(form));
      rows.push([STATIC_BASE + (lineIndex + 1) * 100 + (version % 100), area.location, area.area, version, species, +variety.id, classified.method, level, level, ...flags]);
    }
  }
  if (new Set(rows.map(row => row[0])).size !== rows.length) throw new Error('Duplicate supplemental encounter IDs');
  const source: EncounterEvidenceSource = { id: 'pkhex-sv', name: 'PKHeX', repository: manifest.repository, commit: manifest.commit, license: manifest.license,
    url: `${manifest.repository}/tree/${manifest.commit}/PKHeX.Core/Legality/Encounters`, recordIdStart: ROW_BASE, recordIdEnd: STATIC_BASE + 100_000, recordCount: rows.length,
    manifest: 'encounters/sources/pkhex-sv/manifest.json', licenseFile: 'encounters/sources/pkhex-sv/LICENSE', references: crosswalk.references };
  return { rows, versions: familyVersions, methods: [option(WILD_METHOD, 'pkhex-wild-evidence', 'Wild encounter (legal slot evidence)', '野外遭遇（合法性记录）', '野生遭遇（合法性資料）')], conditions: [...conditions.values()].sort((a, b) => a.id - b.id), areas, source,
    audit: { rawWildSlots: wild.length, uniqueWildRows, skippedWildSlots, staticRows: rows.length - uniqueWildRows, skippedStaticTemplates, unmappedForms } };
}
