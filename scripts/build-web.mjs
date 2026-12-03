import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';
import { writePokedex } from './build-pokedex.mjs';

const root = new URL('../', import.meta.url);
const outputDir = new URL('dist/', root);
const wasmTarget = 'wasm32-unknown-unknown';
const cwd = fileURLToPath(root);
const atlas = execFileSync('cargo', [
  'run', '--quiet', '--locked', '--package', 'pokeco-world', '--bin', 'build-atlas', '--', 'data/world', fileURLToPath(outputDir),
], { cwd });
await mkdir(outputDir, { recursive: true });
await writePokedex(new URL('data/pokeapi/', root), new URL('pokedex.json', outputDir));
execFileSync('cargo', [
  'build', '--locked', '--package', 'pokeco-world', '--lib', '--profile', 'atlas',
  '--target', wasmTarget, '--target-dir', 'target',
], { cwd, stdio: 'inherit' });
for (const [source, output] of [
  ['web/index.html', 'index.html'], ['web/style.css', 'style.css'], ['web/pokeco-mark.png', 'pokeco-mark.png'],
  ['data/world/terrain.json', 'terrain.json'],
  ['data/world/scenes.json', 'scenes.json'],
  ['LICENSE', 'LICENSE'], ['data/pokeapi/LICENSE.md', 'POKEAPI-LICENSE.md'],
  [`target/${wasmTarget}/atlas/pokeco_world.wasm`, 'world.wasm'],
]) {
  await copyFile(new URL(source, root), new URL(output, outputDir));
}
await writeFile(new URL('atlas.json', outputDir), atlas);
for (const module of ['main', 'map', 'map-gestures', 'regional', 'regional-terrain', 'scene']) {
  const source = await readFile(new URL(`typescript/${module}.ts`, root), 'utf8');
  const output = stripTypeScriptTypes(source, { mode: 'strip' });
  await writeFile(new URL(`${module}.js`, outputDir), output);
}
