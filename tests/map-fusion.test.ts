import assert from 'node:assert/strict';
import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import test from 'node:test';
import { buildSurfaceDetails } from '../scripts/build-surface-details.ts';
import { validateTownExterior } from '../scripts/validate-town-exterior.ts';
import type { Atlas } from '../typescript/map.ts';
import type { Point } from '../typescript/atlas-types.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TileScene } from '../typescript/scene.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';

const atlas: Atlas = {
  schema_version: 1, logical_size: [200, 200], links: [],
  regions: [{ id: 'region', name: 'Region', en: 'Region', coverage: 'schematic', source: '', terrain: '', role: 'core',
    parent: null, placement: [10, 10, 100, 100], locations: [] }],
};
const sheet: RegionalSheet = {
  edition: 'Version', regions: ['region'], size: [20, 20], chunk_size: 64, dive_points: [],
  places: [{ id: 'region/town', name: 'Town', en: 'Town', kind: 'settlement', cell: [8, 8], url: 'https://example.test/' }],
  layers: [{ terrain: 'land', polygon: [[0, 0], [20, 0], [20, 20], [0, 20]] }],
  segments: [{ mode: 'walk', feature: 'region/route', points: [[8, 8], [15, 8]] }],
};
const scene: TileScene = { id: 'local', edition: sheet.edition, regions: sheet.regions, name: 'Local', en: 'Local', size: [8, 8],
  layers: [], routes: [], places: [{ location: 'region/town', cell: [3, 3] }], sources: [] };

test('a shared surface requires complete and in-bounds edition anchors and rejects warp guides', async t => {
  const temp = await mkdtemp(join(tmpdir(), 'pokeco-fusion-'));
  t.after(() => rm(temp, { recursive: true, force: true }));
  const directory = pathToFileURL(temp + '/');
  const register = async (settings: object, variant = scene) => {
    await writeFile(new URL('surface-details.json', directory), JSON.stringify({ local: settings }));
    return buildSurfaceDetails(directory, atlas, [variant], [{ id: 'edition', sheet, cuts: [] }]);
  };
  const valid = { sheetId: 'edition', bounds: [4, 4, 12, 12], sheetPlaces: ['region/town'] };
  const [patch] = await register(valid);
  assert.deepEqual(patch.sheetAnchors, { 'region/town': [52.5, 52.5] });
  await assert.rejects(register({ sheetId: 'edition', bounds: valid.bounds }), /Incomplete sheet registration/);
  await assert.rejects(register({ ...valid, x: ['region/town'] }), /Unsupported surface registration/);
  await assert.rejects(register({ ...valid, sheetPlaces: ['region/town', 'region/missing'] }), /Unknown sheet anchor/);
  await assert.rejects(register({ ...valid, bounds: [9, 4, 12, 12] }), /Sheet anchor outside/);
  await assert.rejects(register(valid, { ...scene, edition: 'Other version' }), /Invalid surface footprint/);
  await assert.rejects(register({ bounds: [20, 20, 30, 30] }, { ...scene, regions: ['detached'] }), /Overlapping or ambiguous inset/);
});

test('exterior validation rejects water crossings and streets that duplicate or miss the base route', () => {
  const center: Point = [8.5, 8.5];
  const town: Pick<TownExterior, 'sheetId' | 'townId' | 'paths' | 'buildings'> = {
    sheetId: 'edition', townId: 'region/town', paths: [[[-3, 0], [0, 0]]],
    buildings: [{ id: 'region/lab', center: [3, 2], size: [1, 1], kind: 'lab', source: '',
      names: { zh: '研究所', ja: '研究所', en: 'Lab' } }],
  };
  validateTownExterior(town, center, sheet);
  const withWater = (polygon: readonly Point[]): RegionalSheet =>
    ({ ...sheet, layers: [...sheet.layers, { terrain: 'water', polygon }] });
  assert.throws(() => validateTownExterior(town, center, withWater([[11, 10], [12, 10], [12, 11], [11, 11]])), /Building footprint crosses/);
  assert.throws(() => validateTownExterior(town, center, withWater([[6, 7], [7, 7], [7, 9], [6, 9]])), /Town street crosses/);
  assert.throws(() => validateTownExterior({ ...town, paths: [[[0, 0], [4, 0]]] }, center, sheet), /duplicates edition route/);
  assert.throws(() => validateTownExterior({ ...town, paths: [[[-4, -3], [-2, -2]]] }, center, sheet), /disconnected from edition routes/);
});
