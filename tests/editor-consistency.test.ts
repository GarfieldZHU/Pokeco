import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { access, readFile } from 'node:fs/promises';
import test from 'node:test';
import { promisify } from 'node:util';
import { EditorWasmEngine } from '../typescript/editor-wasm.ts';

const runFile = promisify(execFile);

async function ensureWasm(pkg: 'pokeco-editor' | 'pokeco-world', extraArgs: string[], outPath: string): Promise<Uint8Array<ArrayBuffer>> {
  try {
    await access(outPath);
  } catch {
    await runFile('cargo', [
      'build', '--locked', '--package', pkg, '--lib', ...extraArgs,
      '--target', 'wasm32-unknown-unknown', '--profile', 'atlas',
    ]);
  }
  const buf = await readFile(outPath);
  return new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength));
}
import {
  applyMapOverride,
  checkBuildingPlacement,
  terrainAtCell,
  validateMapOverride,
  type EditorBuilding,
  type MapOverrideV1,
} from '../typescript/map-override.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';

/**
 * Shared golden fixtures used to verify 1:1 behavioral parity before and after
 * migrating the vector editor core to Rust (`pokeco-core` + `pokeco-editor` Wasm).
 */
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
  ],
  routes: [
    { op: 'update', id: 'johto/route-29', segmentIndex: 0, mode: 'bike', points: [[7, 6], [12, 6], [18, 6]] },
    { op: 'add', id: 'johto/ferry-1', mode: 'ferry', points: [[11, 9], [14, 14]] },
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
  ],
};

export const GOLDEN_EXISTING: EditorBuilding[] = [
  {
    id: 'johto/elm-lab',
    sheetId: 'golden',
    townId: 'johto/new-bark-town',
    category: 'lab',
    kind: 'lab',
    names: { zh: '空木研究所', en: "Elm's Lab" },
    center: [7, 6],
    size: [2, 2],
    source: 'golden',
    builtIn: true,
  },
];

test('baseline golden contract: terrain lookup, Red-Alert collision, validation, and override merge', () => {
  assert.equal(validateMapOverride(GOLDEN_OVERRIDE), true);
  assert.equal(validateMapOverride({ schemaVersion: 2, sheetId: 'golden' }), false);

  assert.equal(terrainAtCell(GOLDEN_SHEET, 0, 0), 'ocean');
  assert.equal(terrainAtCell(GOLDEN_SHEET, -1, 0), 'out_of_bounds');
  assert.equal(terrainAtCell(GOLDEN_SHEET, 6, 6), 'city');
  assert.equal(terrainAtCell(GOLDEN_SHEET, 12, 12), 'water');
  assert.equal(terrainAtCell(GOLDEN_SHEET, 5, 16), 'mountain');

  const ok = checkBuildingPlacement(GOLDEN_SHEET, GOLDEN_EXISTING, { center: [18, 8], size: [2, 2] });
  assert.equal(ok.valid, true);
  assert.equal(ok.cells.length, 4);

  const waterBlocked = checkBuildingPlacement(GOLDEN_SHEET, GOLDEN_EXISTING, { center: [12, 12], size: [2, 2] });
  assert.equal(waterBlocked.valid, false);
  assert.ok(waterBlocked.cells.every(c => c.status === 'terrain' && c.terrain === 'water'));

  const buildingBlocked = checkBuildingPlacement(GOLDEN_SHEET, GOLDEN_EXISTING, { center: [7.5, 6], size: [2, 2] });
  assert.equal(buildingBlocked.valid, false);
  assert.ok(buildingBlocked.cells.some(c => c.status === 'building' && c.blocker === 'johto/elm-lab'));

  const disabled = checkBuildingPlacement(GOLDEN_SHEET, GOLDEN_EXISTING, { center: [12, 12], size: [2, 2] }, { enabled: false });
  assert.equal(disabled.valid, true);

  const customWater = checkBuildingPlacement(GOLDEN_SHEET, GOLDEN_EXISTING, {
    center: [12, 12], size: [2, 2], allowedTerrains: ['water', 'land'],
  });
  assert.equal(customWater.valid, true);

  const merged = applyMapOverride('golden', GOLDEN_SHEET, GOLDEN_TOWNS, GOLDEN_OVERRIDE);
  assert.deepEqual(merged.sheet.places.find(p => p.id === 'johto/new-bark-town')?.cell, [7, 6]);
  assert.equal(merged.sheet.places.length, 3);
  assert.equal(merged.sheet.segments.length, 2);
  assert.equal(merged.sheet.segments[0].mode, 'bike');
  assert.equal(merged.buildings.length, 2);
  assert.ok(merged.buildingTypes.some(t => t.id === 'marina'));
});

