import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { STAT_KEYS, type Learnset, type MoveCatalog, type Pokedex, type SpeciesDetail, type VarietyDetail } from '../typescript/pokedex-data.ts';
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

async function readTable(snapshot: URL, table: string): Promise<CsvRow[]> {
  try {
    return parseRows(await readFile(new URL(`csv/${table}.csv`, snapshot), 'utf8'), table);
  } catch (error) {
    if (hasErrorCode(error, 'ENOENT')) throw new Error('PokéAPI snapshot missing. Run node scripts/sync-pokeapi.ts --restore.', { cause: error });
    throw error;
  }
}

function localized(rows: CsvRow[] | undefined, languageIds: Map<string, string>, key = 'local_language_id'): CsvRow | undefined {
  const priorities = ['zh-hans', 'zh-hant', 'en'];
  for (const language of priorities) {
    const row = rows?.find(entry => languageIds.get(entry[key]) === language);
    if (row) return row;
  }
  return undefined;
}

function optionalNumber(value: string | undefined): number | null {
  return value ? Number(value) : null;
}

export async function writePokedex(snapshot: URL, outputDir: string): Promise<void> {
  const tables = ['languages', 'pokemon_species_names', 'types', 'pokemon_types', 'pokemon', 'pokemon_forms', 'pokemon_species'];
  const [manifest, [languages, names, types, pokemonTypes, pokemon, forms, species]] = await Promise.all([
    readFile(new URL('manifest.json', snapshot), 'utf8'),
    Promise.all(tables.map(table => readTable(snapshot, table))),
  ]);

  const languageIds = new Map(languages.map(row => [row.id, row.identifier]));
  const locales = new Map([['en', 'en'], ['ja', 'ja'], ['ko', 'ko'], ['zh-hans', 'zh'], ['zh-hant', 'zh-Hant']]);
  const typeIds = new Map(types.map(row => [row.id, row.identifier]));
  const namesBySpecies = groupBy(names, 'pokemon_species_id');
  const typesByPokemon = groupBy(pokemonTypes, 'pokemon_id');
  const pokemonBySpecies = groupBy(pokemon, 'species_id');
  const formsByPokemon = groupBy(forms, 'pokemon_id');
  const entries: Pokedex['species'] = species.map(row => {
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
        .flatMap(type => typeIds.get(type.type_id) ?? []),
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
  await writeFile(join(outputDir, 'pokedex.json'), JSON.stringify({ source, species: entries }) + '\n');
  const referenceTables = [
    'stats', 'pokemon_stats', 'abilities', 'ability_names', 'pokemon_abilities',
    'pokemon_species_flavor_text', 'version_groups', 'versions', 'version_names',
    'moves', 'move_names', 'move_damage_classes', 'pokemon_move_methods', 'pokemon_move_method_prose', 'pokemon_moves',
  ];
  const [
    stats, pokemonStats, abilities, abilityNames, pokemonAbilities, flavorText, versionGroups, versions, versionNames,
    moves, moveNames, damageClasses, methods, methodNames, pokemonMoves,
  ] = await Promise.all(referenceTables.map(table => readTable(snapshot, table)));

  const versionsByGroup = groupBy(versions, 'version_group_id');
  const namesByVersion = groupBy(versionNames, 'version_id');
  const versionLabel = (row: CsvRow) => localized(namesByVersion.get(row.id), languageIds)?.name ?? row.identifier;
  const versionLabels = new Map(versions.map(row => [row.id, versionLabel(row)]));
  const sortedEditions = versionGroups.toSorted((left, right) => Number(right.order) - Number(left.order));
  const editionRanks = new Map(sortedEditions.map((row, index) => [row.id, index]));
  const versionRanks = new Map(versions.map(row => [row.id, editionRanks.get(row.version_group_id) ?? Infinity]));
  const namesByMove = groupBy(moveNames, 'move_id');
  const namesByMethod = groupBy(methodNames, 'pokemon_move_method_id');
  const categories = new Map(damageClasses.map(row => [row.id, row.identifier]));
  const catalog: MoveCatalog = {
    editions: sortedEditions.map(row => ({
      id: Number(row.id),
      name: versionsByGroup.get(row.id)?.map(versionLabel).join(' / ') ?? row.identifier,
    })),
    moves: Object.fromEntries(moves.map(row => [Number(row.id), {
      name: localized(namesByMove.get(row.id), languageIds)?.name ?? row.identifier,
      type: typeIds.get(row.type_id) ?? 'unknown',
      category: categories.get(row.damage_class_id) ?? '',
      power: optionalNumber(row.power),
      accuracy: optionalNumber(row.accuracy),
      pp: optionalNumber(row.pp),
    }])),
    methods: Object.fromEntries(methods.map(row => [Number(row.id), {
      key: row.identifier,
      name: localized(namesByMethod.get(row.id), languageIds)?.name ?? row.identifier,
    }])),
  };

  const detailsDir = join(outputDir, 'pokedex');
  await mkdir(detailsDir, { recursive: true });
  await writeFile(join(detailsDir, 'moves.json'), JSON.stringify(catalog) + '\n');

  const statIds = new Map(stats.map(row => [row.identifier, row.id]));
  const statsByPokemon = groupBy(pokemonStats, 'pokemon_id');
  const abilityNamesById = groupBy(abilityNames, 'ability_id');
  const abilityLabels = new Map(abilities.map(row => [
    row.id, localized(abilityNamesById.get(row.id), languageIds)?.name ?? row.identifier,
  ]));
  const abilitiesByPokemon = groupBy(pokemonAbilities, 'pokemon_id');
  const flavorBySpecies = groupBy(flavorText, 'species_id');
  const families = groupBy(species.filter(row => row.evolution_chain_id), 'evolution_chain_id');
  const movesByPokemon = groupBy(pokemonMoves, 'pokemon_id');
  for (const row of species) {
    const family = families.get(row.evolution_chain_id) ?? [row];
    const flavor = localized(flavorBySpecies.get(row.id)?.toSorted((left, right) =>
      (versionRanks.get(left.version_id) ?? Infinity) - (versionRanks.get(right.version_id) ?? Infinity)), languageIds, 'language_id');
    const detail: SpeciesDetail = {
      genus: localized(namesBySpecies.get(row.id), languageIds)?.genus,
      flavor: flavor && { text: flavor.flavor_text.replace(/\s+/g, ' ').trim(), version: versionLabels.get(flavor.version_id) ?? '' },
      captureRate: optionalNumber(row.capture_rate),
      evolution: family.map(member => ({ id: Number(member.id), parent: optionalNumber(member.evolves_from_species_id) })),
      varieties: {},
    };
    for (const variety of pokemonBySpecies.get(row.id) ?? []) {
      const values = new Map((statsByPokemon.get(variety.id) ?? []).map(stat => [stat.stat_id, stat.base_stat]));
      const learnsets: VarietyDetail['learnsets'] = {};
      const editions = groupBy(movesByPokemon.get(variety.id) ?? [], 'version_group_id');
      for (const [edition, records] of editions) {
        const unique = new Map<string, Learnset>();
        for (const record of records) {
          const { move_id: move, pokemon_move_method_id: method, level, enhancement_level: enhancement } = record;
          if (!catalog.moves[Number(move)] || !catalog.methods[Number(method)]) continue;
          const learnset: Learnset = [Number(move), Number(method), optionalNumber(level)];
          if (enhancement) learnset.push(Number(enhancement));
          unique.set(`${move}:${method}:${level}:${enhancement}`, learnset);
        }
        if (unique.size) learnsets[Number(edition)] = [...unique.values()];
      }
      detail.varieties[Number(variety.id)] = {
        stats: STAT_KEYS.map(key => optionalNumber(values.get(statIds.get(key) ?? ''))),
        abilities: (abilitiesByPokemon.get(variety.id) ?? [])
          .toSorted((left, right) => Number(left.slot) - Number(right.slot))
          .map(ability => ({
            name: abilityLabels.get(ability.ability_id) ?? `#${ability.ability_id}`,
            hidden: ability.is_hidden === '1',
          })),
        learnsets,
      };
    }
    await writeFile(join(detailsDir, `${row.id}.json`), JSON.stringify(detail) + '\n');
  }
  console.log(`Indexed ${entries.length} species, ${moves.length} moves, and ${versionGroups.length} game groups.`);
}
