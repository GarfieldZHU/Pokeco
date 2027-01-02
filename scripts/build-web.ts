import { writeTerrainArchives } from './build-terrain-archives.ts';
import { writeRoads } from './build-roads.ts';
import { build, transform } from 'esbuild';
import { terrainRoot } from './sheet-input.ts';
import { writeTerrainFields } from './build-terrain-fields.ts';
import { execFile, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { terrainProfile } from '../typescript/terrain-style.ts';
import type { TileScene } from '../typescript/scene.ts';
import { copyFile, cp, mkdtemp, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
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
  const execFileAsync = promisify(execFile);
  await Promise.all([
    writePokedex(snapshot, assets),
    writeMapInventory(snapshot, assets, atlasData),
    execFileAsync('cargo', [
      'build', '--locked', '--package', 'pokeco-world', '--lib', '--no-default-features',
      '--profile', 'atlas', '--target', wasmTarget, '--target-dir', 'target',
    ], { cwd }),
  ]);
  for (const [source, output] of [
    ['web/pokeco-mark.webp', 'pokeco-mark.webp'],
    ['web/pokeco-favicon.png', 'pokeco-favicon.png'],
    ['data/world/terrain.json', 'terrain.json'],
    ['data/world/scenes.json', 'scenes.json'],
    [`target/${wasmTarget}/atlas/pokeco_world.wasm`, 'world.wasm'],
  ]) {
    await copyFile(new URL(source, root), join(assets, output));
  }
  const css = await readFile(new URL('web/style.css', root), 'utf8');
  await writeFile(join(assets, 'style.css'), (await transform(css, { loader: 'css', minify: true })).code);
  await writeFile(join(assets, 'atlas.json'), atlas);
  const scenes: TileScene[] = JSON.parse(await readFile(join(assets, 'scenes.json'), 'utf8'));
  const style = JSON.parse(await readFile(new URL('data/world/terrain-style.json', root), 'utf8'));
  const { version, tile, pad, scenes: hashes } = JSON.parse(await readFile(new URL('data/terrain/manifest.json', root), 'utf8'));
  if (version !== 1 || tile !== 512 || pad !== 16) throw new Error('Unknown scene texture format');
  for (const [id, hash] of Object.entries(hashes)) {
    const scene = scenes.find(item => item.id === id);
    if (!scene) throw new Error('Unknown terrain scene ' + id);
    const { coast, contour } = terrainProfile(style, 'scene:' + id);
    const input = JSON.stringify([scene.edition, scene.size, scene.layers.filter(layer => layer.terrain !== 'roof'), coast, contour]);
    if (createHash('sha256').update(input).digest('hex') !== hash) {
      const message = 'Rebake terrain or remove stale manifest entry for ' + id;
      if (process.env.CI) throw new Error(message);
      console.warn(message + ' (falling back to vectors locally).');
      continue;
    }
    const sourceDir = new URL('data/terrain/' + id, root);
    try {
      await cp(sourceDir, join(assets, 'terrain', id), { recursive: true });
      scene.texture = { version, tile, pad };
    } catch (error) {
      const message = `Missing terrain assets for ${id}. Run node scripts/sync-terrain.ts --restore.`;
      if (process.env.CI) throw new Error(message, { cause: error });
      console.warn(message + ' Using vectors locally.');
    }
  }
  const terrainDirectory = terrainRoot;
  const applyOverrides = process.argv.includes('--overrides') || process.env.POKECO_OVERRIDES === '1';
  await buildAtlasCatalog(assets, atlasData, scenes, new URL('data/world/', root), terrainDirectory, { applyOverrides });
  await cp(new URL('data/buildings/', root), join(assets, 'buildings'), { recursive: true });
  await writeTerrainFields(assets);
  await writeTerrainArchives(assets);
  await writeRoads(assets);
  await Promise.all([
    writeEncounters(snapshot, assets, atlasData),
    writeMapData(assets, new URL('data/world/', root), atlasData),
  ]);
  const compiler = join(require.resolve('typescript/package.json'), '..', 'bin', 'tsc');
  execFileSync(process.execPath, [compiler, '--ignoreConfig', '--declaration', '--emitDeclarationOnly', '--strict',
    '--target', 'ES2022', '--module', 'ESNext', '--moduleResolution', 'Bundler',
    '--lib', 'ES2024,DOM,DOM.Iterable', '--rootDir', 'typescript', '--outDir', join(assets, 'types'), 'typescript/api.ts',
  ], { cwd, stdio: 'inherit' });
  // Share the atlas engine across the demo and SDK. Preserve named entry URLs
  // for opt-in renderers and keep dynamic imports out of the first paint.
  // Direct module imports and the SDK must share the same AtlasError constructor.
  const entries = new Set(['main', 'api', 'vegetation', 'terrain-archive', 'atlas-types', 'atlas-frame', 'gpu-terrain', 'terrain-effects', 'gpu-sprites',
    'pokedex-app', 'pokedex-detail', 'dex-narration', 'roads', 'encounters', 'route-planning']);
  const { metafile } = await build({
    absWorkingDir: cwd, entryPoints: [...entries].map(name => 'typescript/' + name + '.ts'),
    outdir: assets, bundle: true, splitting: true, metafile: true,
    format: 'esm', target: 'esnext', minify: true, charset: 'utf8',
  });
  const imports = new Map(Object.entries(metafile.outputs).map(([file, record]) => [
    basename(file), record.imports.filter(edge => edge.kind === 'import-statement').map(edge => basename(edge.path)),
  ]));
  // The editor, review tools and direct module consumers still use stable filenames.
  for (const file of (await readdir(new URL('typescript/', root))).filter(name => name.endsWith('.ts')).sort()) {
    const module = file.slice(0, -3);
    if (entries.has(module)) continue;
    const source = await readFile(new URL(`typescript/${file}`, root), 'utf8');
    const stripped = stripTypeScriptTypes(source, { mode: 'strip' });
    const { code } = await transform(stripped, { format: 'esm', target: 'esnext', minify: true, keepNames: true });
    await writeFile(join(assets, module + '.js'), code);
  }
  const preload = new Set(['main.js']);
  for (const filename of preload) {
    for (const dependency of imports.get(filename) ?? []) preload.add(dependency);
  }
  preload.delete('main.js');
  const template = (await readFile(new URL('web/index.html', root), 'utf8')).replace(/^ +(?=<)/gm, '').replace('<!-- module preloads -->',
    [...preload].map(name => `<link rel="modulepreload" href="./__POKECO_ASSETS__/${name}">`).join('\n  '));
  const assetRoot = await publishWebRelease(assets, outputDir, template, process.env.GITHUB_SHA ?? null);
  await writeAtlasDiscovery(outputDir, assetRoot);
  const review = await readFile(new URL('web/sinnoh-review.html', root), 'utf8');
  await writeFile(join(outputDir, 'sinnoh-review.html'), review.replaceAll('__POKECO_ASSETS__', assetRoot));
  const example = await readFile(new URL('web/atlas-example.html', root), 'utf8');
  await writeFile(join(outputDir, 'atlas-example.html'), example.replaceAll('__POKECO_ASSETS__', assetRoot));
  for (const [source, output] of [['LICENSE', 'LICENSE'], ['TERRAIN-LICENSES.txt', 'TERRAIN-LICENSES.txt'], ['data/pokeapi/LICENSE.md', 'POKEAPI-LICENSE.md']]) {
    await copyFile(new URL(source, root), join(outputDir, output));
  }
} finally {
  await rm(assets, { recursive: true, force: true });
}
