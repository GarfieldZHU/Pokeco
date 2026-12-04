import assert from 'node:assert/strict';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { publishWebRelease } from '../scripts/web-release.ts';

test('revisiting a published page loads its own modules and map data with the previous release cached', async t => {
  const directory = await mkdtemp(join(tmpdir(), 'pokeco-release-test-'));
  t.after(() => rm(directory, { recursive: true, force: true }));
  const assets = join(directory, 'source');
  const destination = join(directory, 'dist');
  await mkdir(join(assets, 'regions', 'hgss'), { recursive: true });
  await writeFile(join(assets, 'main.js'), 'import "./map.js";');
  await writeFile(join(assets, 'map.js'), 'export const region = "hgss";');
  await writeFile(join(assets, 'atlas.json'), '{"edition":1}');
  await writeFile(join(assets, 'regions', 'hgss', '0-0.json'), '{"tile":1}');
  const html = '<script type="module" src="./__POKECO_ASSETS__/main.js"></script>';
  const assetRoot = await publishWebRelease(assets, destination, html, 'old-commit');
  assert.equal(await publishWebRelease(assets, destination, html, 'same-content'), assetRoot);

  const publicPage = 'https://example.test/Pokeco/';
  const cache = new Map<string, string>();
  async function load(path: URL): Promise<string> {
    const cached = cache.get(path.href);
    if (cached !== undefined) return cached;
    const content = await readFile(join(destination, path.pathname.slice('/Pokeco/'.length)), 'utf8');
    cache.set(path.href, content);
    return content;
  }

  async function visit() {
    const index = await readFile(join(destination, 'index.html'), 'utf8');
    const entry = new URL(index.match(/src="([^"]+)"/)![1], publicPage);
    const module = await load(entry);
    const map = await load(new URL(module.match(/import "([^"]+)"/)![1], entry));
    const atlas = await load(new URL('./atlas.json', entry));
    const tile = await load(new URL('./regions/hgss/0-0.json', entry));
    return { map, atlas, tile };
  }

  assert.deepEqual(await visit(), { map: 'export const region = "hgss";', atlas: '{"edition":1}', tile: '{"tile":1}' });
  await writeFile(join(assets, 'regions', 'hgss', '0-0.json'), '{"tile":2}');
  const changedTile = await publishWebRelease(assets, destination, html, 'new-tile');
  assert.notEqual(changedTile, assetRoot);
  await writeFile(join(assets, 'map.js'), 'export const region = "hgss-v2";');
  await writeFile(join(assets, 'atlas.json'), '{"edition":2}');
  const nextAssetRoot = await publishWebRelease(assets, destination, html, 'new-commit');
  assert.notEqual(nextAssetRoot, changedTile);
  assert.deepEqual(await visit(), { map: 'export const region = "hgss-v2";', atlas: '{"edition":2}', tile: '{"tile":2}' });
  assert.deepEqual(JSON.parse(await readFile(join(destination, 'release.json'), 'utf8')), { commit: 'new-commit', assets: nextAssetRoot });
});
