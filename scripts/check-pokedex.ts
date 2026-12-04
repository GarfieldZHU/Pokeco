import assert from 'node:assert/strict';
import { readFile, readdir } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { STAT_KEYS, type MoveCatalog, type Pokedex, type SpeciesDetail } from '../typescript/pokedex-data.ts';

const output = new URL('../dist/', import.meta.url);
async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(new URL(path, output), 'utf8')) as T;
}

const { assets } = await readJson<{ assets: string }>('release.json');
const indexPath = `${assets}/pokedex.json`;
const index = await readJson<Pokedex>(indexPath);
assert.ok(gzipSync(await readFile(new URL(indexPath, output), 'utf8')).byteLength < 180 * 1024, 'Search index exceeds its transfer budget');
const directory = `${assets}/pokedex/`;
const catalog = await readJson<MoveCatalog>(`${directory}moves.json`);
const editionIds = new Set(catalog.editions.map(({ id }) => id));
const files = new Set(await readdir(new URL(directory, output)));
const speciesIds = new Set(index.species.map(({ id }) => id));
assert.equal(files.size, index.species.length + 1);
for (const species of index.species) {
  const detail = await readJson<SpeciesDetail>(`${directory}${species.id}.json`);
  assert.deepEqual(Object.keys(detail.varieties).map(Number).sort((left, right) => left - right),
    species.varieties.map(({ id }) => id).sort((left, right) => left - right));
  const family = new Set(detail.evolution.map(({ id }) => id));
  assert.ok(family.has(species.id));
  assert.ok(detail.evolution.some(({ parent }) => parent === null));
  for (const { id, parent } of detail.evolution) {
    assert.ok(speciesIds.has(id));
    assert.ok(parent === null || family.has(parent));
  }
  for (const { stats, learnsets } of Object.values(detail.varieties)) {
    assert.equal(stats.length, STAT_KEYS.length);
    for (const value of stats) assert.ok(value === null || Number.isInteger(value) && value >= 0);
    for (const [edition, rows] of Object.entries(learnsets)) {
      assert.ok(editionIds.has(Number(edition)), `Unknown version group ${edition}`);
      for (const [move, method, level, enhancement] of rows) {
        assert.ok(catalog.moves[move] && catalog.methods[method]);
        assert.ok(level === null || Number.isInteger(level) && level >= 0);
        assert.ok(enhancement === undefined || Number.isInteger(enhancement) && enhancement >= 0);
      }
    }
  }
}

const eevee = await readJson<SpeciesDetail>(`${directory}133.json`);
assert.deepEqual(eevee.varieties[133].stats, [55, 55, 50, 45, 65, 55]);
const eeveeBranches = new Set(eevee.evolution.filter(({ parent }) => parent === 133).map(({ id }) => id));
for (const id of [134, 135, 136, 196, 197, 470, 471, 700]) assert.ok(eeveeBranches.has(id));
const meowth = await readJson<SpeciesDetail>(`${directory}52.json`);
assert.notDeepEqual(meowth.varieties[52].stats, meowth.varieties[10161].stats);
assert.notDeepEqual(meowth.varieties[52].learnsets, meowth.varieties[10161].learnsets);
assert.notDeepEqual(meowth.varieties[52].learnsets[1], meowth.varieties[52].learnsets[20]);
console.log(`Verified all ${index.species.length} published Pokédex profiles, evolution links, and learnset references.`);
