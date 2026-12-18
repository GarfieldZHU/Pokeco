import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import test from 'node:test';
import { promisify } from 'node:util';
import { EditorWasmEngine } from '../typescript/editor-wasm.ts';
import type { MapOverrideV1 } from '../typescript/map-override.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';

const runFile = promisify(execFile);

async function buildWasm(pkg: 'pokeco-editor' | 'pokeco-world', extraArgs: string[], outPath: string): Promise<Uint8Array<ArrayBuffer>> {
  await runFile('cargo', [
    'build', '--locked', '--package', pkg, '--lib', ...extraArgs,
    '--target', 'wasm32-unknown-unknown', '--profile', 'atlas',
  ]);
  const buf = await readFile(outPath);
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}

export const GOLDEN_SHEET: RegionalSheet = {
  edition: 'Golden Parity Edition',
  regions: ['johto'],
  size: [24, 24],
  chunk_size: 16,
  layers: [
    { terrain: 'land', polygon: [[2, 2], [22, 2], [22, 22], [2, 22]] },
    { terrain: 'water', polygon: [[10, 10], [16, 10], [16, 16], [10, 16]] },
    { terrain: 'mountain', polygon: [[3, 14], [7, 14], [7, 18], [3, 18]] },
    { terrain: 'city', polygon: [[4, 4], [9, 4], [9, 8], [4, 8]] },
  ],
  places: [
    { id: 'johto/new-bark-town', kind: 'settlement', name: '若叶镇', en: 'New Bark Town', cell: [6, 6], url: '' },
    { id: 'johto/cherrygrove-city', kind: 'settlement', name: '吉花市', en: 'Cherrygrove City', cell: [18, 6], url: '' },
  ],
  segments: [
    { feature: 'johto/route-29', mode: 'walk', points: [[6, 6], [12, 6], [18, 6]] },
  ],
  dive_points: [],
};

export const GOLDEN_TOWNS: TownExterior[] = [
  {
    sheetId: 'golden',
    townId: 'johto/new-bark-town',
    center: [6, 6],
    world: [100, 100],
    cell: 1,
    paths: [],
    buildings: [
      {
        id: 'johto/elm-lab',
        kind: 'lab',
        center: [1, 0],
        size: [2, 2],
        source: 'golden',
        names: { zh: '空木研究所', en: "Elm's Lab" },
      },
    ],
  },
];

export const GOLDEN_OVERRIDE: MapOverrideV1 = {
  schemaVersion: 1,
  sheetId: 'golden',
  buildingTypes: [
    {
      id: 'marina',
      names: { zh: '水上码头', en: 'Marina' },
      defaultSize: [3, 2],
      defaultColor: '#3f8ea8',
      roofKind: 'lab',
      allowedTerrains: ['water', 'shallows', 'land'],
    },
  ],
  places: [
    { op: 'move', id: 'johto/new-bark-town', cell: [7, 6] },
    { op: 'add', id: 'johto/harbor', cell: [11, 9], kind: 'landmark', names: { zh: '海港', en: 'Harbor' } },
    { op: 'remove', id: 'johto/cherrygrove-city' },
  ],
  routes: [
    { op: 'update', id: 'johto/route-29', segmentIndex: 0, mode: 'bike', points: [[7, 6], [12, 6], [18, 6]] },
    { op: 'add', id: 'johto/ferry-1', mode: 'ferry', points: [[11, 9], [14, 9], [14, 14]] },
  ],
  buildings: [
    { op: 'move', id: 'johto/elm-lab', center: [8, 6] },
    {
      op: 'add',
      id: 'johto/east-marina',
      townId: 'johto/new-bark-town',
      category: 'marina',
      names: { zh: '东码头', en: 'East Marina' },
      center: [13, 13],
      size: [3, 2],
      roofColor: '#3f8ea8',
    },
    {
      op: 'add',
      id: 'golden/standalone-lighthouse',
      category: 'marina',
      names: { zh: '海岸灯塔', en: 'Coast Lighthouse' },
      center: [19, 10],
      size: [3, 2],
      roofColor: '#e0c068',
    },
  ],
};

