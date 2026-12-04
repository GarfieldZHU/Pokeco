import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
  await writePokedex(new URL('data/pokeapi/', root), join(assets, 'pokedex.json'));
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
  for (const module of ['main', 'map', 'map-gestures', 'regional', 'regional-terrain', 'scene']) {
    const source = await readFile(new URL(`typescript/${module}.ts`, root), 'utf8');
    const output = stripTypeScriptTypes(source, { mode: 'strip' });
    await writeFile(join(assets, `${module}.js`), output);
  }
  const template = await readFile(new URL('web/index.html', root), 'utf8');
  await publishWebRelease(assets, outputDir, template, process.env.GITHUB_SHA ?? null);
  for (const [source, output] of [['LICENSE', 'LICENSE'], ['data/pokeapi/LICENSE.md', 'POKEAPI-LICENSE.md']]) {
    await copyFile(new URL(source, root), join(outputDir, output));
  }
} finally {
  await rm(assets, { recursive: true, force: true });
}
