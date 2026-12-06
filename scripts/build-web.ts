import { execFileSync } from 'node:child_process';
import { copyFile, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildAtlasCatalog, writeAtlasDiscovery } from './build-atlas-api.ts';
import { writeMapInventory } from './build-map-inventory.ts';
import { writePokedex } from './build-pokedex.ts';
import { writeMapData } from './build-map-data.ts';
import { writeEncounters } from './build-encounters.ts';
import { publishWebRelease } from './web-release.ts';

const root = new URL('../', import.meta.url);
const outputDir = fileURLToPath(new URL('dist/', root));
const wasmTarget = 'wasm32-unknown-unknown';
const cwd = fileURLToPath(root);
const assets = await mkdtemp(join(tmpdir(), 'pokeco-web-'));
const require = createRequire(import.meta.url);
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
  await Promise.all([
    writeEncounters(snapshot, assets, atlasData),
    writeMapData(assets, new URL('data/world/', root), atlasData),
  ]);
  const compiler = require.resolve('typescript/bin/tsc');
  execFileSync(process.execPath, [compiler, '--declaration', '--emitDeclarationOnly', '--strict',
    '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', 'Bundler',
    '--lib', 'ES2024,DOM,DOM.Iterable', '--rootDir', 'typescript', '--outDir', join(assets, 'types'), 'typescript/api.ts',
  ], { cwd, stdio: 'inherit' });
  const ts = require('typescript') as typeof import('typescript');
  const imports = new Map<string, string[]>();
  for (const file of (await readdir(new URL('typescript/', root))).filter(name => name.endsWith('.ts')).sort()) {
    const module = file.slice(0, -3);
    const source = await readFile(new URL(`typescript/${file}`, root), 'utf8');
    const output = stripTypeScriptTypes(source, { mode: 'strip' });
    const filename = module + '.js';
    const moduleSource = ts.createSourceFile(filename, output, ts.ScriptTarget.ESNext, false, ts.ScriptKind.JS);
    imports.set(filename, moduleSource.statements.flatMap(statement => {
      const specifier = ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement) ? statement.moduleSpecifier : undefined;
      return specifier && ts.isStringLiteral(specifier) && /^\.\/[\w-]+\.js$/.test(specifier.text)
        ? [specifier.text.slice(2)] : [];
    }));
    await writeFile(join(assets, filename), output);
  }
  const preload = new Set(['main.js']);
  for (const filename of preload) {
    for (const dependency of imports.get(filename) ?? []) preload.add(dependency);
  }
  preload.delete('main.js');
  const template = (await readFile(new URL('web/index.html', root), 'utf8')).replace('<!-- module preloads -->',
    [...preload].map(name => `<link rel="modulepreload" href="./__POKECO_ASSETS__/${name}">`).join('\n  '));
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
