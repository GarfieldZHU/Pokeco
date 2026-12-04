import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAtlasCatalog, writeAtlasDiscovery } from './build-atlas-api.ts';
import { writeMapInventory } from './build-map-inventory.ts';
import { writePokedex } from './build-pokedex.ts';
import { publishWebRelease } from './web-release.ts';

const root = new URL('../', import.meta.url);
const outputDir = fileURLToPath(new URL('dist/', root));
const wasmTarget = 'wasm32-unknown-unknown';
const cwd = fileURLToPath(root);
const assets = await mkdtemp(join(tmpdir(), 'pokeco-web-'));
try {
  const atlas = execFileSync('cargo', [
    'run', '--quiet', '--locked', '--package', 'pokeco-world', '--bin', 'build-atlas', '--', 'data/world', assets,
  ], { cwd });
  const snapshot = new URL('data/pokeapi/', root);
  const atlasData = JSON.parse(atlas.toString());
  await Promise.all([
    writePokedex(snapshot, assets),
    writeMapInventory(snapshot, assets, atlasData),
  ]);
  execFileSync('cargo', [
    'build', '--locked', '--package', 'pokeco-world', '--lib', '--profile', 'atlas',
    '--target', wasmTarget, '--target-dir', 'target',
  ], { cwd, stdio: 'inherit' });
  for (const [source, output] of [
    ['web/style.css', 'style.css'], ['web/pokeco-mark.png', 'pokeco-mark.png'],
    ['data/world/terrain.json', 'terrain.json'],
    ['data/world/scenes.json', 'scenes.json'],
    [`target/${wasmTarget}/atlas/pokeco_world.wasm`, 'world.wasm'],
  ]) {
    await copyFile(new URL(source, root), join(assets, output));
  }
  await writeFile(join(assets, 'atlas.json'), atlas);
  await buildAtlasCatalog(assets, atlasData, JSON.parse(await readFile(join(assets, 'scenes.json'), 'utf8')), new URL('data/world/', root));
  const compiler = createRequire(import.meta.url).resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [compiler, '--declaration', '--emitDeclarationOnly', '--strict',
    '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', 'Bundler',
    '--lib', 'ES2024,DOM,DOM.Iterable', '--rootDir', 'typescript', '--outDir', join(assets, 'types'), 'typescript/api.ts',
  ], { cwd, stdio: 'inherit' });
  for (const file of (await readdir(new URL('typescript/', root))).filter(name => name.endsWith('.ts')).sort()) {
    const module = file.slice(0, -3);
    const source = await readFile(new URL(`typescript/${file}`, root), 'utf8');
    const output = stripTypeScriptTypes(source, { mode: 'strip' });
    await writeFile(join(assets, `${module}.js`), output);
  }
  const template = await readFile(new URL('web/index.html', root), 'utf8');
  const assetRoot = await publishWebRelease(assets, outputDir, template, process.env.GITHUB_SHA ?? null);
  await writeAtlasDiscovery(outputDir, assetRoot);
  const example = await readFile(new URL('web/atlas-example.html', root), 'utf8');
  await writeFile(join(outputDir, 'atlas-example.html'), example.replaceAll('__POKECO_ASSETS__', assetRoot));
  for (const [source, output] of [['LICENSE', 'LICENSE'], ['data/pokeapi/LICENSE.md', 'POKEAPI-LICENSE.md']]) {
    await copyFile(new URL(source, root), join(outputDir, output));
  }
} finally {
  await rm(assets, { recursive: true, force: true });
}
