import { createServer } from 'node:http';
import { readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import type { ViewMetadata } from '../typescript/atlas-types.ts';
import type { TileScene } from '../typescript/scene.ts';
import { applyScenePatch, sceneIds, type EditorRelease, type ReleaseRef, type ScenePatch } from './atlas-editor/model.ts';

const source = new URL('./atlas-editor/', import.meta.url);
const defaultRelease = new URL('../dist/', import.meta.url);

export async function loadEditorRelease(base: URL, expected?: string): Promise<EditorRelease> {
  const json = async <T>(file: string): Promise<T> => {
    const url = new URL(file, base);
    if (url.protocol === 'file:') return JSON.parse(await readFile(url, 'utf8')) as T;
    const response = await fetch(url);
    if (!response.ok) throw new Error(`${response.status} loading ${url}`);
    return await response.json() as T;
  };
  const release = await json<ReleaseRef>('release.json');
  if (!/^assets\/[a-f0-9]{24}$/.test(release.assets) || (expected && release.commit !== expected)
    || (base.protocol !== 'file:' && !expected)) throw new Error('The release does not match the pinned commit.');
  const [scenes, views] = await Promise.all([
    json<TileScene[]>(release.assets + '/scenes.json'), json<ViewMetadata[]>(release.assets + '/views.json'),
  ]);
  const results = sceneIds.map(sceneId => {
    const scene = scenes.find(entry => entry.id === sceneId);
    const view = views.find(entry => entry.view.kind === 'scene' && entry.view.sceneId === sceneId);
    if (!scene || !view) throw new Error('The release is missing ' + sceneId);
    return { scene, view };
  });
  return { release, scenes: results };
}

export async function editorServer(release: EditorRelease, library: URL) {
  const files = new Map<string, { type: string; body: string | Buffer }>([
    ['/', { type: 'text/html; charset=utf-8', body: await readFile(new URL('index.html', source)) }],
    ['/editor.css', { type: 'text/css; charset=utf-8', body: await readFile(new URL('editor.css', source)) }],
    ['/atlas.json', { type: 'application/json', body: JSON.stringify(release) }],
  ]);
  for (const [target, input] of [['/editor.js', 'editor.ts'], ['/model.js', 'model.ts']]) {
    files.set(target, { type: 'text/javascript; charset=utf-8',
      body: stripTypeScriptTypes(await readFile(new URL(input, source), 'utf8'), { mode: 'strip' }) });
  }
  for (const [file, type] of [['ol.js', 'text/javascript'], ['ol.css', 'text/css']]) {
    files.set('/' + file, { type, body: await readFile(new URL(file, library)) });
  }
  return createServer((request, response) => {
    if (request.method !== 'GET') { response.writeHead(405).end(); return; }
    const file = files.get(request.url ?? '/');
    if (!file) { response.writeHead(404).end(); return; }
    response.writeHead(200, { 'Content-Type': file.type }).end(file.body);
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({ options: {
    release: { type: 'string' }, commit: { type: 'string' }, 'ol-dir': { type: 'string' },
    apply: { type: 'string' }, output: { type: 'string' }, world: { type: 'string' }, port: { type: 'string', default: '4180' },
  } });
  const directory = (value: string) => pathToFileURL(resolve(value) + sep);
  const base = values.release
    ? values.release.startsWith('https://') ? new URL(values.release.replace(/\/?$/, '/')) : directory(values.release)
    : defaultRelease;
  const release = await loadEditorRelease(base, values.commit);
  if (values.apply) {
    if (!values.output) throw new Error('Specify a path for the patched scenes with --output.');
    const output = resolve(values.output);
    const world = values.world ? directory(values.world) : new URL('../data/world/', import.meta.url);
    const authored = JSON.parse(await readFile(new URL('scenes.json', world), 'utf8')) as TileScene[];
    const patch = JSON.parse(await readFile(values.apply, 'utf8')) as ScenePatch;
    await writeFile(output, JSON.stringify(applyScenePatch(release, authored, patch), null, 2) + '\n', { flag: 'wx' });
  } else {
    if (!values['ol-dir']) throw new Error('Specify the directory with OpenLayers JS and CSS using --ol-dir.');
    const server = await editorServer(release, directory(values['ol-dir']));
    server.listen(Number(values.port), '127.0.0.1', () => console.log(`Pokéco atlas editor at http://127.0.0.1:${values.port}/`));
  }
}
