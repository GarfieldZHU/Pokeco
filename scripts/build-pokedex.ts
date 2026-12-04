import { readFile, writeFile } from 'node:fs/promises';
import { hasErrorCode } from './node-error.ts';

type CsvRow = Record<string, string>;

function parseRows(source: string, table: string): CsvRow[] {
  // Match a CSV field and its delimiter together, including quoted line breaks.
  const field = /(?:"((?:[^"]|"")*)"|([^",\r\n]*))(,|\r\n|\n|\r|$)/y;
  const rows = [];
  let cells: string[] = [];
  while (field.lastIndex < source.length) {
    const offset = field.lastIndex;
    const match = field.exec(source);
    if (!match) throw new Error(`Malformed CSV field in ${table} at offset ${offset}`);
    const [, quoted, plain, delimiter] = match;
    if (!cells.length && delimiter !== ',' && match[0] === delimiter) continue;
    cells.push(quoted === undefined ? plain : quoted.replaceAll('""', '"'));
    if (delimiter === ',') continue;
    rows.push(cells);
    cells = [];
  }
  if (cells.length) rows.push([...cells, '']);
  const [header, ...records] = rows;
  if (!header) throw new Error(`Empty PokéAPI table: ${table}`);
  return records.map((values, index) => {
    if (values.length !== header.length) {
      throw new Error(`Unexpected column count in ${table} at row ${index + 2}`);
    }
    return Object.fromEntries(header.map((key, column) => [key, values[column]]));
  });
}

function groupBy(rows: CsvRow[], key: string): Map<string, CsvRow[]> {
  return Map.groupBy(rows, row => row[key]);
}

export async function writePokedex(snapshot: URL, output: URL | string): Promise<void> {
  const tables = ['languages', 'pokemon_species_names', 'types', 'pokemon_types', 'pokemon', 'pokemon_forms', 'pokemon_species'];
  const [manifest, languages, names, types, pokemonTypes, pokemon, forms, species] = await Promise.all([
    readFile(new URL('manifest.json', snapshot), 'utf8'),
    ...tables.map(async table => {
      const source = new URL(`csv/${table}.csv`, snapshot);
      try {
        return parseRows(await readFile(source, 'utf8'), table);
      } catch (error) {
        if (hasErrorCode(error, 'ENOENT')) throw new Error('PokéAPI snapshot missing. Run node scripts/sync-pokeapi.ts --restore.', { cause: error });
        throw error;
      }
    }),
  ]);

  const languageIds = new Map(languages.map(row => [row.id, row.identifier]));
  const locales = new Map([['en', 'en'], ['ja', 'ja'], ['ko', 'ko'], ['zh-hans', 'zh'], ['zh-hant', 'zh-Hant']]);
  const typeIds = new Map(types.map(row => [row.id, row.identifier]));
  const namesBySpecies = groupBy(names, 'pokemon_species_id');
  const typesByPokemon = groupBy(pokemonTypes, 'pokemon_id');
  const pokemonBySpecies = groupBy(pokemon, 'species_id');
  const formsByPokemon = groupBy(forms, 'pokemon_id');
  const entries = species.map(row => {
    const names: Record<string, string> = {};
    for (const name of namesBySpecies.get(row.id) ?? []) {
      const language = languageIds.get(name.local_language_id);
      const locale = language && locales.get(language);
      if (locale) names[locale] = name.name;
    }
    const varieties = (pokemonBySpecies.get(row.id) ?? []).map(variety => ({
      id: Number(variety.id),
      slug: variety.identifier,
      default: variety.is_default === '1',
      types: (typesByPokemon.get(variety.id) ?? [])
        .toSorted((left, right) => Number(left.slot) - Number(right.slot))
        .map(type => typeIds.get(type.type_id)),
      height: Number(variety.height),
      weight: Number(variety.weight),
      forms: (formsByPokemon.get(variety.id) ?? []).map(form => ({
        id: Number(form.id),
        slug: form.identifier,
        default: form.is_default === '1',
        battleOnly: form.is_battle_only === '1',
      })),
    }));
    return { id: Number(row.id), slug: row.identifier, generation: Number(row.generation_id), names, varieties };
  }).sort((left, right) => left.id - right.id);
  if (!entries.length) throw new Error('Pokédex source table is empty');
  const { source_commit: source }: { source_commit: string } = JSON.parse(manifest);
  await writeFile(output, JSON.stringify({ source, species: entries }) + '\n');
  console.log(`Indexed ${entries.length} species.`);
}
