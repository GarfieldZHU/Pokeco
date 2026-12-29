import { createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import type { Encounter, EncounterEvidenceSource, EncounterOption } from '../typescript/encounter-data.ts';
import type { SupplementalArea } from './build-pkhex-encounters.ts';
import type { CsvRow } from './pokeapi-csv.ts';

export const EVENTS_SOURCE = new URL('../data/encounter-sources/reviewed-events/', import.meta.url);
const LOCATION = 900300;
const METHOD = 90002;
const CONDITION = 9001000;

export async function readReviewedEncounters(pokemon: readonly CsvRow[], versions: readonly CsvRow[]) {
  const bytes = await readFile(new URL('manifest.json', EVENTS_SOURCE));
  const data = JSON.parse(bytes.toString('utf8')) as {
    source: string; license: string; levelReferences: string[];
    event: { startsAt: string; endsAt: string; stars: number; hostEncounters: { species: number; variety: number; version: number; level: number }[] };
  };
  const varieties = new Map(pokemon.map(row => [+row.id, +row.species_id]));
  const games = new Set(versions.map(row => +row.id));
  if (!data.source.startsWith('https://community.pokemon.com/') || !data.levelReferences.every(url => url.startsWith('https://'))
    || !(Date.parse(data.event.startsAt) < Date.parse(data.event.endsAt))) throw new Error('Invalid reviewed event manifest');
  const rows: Encounter[] = data.event.hostEncounters.map((row, index) => {
    if (varieties.get(row.variety) !== row.species || !games.has(row.version) || row.level < 1 || row.level > 100) throw new Error('Invalid reviewed event record');
    return [600_000_000 + index, LOCATION, LOCATION, row.version, row.species, row.variety, METHOD, row.level, row.level, CONDITION];
  });
  const names = { en: 'Paldea · variable event raid crystals', zh: '帕底亚 · 限时活动太晶结晶', ja: 'パルデア · 期間限定レイド結晶' };
  const area: SupplementalArea = { location: LOCATION, area: LOCATION, sourceName: names.en, names };
  const method: EncounterOption = { id: METHOD, slug: 'reviewed-tera-raid-event', name: '限时太晶团体战', names: { en: 'Limited-time Tera Raid Battle', zh: '限时太晶团体战', ja: '期間限定テラレイドバトル' } };
  const period = `${data.event.startsAt.slice(0, 10)}–${data.event.endsAt.slice(0, 10)} UTC`;
  const condition: EncounterOption = { id: CONDITION, slug: 'reviewed-raid-2023-05', name: `${data.event.stars} 星活动 ${period}（主机版本）`,
    names: { en: `${data.event.stars}-star event ${period} (host edition)`, zh: `${data.event.stars} 星活动 ${period}（主机版本）`, ja: `${data.event.stars}★ イベント ${period}（ホスト版）` } };
  const source: EncounterEvidenceSource = { id: 'reviewed-events', name: 'Poké Portal News', repository: 'https://github.com/GarfieldZHU/Pokeco',
    revision: 'sha256:' + createHash('sha256').update(bytes).digest('hex'), license: data.license, url: data.source, recordIdStart: 600_000_000, recordIdEnd: 600_000_100,
    recordCount: rows.length, manifest: 'encounters/sources/reviewed-events/manifest.json', licenseFile: 'encounters/sources/reviewed-events/LICENSE', references: data.levelReferences };
  return { rows, area, method, condition, source };
}
