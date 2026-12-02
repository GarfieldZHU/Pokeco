import { execFileSync } from 'node:child_process';
import { copyFile, mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
function run(command, args) {
  execFileSync(command, args, { cwd: root, stdio: 'inherit' });
}
await mkdir(new URL('../dist/', import.meta.url), { recursive: true });
run('python3', ['scripts/build-web-data.py', 'dist']);
run('cargo', ['build', '--locked', '--release', '--manifest-path', 'crates/world-core/Cargo.toml', '--target', 'wasm32-unknown-unknown', '--target-dir', 'target/atlas']);
for (const [source, output] of [
  ['index.html', 'index.html'], ['web/style.css', 'style.css'],
  ['data/world/atlas.json', 'atlas.json'], ['data/world/terrain.json', 'terrain.json'],
  ['data/world/scenes.json', 'scenes.json'],
  ['LICENSE', 'LICENSE'], ['data/pokeapi/LICENSE.md', 'POKEAPI-LICENSE.md'],
  ['target/atlas/wasm32-unknown-unknown/release/pokeco_world.wasm', 'world.wasm'],
]) {
  await copyFile(new URL(`../${source}`, import.meta.url), new URL(`../dist/${output}`, import.meta.url));
}
for (const module of ['main', 'map', 'scene']) {
  const source = await readFile(new URL(`../web/${module}.ts`, import.meta.url), 'utf8');
  const output = stripTypeScriptTypes(source, { mode: 'strip' });
  await writeFile(new URL(`../dist/${module}.js`, import.meta.url), output);
}