test('Rust pokeco_editor.wasm matches golden contract 1:1 and stays isolated from pokeco_world.wasm', async () => {
  const editorWasmBytes = await ensureWasm('pokeco-editor', [], 'target/wasm32-unknown-unknown/atlas/pokeco_editor.wasm');
  const worldWasmBytes = await ensureWasm('pokeco-world', ['--no-default-features'], 'target/wasm32-unknown-unknown/atlas/pokeco_world.wasm');

  // Verify strict crate/Wasm isolation: world.wasm stays small and has zero editor exports
  assert.ok(worldWasmBytes.byteLength < 48 * 1024, `world.wasm grew unexpectedly: ${worldWasmBytes.byteLength} bytes`);
  const worldMod = await WebAssembly.compile(worldWasmBytes);
  const worldExports = WebAssembly.Module.exports(worldMod).map(e => e.name);
  assert.ok(!worldExports.some(name => name.startsWith('editor_')), 'world.wasm must not export editor functions');

  // Verify Rust editor.wasm parity against TS baseline on every golden operation
  const engine = await EditorWasmEngine.fromBytes(editorWasmBytes);
  assert.equal(engine.validateOverride(GOLDEN_OVERRIDE), true);
  assert.equal(engine.validateOverride({ schemaVersion: 2, sheetId: 'golden' }), false);

  const initial = engine.loadSession('golden', GOLDEN_SHEET, GOLDEN_TOWNS, null);
  assert.equal(initial.buildings.length, 1);

  for (const [col, row] of [[0, 0], [-1, 0], [6, 6], [12, 12], [5, 16]] as const) {
    assert.equal(engine.terrainAt(col, row), terrainAtCell(GOLDEN_SHEET, col, row));
  }

  const cases = [
    { center: [18, 8] as [number, number], size: [2, 2] as [number, number], enabled: true },
    { center: [12, 12] as [number, number], size: [2, 2] as [number, number], enabled: true },
    { center: [7.5, 6] as [number, number], size: [2, 2] as [number, number], enabled: true },
    { center: [12, 12] as [number, number], size: [2, 2] as [number, number], enabled: false },
    { center: [12, 12] as [number, number], size: [2, 2] as [number, number], allowedTerrains: ['water', 'land'], enabled: true },
  ];
  for (const c of cases) {
    const rustResult = engine.checkPlacement(c);
    const tsResult = checkBuildingPlacement(
      GOLDEN_SHEET,
      GOLDEN_EXISTING,
      { center: c.center, size: c.size, allowedTerrains: c.allowedTerrains },
      { enabled: c.enabled },
    );
    assert.deepEqual(rustResult, tsResult);
  }

  const rustMerged = engine.applyOverride(GOLDEN_OVERRIDE);
  const tsMerged = applyMapOverride('golden', GOLDEN_SHEET, GOLDEN_TOWNS, GOLDEN_OVERRIDE);
  assert.deepEqual(rustMerged.sheet, tsMerged.sheet);
  assert.deepEqual(rustMerged.buildings, tsMerged.buildings);
  assert.deepEqual(rustMerged.buildingTypes, tsMerged.buildingTypes);
  assert.deepEqual(rustMerged.towns, tsMerged.towns);
});
