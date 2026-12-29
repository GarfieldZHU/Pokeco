import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { once } from 'node:events';
import { cp, mkdtemp, readFile, rm, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { chromium } from 'playwright';
import { buildAtlasCatalog } from './build-atlas-api.ts';
import { editorServer, loadEditorRelease } from './atlas-editor.ts';
import { applyScenePatch, cellCoordinate, mapCoordinate, type ScenePatch } from './atlas-editor/model.ts';
import type { Point } from '../typescript/atlas-types.ts';
import type { TileScene } from '../typescript/scene.ts';

const directory = new URL('../', import.meta.url);
const library = process.argv[2];
if (!library) throw new Error('Pass the OpenLayers JS/CSS directory.');
const releaseBase = process.argv[3] ? new URL(process.argv[3]) : new URL('./dist/', directory);
const base = await loadEditorRelease(releaseBase, process.argv[4]);
const server = await editorServer(base, pathToFileURL(resolve(library) + '/'));
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const location = server.address();
assert.ok(location && typeof location !== 'string');
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });
const scratch = await mkdtemp(join(tmpdir(), 'pokeco-editor-check-'));

try {
  for (const [width, sceneIndex] of [[1366, 0], [360, 1]] as const) {
    const page = await browser.newPage({ viewport: { width, height: 800 } });
    const errors: string[] = [];
    page.on('pageerror', error => errors.push(error.message));
    const input = base.scenes[sceneIndex].scene;
    await page.goto(`http://127.0.0.1:${location.port}/`);
    await page.locator('#scene option').last().waitFor({ state: 'attached' });
    await page.getByLabel('Map view').selectOption(String(sceneIndex));
    await page.locator('#map canvas').waitFor();
    await page.getByText('Sources', { exact: true }).click();
    assert.equal(await page.locator('#sources a').count(), input.sources.length);
    const box = await page.locator('#map').boundingBox();
    assert.ok(box);
    const [columns, rows] = input.size;
    const pixels = Math.min((box.width - 34) / columns, (box.height - 34) / rows);
    const place = ([x, y]: Point) => [box.x + box.width / 2 + (x - columns / 2) * pixels,
      box.y + box.height / 2 + (y - rows / 2) * pixels] as const;
    if (sceneIndex === 0) {
      const [snapX, snapY] = input.places[0].cell;
      await page.mouse.move(...place([snapX + 0.5, snapY + 0.5]));
      await page.getByText('Snapped to reference geometry.', { exact: true }).waitFor();
      const ring = input.layers[0].polygon;
      assert.equal(ring.length, 4);
      await page.getByRole('button', { name: 'Draw replacement' }).click();
      await page.mouse.click(...place([10, 12]));
      await page.mouse.click(...place([30, 12]));
      await page.mouse.click(...place([30, 24]));
      await page.mouse.dblclick(...place([10, 24]));
      await page.getByRole('status').filter({ hasText: 'Geometry applied.' }).waitFor();
      assert.equal((JSON.parse(await page.getByLabel('Cell coordinates').inputValue()) as Point[]).length, 4);
      await page.getByRole('button', { name: 'Reset scene' }).click();
      await page.getByRole('combobox', { name: 'Geometry', exact: true }).selectOption('terrain/2');
      const [vx, vy] = input.layers[2].polygon[0];
      const down = place([vx, vy]);
      const target = place([vx + 2, vy + 1]);
      await page.mouse.move(...down);
      await page.mouse.down();
      await page.mouse.move(...target, { steps: 5 });
      await page.mouse.up();
      await page.getByRole('status').filter({ hasText: 'Geometry applied.' }).waitFor();
    } else {
      await page.getByRole('combobox', { name: 'Geometry', exact: true }).selectOption('terrain/1');
      const polygon = input.layers[1].polygon.map(([x, y], i) => i === 0 ? [x + 1, y] : [x, y]);
      await page.getByLabel('Cell coordinates').fill(JSON.stringify(polygon));
      await page.getByRole('button', { name: 'Apply coordinates' }).focus();
      await page.keyboard.press('Enter');
      await page.getByRole('status').filter({ hasText: 'Geometry applied.' }).waitFor();
    }
    const path = input.routes[0].points.map(([x, y]) => [x, y]);
    const first = path[0];
    const last = path.at(-1)!;
    const bend = path[1][0] === first[0] ? first[0] + 3 : first[1] + 3;
    const route = path[1][0] === first[0] ? [first, [bend, first[1]], [bend, last[1]], last]
      : [first, [first[0], bend], [last[0], bend], last];
    await page.getByRole('combobox', { name: 'Geometry', exact: true }).selectOption('route/0');
    await page.getByLabel('Cell coordinates').fill(JSON.stringify([last, first]));
    await page.getByRole('button', { name: 'Apply coordinates' }).click();
    await page.getByRole('status').filter({ hasText: 'Keep both route endpoints' }).waitFor();
    await page.getByLabel('Cell coordinates').fill(JSON.stringify(route));
    await page.getByRole('button', { name: 'Apply coordinates' }).focus();
    await page.keyboard.press('Enter');
    await page.getByRole('status').filter({ hasText: 'Geometry applied.' }).waitFor();
    const download = page.waitForEvent('download');
    await page.getByRole('button', { name: 'Export patch' }).click();
    const patch = JSON.parse(await readFile((await (await download).path())!, 'utf8')) as ScenePatch;
    assert.deepEqual(patch.release, base.release);
    assert.deepEqual(patch.coordinates, base.scenes[sceneIndex].view.coordinates ?? null);
    assert.equal(patch.edits.length, 2);
    assert.deepEqual(patch.edits[1].points, route);
    assert.deepEqual(errors, []);
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth), width);
    await writeFile(join(scratch, input.id + '.json'), JSON.stringify(patch));
    for (const [kind, orig] of [['terrain', input.layers[1].polygon], ['route', input.routes[0].points]] as const) {
      for (const point of orig) assert.deepEqual(cellCoordinate(mapCoordinate(point, kind), kind), point);
    }
    await page.close();
  }

  const world = join(scratch, 'world');
  const output = join(scratch, 'assets');
  await cp(new URL('data/world/', directory), world, { recursive: true });
  await symlink(fileURLToPath(new URL('data/pokeapi/', directory)), join(scratch, 'pokeapi'), 'dir');
  const authoredFile = join(world, 'scenes.json');
  let authored = JSON.parse(await readFile(authoredFile, 'utf8')) as TileScene[];
  for (const { scene, view } of base.scenes) {
    const patch = JSON.parse(await readFile(join(scratch, scene.id + '.json'), 'utf8')) as ScenePatch;
    assert.throws(() => applyScenePatch(base, authored, { ...patch, release: { commit: 'stale', assets: patch.release.assets } }),
      /another published map/);
    authored = applyScenePatch(base, authored, patch);
    const updated = authored.find(item => item.id === scene.id)!;
    assert.deepEqual(updated.places, scene.places);
    assert.deepEqual(updated.sources, scene.sources);
    assert.deepEqual(updated.grid, scene.grid);
    assert.deepEqual(updated.routes[0].points[0], scene.routes[0].points[0]);
    assert.deepEqual(updated.routes[0].points.at(-1), scene.routes[0].points.at(-1));
    assert.equal(updated.routes[0].kind, scene.routes[0].kind);
    assert.equal(updated.routes[0].width, scene.routes[0].width);
    assert.deepEqual(patch.coordinates, view.coordinates ?? null);
  }
  await writeFile(authoredFile, JSON.stringify(authored));
  const { stdout } = await promisify(execFile)('cargo', ['run', '--quiet', '--locked', '--package', 'pokeco-world', '--bin', 'build-atlas', '--', world, output]);
  await cp(join(world, 'terrain.json'), join(output, 'terrain.json'));
  await buildAtlasCatalog(output, JSON.parse(stdout), authored, pathToFileURL(world + '/'));
  const after = JSON.parse(await readFile(join(output, 'views.json'), 'utf8')) as (typeof base.scenes)[number]['view'][];
  for (const { view } of base.scenes) {
    const rebuilt = after.find(entry => JSON.stringify(entry.view) === JSON.stringify(view.view));
    assert.deepEqual(rebuilt?.coordinates, view.coordinates);
    assert.deepEqual(rebuilt?.transfers, view.transfers);
  }
  console.log('OpenLayers Draw, Modify and Snap, keyboard edit/export, two coordinate planes, and Rust/TypeScript round trip verified for '
    + (base.release.commit ?? basename(base.release.assets)));
} finally {
  await browser.close();
  server.close();
  await rm(scratch, { recursive: true, force: true });
}
