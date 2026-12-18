import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { checkOverrides, exportOverride, resolveOverrideFile } from '../scripts/editor-cli.ts';
import type { MapOverrideV1 } from '../typescript/map-override.ts';
import { GOLDEN_OVERRIDE, GOLDEN_SHEET, GOLDEN_TOWNS } from './editor-consistency.test.ts';

test('editor-cli resolves sheet IDs, validates overrides via Rust Wasm, and exports normalized JSON', async t => {
  const tempRoot = await mkdtemp(join(tmpdir(), 'pokeco-editor-cli-'));
  t.after(() => rm(tempRoot, { recursive: true, force: true }));
  const distDir = join(tempRoot, 'dist');
  const assetsDir = join(distDir, 'assets');
  const overridesDir = join(tempRoot, 'overrides');
  await mkdir(assetsDir, { recursive: true });
  await mkdir(overridesDir, { recursive: true });

  await writeFile(join(distDir, 'release.json'), JSON.stringify({ assets: 'assets' }));
  await writeFile(
    join(assetsDir, 'renderer.json'),
    JSON.stringify({
      worldSheets: [{ id: 'golden', sheet: GOLDEN_SHEET }],
      townBuildings: GOLDEN_TOWNS,
    }),
  );

  assert.equal(resolveOverrideFile('golden', overridesDir), join(overridesDir, 'golden.override.json'));

  await writeFile(join(overridesDir, 'golden.override.json'), JSON.stringify(GOLDEN_OVERRIDE, null, 2));

  const checked = await checkOverrides({ distDir, overridesDir });
  assert.equal(checked.checked, 1);
  assert.ok(checked.summaries[0].includes('golden.override.json'));

  const outFile = join(tempRoot, 'exports', 'golden.json');
  const exported = await exportOverride('golden', outFile, { overridesDir });
  assert.equal(exported.destination, outFile);
  const saved = JSON.parse(await readFile(outFile, 'utf8')) as MapOverrideV1;
  assert.equal(saved.sheetId, 'golden');
  assert.ok(saved.updatedAt);

  // Invalid diagonal route must fail `checkOverrides` via Rust Wasm engine
  const badOverride: MapOverrideV1 = {
    schemaVersion: 1,
    sheetId: 'golden',
    routes: [{ op: 'add', id: 'johto/bad-diag', mode: 'walk', points: [[4, 4], [7, 7]] }],
  };
  await writeFile(join(overridesDir, 'golden.override.json'), JSON.stringify(badOverride));
  await assert.rejects(() => checkOverrides({ distDir, overridesDir }), /strictly horizontal or vertical/);
});
