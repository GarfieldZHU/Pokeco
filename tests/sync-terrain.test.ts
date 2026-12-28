import assert from 'node:assert/strict';
import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { collectFiles, sha256File, verifyPackageFiles, type TerrainPackage } from '../scripts/sync-terrain.ts';

test('verifyPackageFiles detects missing, corrupted, and unexpected extra files', async t => {
  const dir = await mkdtemp(join(tmpdir(), 'pokeco-sync-terrain-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));

  const pkgDir = join(dir, 'sample');
  await mkdir(join(pkgDir, '1'), { recursive: true });
  await mkdir(join(pkgDir, 'closeup'), { recursive: true });
  await writeFile(join(pkgDir, 'preview.webp'), 'preview-bytes');
  await writeFile(join(pkgDir, '1', '0-0.webp'), 'tile-bytes');
  await writeFile(join(pkgDir, 'closeup', 'ignored.webp'), 'other-package');

  const files = await collectFiles(pkgDir, ['closeup']);
  assert.deepEqual(Object.keys(files).sort(), ['1/0-0.webp', 'preview.webp']);

  const pkg: TerrainPackage = {
    id: 'sample-base',
    target: 'sample',
    exclude: ['closeup'],
    inputHash: 'abc',
    bakeConfig: { generator: 'test', format: 'webp', quality: 83, tile: 512, pad: 16, levels: [1] },
    archive: { filename: 'sample.tar.gz', url: 'https://example.test/sample.tar.gz', bytes: 10, sha256: '0'.repeat(64) },
    files,
  };

  // Exact match passes and ignores excluded subdirectory
  assert.equal((await verifyPackageFiles(dir, pkg)).ok, true);

  // Extra unexpected file fails
  await writeFile(join(pkgDir, 'extra.webp'), 'stray');
  const extraResult = await verifyPackageFiles(dir, pkg);
  assert.equal(extraResult.ok, false);
  assert.ok(extraResult.errors.some(e => e.includes('unexpected extra file extra.webp')));
  await rm(join(pkgDir, 'extra.webp'));

  // Corrupted file fails
  await writeFile(join(pkgDir, 'preview.webp'), 'corrupted-bytes');
  const corruptResult = await verifyPackageFiles(dir, pkg);
  assert.equal(corruptResult.ok, false);
  assert.ok(corruptResult.errors.some(e => e.includes('hash mismatch for preview.webp')));

  // Missing file fails
  await rm(join(pkgDir, 'preview.webp'));
  const missingResult = await verifyPackageFiles(dir, pkg);
  assert.equal(missingResult.ok, false);
  assert.ok(missingResult.errors.some(e => e.includes('missing file preview.webp')));

  // sha256File returns exact byte count & 64-hex digest
  const rec = await sha256File(join(pkgDir, '1', '0-0.webp'));
  assert.equal(rec.bytes, 'tile-bytes'.length);
  assert.match(rec.sha256, /^[0-9a-f]{64}$/);
});

test('Sinnoh archives restore independently and reject corrupted archives and stale input hashes', async t => {
  const { execFileSync } = await import('node:child_process');
  const { copyFile, readFile } = await import('node:fs/promises');
  const root = await mkdtemp(join(tmpdir(), 'pokeco-sinnoh-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  const terrain = join(root, 'data/terrain');
  const base = join(terrain, 'platinum');
  const close = join(base, 'closeup');
  await mkdir(close, { recursive: true });
  await mkdir(join(root, 'scripts'));
  for (const file of ['sync-terrain.ts', 'node-error.ts'])
    await copyFile(join('scripts', file), join(root, 'scripts', file));
  await writeFile(join(terrain, 'manifest.json'), JSON.stringify({ tile: 512, pad: 16, scenes: {} }));
  const cli = (...args: string[]) => execFileSync(process.execPath, ['scripts/sync-terrain.ts', ...args],
    { cwd: root, stdio: 'pipe' });
  for (const [dir, id, levels] of [[base, 'sinnoh-base', [1,2,4,8]], [close, 'sinnoh-closeup', [16,32]]] as const) {
    await writeFile(join(dir, 'manifest.json'), JSON.stringify({ hash: 'survey', tile: 512, pad: 16, levels }));
    await writeFile(join(dir, 'sample.webp'), id);
  }
  for (const id of ['sinnoh-base', 'sinnoh-closeup'])
    cli('--pack', 'archives', '--package', id, '--tag', 'test');
  const index = join(terrain, 'assets-manifest.json');
  const { packages }: { packages: TerrainPackage[] } = JSON.parse(await readFile(index, 'utf8'));
  assert.deepEqual(packages[0].exclude, ['closeup']);
  assert.deepEqual(Object.keys(packages[0].files), ['manifest.json', 'sample.webp']);
  await rm(base, { recursive: true });
  const restore = (id: string) => cli('--restore', '--archive-dir', 'archives', '--package', id);
  restore('sinnoh-closeup');
  restore('sinnoh-base');
  cli('--check');
  assert.equal(await readFile(join(close, 'sample.webp'), 'utf8'), 'sinnoh-closeup');
  packages[0].inputHash = 'stale';
  await writeFile(index, JSON.stringify({ packages }));
  assert.throws(() => cli('--check'), /Terrain input mismatch/);
  await writeFile(join(root, 'archives', packages[1].archive.filename), 'damaged');
  await rm(close, { recursive: true });
  assert.throws(() => restore('sinnoh-closeup'), /Archive checksum mismatch/);
});
