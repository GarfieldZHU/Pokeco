import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { readTable } from '../scripts/pokeapi-csv.ts';

test('concurrent CSV reads share one parse, while failures and independent snapshots remain isolated', async () => {
  const directory = await mkdtemp(join(tmpdir(), 'pokeco-csv-test-'));
  try {
    const first = pathToFileURL(join(directory, 'first') + '/');
    const second = pathToFileURL(join(directory, 'second') + '/');
    for (const snapshot of [first, second]) await mkdir(new URL('csv/', snapshot), { recursive: true });
    const pending = readTable(first, 'example');
    assert.equal(pending, readTable(first, 'example'));
    await assert.rejects(pending, /snapshot missing/);
    await writeFile(new URL('csv/example.csv', first), 'id,name\n1,"a,b"\n');
    await writeFile(new URL('csv/example.csv', second), 'id,name\n2,second\n');
    const parsed = readTable(first, 'example');
    assert.equal(parsed, readTable(first, 'example'));
    assert.deepEqual(await parsed, [{ id: '1', name: 'a,b' }]);
    assert.deepEqual(await readTable(second, 'example'), [{ id: '2', name: 'second' }]);
  } finally { await rm(directory, { recursive: true, force: true }); }
});
