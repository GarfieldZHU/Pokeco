import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { loadSheetOverrides } from '../scripts/build-atlas-api.ts';
import { vectorEditorServer } from '../scripts/vector-editor.ts';
import type { MapOverrideV1 } from '../typescript/map-override.ts';
import { GOLDEN_SHEET, GOLDEN_TOWNS } from './editor-consistency.test.ts';

const runFile = promisify(execFile);

test('vectorEditorServer serves UI, Rust editor.wasm, saves incremental override without touching data/world, and reloads it', async t => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'pokeco-editor-srv-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const tempDist = join(tempRoot, 'dist');
  const tempAssets = join(tempDist, 'assets');
  const tempOverrides = join(tempRoot, 'overrides');
  await mkdir(tempAssets, { recursive: true });
  await writeFile(join(tempDist, 'release.json'), JSON.stringify({ assets: 'assets' }));
  await writeFile(
    join(tempAssets, 'renderer.json'),
    JSON.stringify({
      worldSheets: [{ id: 'hgss', sheet: GOLDEN_SHEET }],
      townBuildings: GOLDEN_TOWNS.map(town => ({ ...town, sheetId: 'hgss' })),
    }),
  );

  const server = await vectorEditorServer({ distDir: tempDist, overridesDir: tempOverrides });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;

  const html = await fetch(`${base}/`).then(r => r.text());
  assert.ok(html.includes('Pokéco 矢量编辑器'));
  assert.equal((await fetch(`${base}/editor.js`)).status, 200);
  assert.equal((await fetch(`${base}/editor-wasm.js`)).status, 200);
  const wasmRes = await fetch(`${base}/editor.wasm`);
  assert.equal(wasmRes.status, 200);
  const wasmBytes = new Uint8Array(await wasmRes.arrayBuffer());
  assert.deepEqual([...wasmBytes.slice(0, 4)], [0x00, 0x61, 0x73, 0x6d]);

  const { sheets } = await fetch(`${base}/api/sheets`).then(r => r.json()) as { sheets: Array<{ id: string }> };
  assert.ok(sheets.some(s => s.id === 'hgss'));

  const payload: MapOverrideV1 = {
    schemaVersion: 1,
    sheetId: 'hgss',
    buildingTypes: [
      { id: 'marina', names: { zh: '水上码头', en: 'Marina' }, defaultSize: [4, 3], defaultColor: '#3f8ea8', allowedTerrains: ['water', 'shallows', 'land'] },
    ],
    places: [
      { op: 'add', id: 'hgss/test-pier', cell: [50, 50], kind: 'landmark', names: { zh: '测试码头', en: 'Test Pier' } },
    ],
    routes: [],
    buildings: [],
  };

  const saveRes = await fetch(`${base}/api/override/hgss`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  assert.equal(saveRes.status, 200);

  const reloaded = await fetch(`${base}/api/sheet/hgss`).then(r => r.json()) as { override: MapOverrideV1 | null };
  assert.equal(reloaded.override?.sheetId, 'hgss');
  assert.equal(reloaded.override?.places?.length, 1);
  assert.equal(reloaded.override?.buildingTypes?.[0].id, 'marina');
});

test('Rust pokeco-editor apply-override CLI dry-run previews and --write merges into a copy of data/world', async t => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'pokeco-world-merge-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const worldCopy = join(tempRoot, 'world');
  await cp('data/world', worldCopy, { recursive: true });

  const layoutBefore = JSON.parse(await readFile(join(worldCopy, 'regional-layouts', 'hgss.json'), 'utf8')) as {
    nodes: Record<string, [number, number]>;
  };
  const firstPlaceId = Object.keys(layoutBefore.nodes)[0];
  const origPos = layoutBefore.nodes[firstPlaceId];
  const movedPos: [number, number] = [origPos[0] + 1, origPos[1] + 1];

  const overridePath = join(tempRoot, 'hgss.override.json');
  const override: MapOverrideV1 = {
    schemaVersion: 1,
    sheetId: 'hgss',
    places: [{ op: 'move', id: firstPlaceId, cell: movedPos }],
  };
  await writeFile(overridePath, JSON.stringify(override));

  // Dry-run does not modify files
  const { stdout: dryOut } = await runFile('cargo', [
    'run', '--quiet', '--locked', '-p', 'pokeco-editor', '--bin', 'apply-override', '--',
    overridePath, '--world', worldCopy,
  ]);
  assert.ok(dryOut.includes(firstPlaceId));
  const stillOriginal = JSON.parse(await readFile(join(worldCopy, 'regional-layouts', 'hgss.json'), 'utf8')) as {
    nodes: Record<string, [number, number]>;
  };
  assert.deepEqual(stillOriginal.nodes[firstPlaceId], origPos);

  // Write mode merges into worldCopy
  await runFile('cargo', [
    'run', '--quiet', '--locked', '-p', 'pokeco-editor', '--bin', 'apply-override', '--',
    overridePath, '--world', worldCopy, '--write',
  ]);
  const after = JSON.parse(await readFile(join(worldCopy, 'regional-layouts', 'hgss.json'), 'utf8')) as {
    nodes: Record<string, [number, number]>;
  };
  assert.deepEqual(after.nodes[firstPlaceId], movedPos);
});

test('loadSheetOverrides ignores overrides by default, fails fast in CI, and loads via Rust Wasm when --overrides is enabled', async t => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'pokeco-build-overrides-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const worldDir = join(tempRoot, 'world');
  const overridesDir = join(tempRoot, 'overrides');
  await mkdir(worldDir, { recursive: true });
  await mkdir(overridesDir, { recursive: true });
  const worldUrl = pathToFileURL(worldDir + '/');

  const override: MapOverrideV1 = {
    schemaVersion: 1,
    sheetId: 'hgss',
    places: [{ op: 'add', id: 'hgss/pier', cell: [50, 50], kind: 'landmark', names: { zh: '码头', en: 'Pier' } }],
  };
  await writeFile(join(overridesDir, 'hgss.override.json'), JSON.stringify(override));

  // Default build ignores local overrides
  const ignored = await loadSheetOverrides(worldUrl, { applyOverrides: false, isCI: false });
  assert.equal(ignored.overrides.size, 0);
  assert.equal(ignored.engine, null);

  // CI fails fast if any override file exists
  await assert.rejects(
    () => loadSheetOverrides(worldUrl, { applyOverrides: false, isCI: true }),
    /Unexpected local map overrides in CI/,
  );

  // Explicit --overrides loads and validates via Rust pokeco_editor.wasm
  const loaded = await loadSheetOverrides(worldUrl, { applyOverrides: true, isCI: false });
  assert.equal(loaded.overrides.size, 1);
  assert.equal(loaded.overrides.get('hgss')?.places?.length, 1);
  assert.ok(loaded.engine);
});
