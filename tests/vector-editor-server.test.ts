import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { applyOverrideToWorldSource } from '../scripts/apply-map-override.ts';
import { vectorEditorServer } from '../scripts/vector-editor.ts';
import type { MapOverrideV1 } from '../typescript/map-override.ts';

test('vectorEditorServer serves UI, saves incremental override without touching data/world, and reloads it', async t => {
  const tempOverrides = await mkdtemp(join(tmpdir(), 'pokeco-overrides-'));
  t.after(() => rm(tempOverrides, { recursive: true, force: true }));

  const server = await vectorEditorServer({ overridesDir: tempOverrides });
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise<void>(resolve => server.close(() => resolve())));
  const address = server.address();
  assert.ok(address && typeof address === 'object');
  const base = `http://127.0.0.1:${address.port}`;

  const html = await fetch(`${base}/`).then(r => r.text());
  assert.ok(html.includes('Pokéco 矢量编辑器'));
  const jsRes = await fetch(`${base}/editor.js`);
  assert.equal(jsRes.status, 200);
  const overrideJsRes = await fetch(`${base}/map-override.js`);
  assert.equal(overrideJsRes.status, 200);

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

test('applyOverrideToWorldSource dry-run previews and --write merges into a copy of data/world', async t => {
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
  const { writeFile } = await import('node:fs/promises');
  await writeFile(overridePath, JSON.stringify(override));

  // Dry-run does not modify files
  const dry = await applyOverrideToWorldSource(overridePath, { worldDir: worldCopy, write: false });
  assert.ok(dry.summary.some(line => line.includes(firstPlaceId)));
  const stillOriginal = JSON.parse(await readFile(join(worldCopy, 'regional-layouts', 'hgss.json'), 'utf8')) as {
    nodes: Record<string, [number, number]>;
  };
  assert.deepEqual(stillOriginal.nodes[firstPlaceId], origPos);

  // Write mode merges into worldCopy
  await applyOverrideToWorldSource(overridePath, { worldDir: worldCopy, write: true });
  const after = JSON.parse(await readFile(join(worldCopy, 'regional-layouts', 'hgss.json'), 'utf8')) as {
    nodes: Record<string, [number, number]>;
  };
  assert.deepEqual(after.nodes[firstPlaceId], movedPos);
});
