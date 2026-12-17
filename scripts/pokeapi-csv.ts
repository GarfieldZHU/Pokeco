import { readFile } from 'node:fs/promises';
import { hasErrorCode } from './node-error.ts';

export type CsvRow = Record<string, string>;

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

const tableCache = new Map<string, Promise<CsvRow[]>>();

export function readTable(snapshot: URL, table: string): Promise<CsvRow[]> {
  const fileUrl = new URL(`csv/${table}.csv`, snapshot);
  const key = fileUrl.href;
  const cached = tableCache.get(key);
  if (cached) return cached;
  const promise = (async () => {
    try {
      return parseRows(await readFile(fileUrl, 'utf8'), table);
    } catch (error) {
      tableCache.delete(key);
      if (hasErrorCode(error, 'ENOENT')) throw new Error('PokéAPI snapshot missing. Run node scripts/sync-pokeapi.ts --restore.', { cause: error });
      throw error;
    }
  })();
  tableCache.set(key, promise);
  return promise;
}