test('Rust pokeco_editor.wasm enforces MapOverrideV1 contract, collision rules, strict errors, and world.wasm isolation', async () => {
  const editorWasmBytes = await buildWasm('pokeco-editor', [], 'target/wasm32-unknown-unknown/atlas/pokeco_editor.wasm');
  const worldWasmBytes = await buildWasm('pokeco-world', ['--no-default-features'], 'target/wasm32-unknown-unknown/atlas/pokeco_world.wasm');

  // 1. Strict crate/Wasm isolation: world.wasm stays small and has zero editor exports
  assert.ok(worldWasmBytes.byteLength < 48 * 1024, `world.wasm grew unexpectedly: ${worldWasmBytes.byteLength} bytes`);
  const worldMod = await WebAssembly.compile(worldWasmBytes);
  const worldExports = WebAssembly.Module.exports(worldMod).map(e => e.name);
  assert.ok(!worldExports.some(name => name.startsWith('editor_')), 'world.wasm must not export editor functions');

  // 2. Validation & terrain lookup
  const engine = await EditorWasmEngine.fromBytes(editorWasmBytes);
  assert.equal(engine.validateOverride(GOLDEN_OVERRIDE), true);
  assert.equal(engine.validateOverride({ schemaVersion: 2, sheetId: 'golden' }), false);

  const initial = engine.loadSession('golden', GOLDEN_SHEET, GOLDEN_TOWNS, null);
  assert.equal(initial.buildings.length, 1);
  assert.equal(engine.terrainAt(0, 0), 'ocean');
  assert.equal(engine.terrainAt(-1, 0), 'out_of_bounds');
  assert.equal(engine.terrainAt(6, 6), 'city');
  assert.equal(engine.terrainAt(12, 12), 'water');
  assert.equal(engine.terrainAt(5, 16), 'mountain');

  // 3. Red-Alert footprint collision checks
  const ok = engine.checkPlacement({ center: [18, 8], size: [2, 2], enabled: true });
  assert.equal(ok.valid, true);
  assert.ok(ok.cells.every(c => c.status === 'ok'));

  const water = engine.checkPlacement({ center: [12, 12], size: [2, 2], enabled: true });
  assert.equal(water.valid, false);
  assert.ok(water.cells.every(c => c.status === 'terrain' && c.terrain === 'water'));

  const mountain = engine.checkPlacement({ center: [5, 16], size: [2, 2], enabled: true });
  assert.equal(mountain.valid, false);
  assert.ok(mountain.cells.every(c => c.status === 'terrain' && c.terrain === 'mountain'));

  const bounds = engine.checkPlacement({ center: [0, 0], size: [2, 2], enabled: true });
  assert.equal(bounds.valid, false);
  assert.ok(bounds.cells.some(c => c.status === 'bounds'));

  const overlap = engine.checkPlacement({ center: [7.5, 6], size: [2, 2], enabled: true });
  assert.equal(overlap.valid, false);
  assert.ok(overlap.cells.some(c => c.status === 'building' && c.blocker === 'johto/elm-lab'));

  const disabled = engine.checkPlacement({ center: [12, 12], size: [2, 2], enabled: false });
  assert.equal(disabled.valid, true);

  const customWater = engine.checkPlacement({ center: [12, 12], size: [2, 2], allowedTerrains: ['water', 'land'], enabled: true });
  assert.equal(customWater.valid, true);

  // 4. Full override merge (move/add/remove/update + custom buildingTypes)
  const merged = engine.applyOverride(GOLDEN_OVERRIDE);
  assert.deepEqual(merged.sheet.places.find(p => p.id === 'johto/new-bark-town')?.cell, [7, 6]);
  assert.equal(merged.sheet.places.length, 2);
  assert.equal(merged.sheet.places.some(p => p.id === 'johto/cherrygrove-city'), false);
  assert.equal(merged.sheet.segments.length, 2);
  assert.equal(merged.sheet.segments[0].mode, 'bike');
  assert.equal(merged.buildings.length, 3);
  assert.deepEqual(merged.buildings.find(b => b.id === 'johto/elm-lab')?.center, [8, 6]);
  assert.ok(merged.buildingTypes.some(t => t.id === 'marina'));

  // Verify BOTH existing-town and `<sheet>/custom` added buildings appear in `merged.towns`
  const newBarkTown = merged.towns.find(t => t.townId === 'johto/new-bark-town');
  assert.ok(newBarkTown?.buildings.some(b => b.id === 'johto/east-marina'));
  const customTown = merged.towns.find(t => t.townId === 'golden/custom');
  assert.ok(customTown, 'Custom buildings must synthesize a `<sheet>/custom` TownExterior container');
  const lighthouse = customTown.buildings.find(b => b.id === 'golden/standalone-lighthouse');
  assert.ok(lighthouse);
  assert.deepEqual([customTown.center[0] + lighthouse.center[0], customTown.center[1] + lighthouse.center[1]], [19, 10]);

  // 5. Strict error reporting on invalid ops, missing targets, mismatched segmentIndex, diagonal routes, and unknown townId
  assert.throws(() => engine.applyOverride({
    schemaVersion: 1, sheetId: 'golden',
    places: [{ op: 'move', id: 'johto/does-not-exist', cell: [5, 5] }],
  }), /not found/);

  assert.throws(() => engine.applyOverride({
    schemaVersion: 1, sheetId: 'golden',
    places: [{ op: 'teleport' as 'move', id: 'johto/new-bark-town' }],
  }), /unknown place override op/);

  assert.throws(() => engine.applyOverride({
    schemaVersion: 1, sheetId: 'golden',
    routes: [{ op: 'update', id: 'johto/wrong-route', segmentIndex: 0, mode: 'bike' }],
  }), /points to `johto\/route-29` instead of `johto\/wrong-route`/);

  assert.throws(() => engine.applyOverride({
    schemaVersion: 1, sheetId: 'golden',
    routes: [{ op: 'add', id: 'johto/diag', mode: 'walk', points: [[4, 4], [7, 7]] }],
  }), /strictly horizontal or vertical/);

  assert.throws(() => engine.applyOverride({
    schemaVersion: 1, sheetId: 'golden',
    buildings: [{ op: 'remove', id: 'johto/missing-building' }],
  }), /not found/);

  assert.throws(() => engine.applyOverride({
    schemaVersion: 1, sheetId: 'golden',
    buildings: [{
      op: 'add', id: 'johto/bad-town-b', townId: 'johto/nonexistent-town',
      center: [5, 5], size: [2, 2], names: { zh: '误配', en: 'Bad' },
    }],
  }), /target townId not found/);
});
