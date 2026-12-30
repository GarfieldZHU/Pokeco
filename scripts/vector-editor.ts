import { execFile } from 'node:child_process';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs, promisify } from 'node:util';
import { hasErrorCode } from './node-error.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';
import { EditorWasmEngine } from '../typescript/editor-wasm.ts';
import type { MapOverrideV1 } from '../typescript/map-override.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const UI_DIR = fileURLToPath(new URL('./vector-editor/', import.meta.url));
const DEFAULT_DIST = join(ROOT, 'dist');
const DEFAULT_OVERRIDES = join(ROOT, 'data', 'overrides');
const DEFAULT_EDITOR_WASM = join(ROOT, 'target', 'wasm32-unknown-unknown', 'atlas', 'pokeco_editor.wasm');

const SHEET_ID = /^[a-z0-9-]+$/;
const runFile = promisify(execFile);

/**
 * Always invokes incremental `cargo build --locked` so the editor never serves a stale Wasm binary.
 */
export async function ensureEditorWasm(wasmPath = DEFAULT_EDITOR_WASM): Promise<string> {
  if (wasmPath === DEFAULT_EDITOR_WASM) {
    await runFile('cargo', [
      'build', '--locked', '--package', 'pokeco-editor', '--lib',
      '--target', 'wasm32-unknown-unknown', '--profile', 'atlas', '--target-dir', 'target',
    ], { cwd: ROOT });
  }
  return wasmPath;
}

async function readJsonBody(request: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of request) {
    const buf = chunk as Buffer;
    total += buf.length;
    if (total > 2 * 1024 * 1024) throw new Error('Payload too large');
    chunks.push(buf);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function sendJson(response: ServerResponse, status: number, body: unknown): void {
  response.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

export async function vectorEditorServer(options: { distDir?: string; overridesDir?: string; wasmPath?: string } = {}) {
  const distDir = resolve(options.distDir ?? DEFAULT_DIST);
  const overridesDir = resolve(options.overridesDir ?? DEFAULT_OVERRIDES);
  const wasmPath = await ensureEditorWasm(options.wasmPath ? resolve(options.wasmPath) : DEFAULT_EDITOR_WASM);

  const release = JSON.parse(await readFile(join(distDir, 'release.json'), 'utf8')) as { assets: string };
  const assetsDir = join(distDir, release.assets);
  const renderer = JSON.parse(await readFile(join(assetsDir, 'renderer.json'), 'utf8')) as {
    worldSheets: Array<{ id: string; sheet: RegionalSheet }>;
    townBuildings?: TownExterior[];
  };
  const sheets = new Map(renderer.worldSheets.map(item => [item.id, item.sheet]));
  const towns = renderer.townBuildings ?? [];

  const html = await readFile(join(UI_DIR, 'index.html'));
  const css = await readFile(join(UI_DIR, 'editor.css'));
  const editorWasmBuf = await readFile(wasmPath);
  const validator = await EditorWasmEngine.fromBytes(
    new Uint8Array(editorWasmBuf.buffer.slice(editorWasmBuf.byteOffset, editorWasmBuf.byteOffset + editorWasmBuf.byteLength)),
  );
  const editorJs = stripTypeScriptTypes(await readFile(join(UI_DIR, 'editor.ts'), 'utf8'), { mode: 'strip' })
    .replaceAll('../../typescript/map-override.ts', '/map-override.js')
    .replaceAll('../../typescript/editor-wasm.ts', '/editor-wasm.js');
  const overrideJs = stripTypeScriptTypes(await readFile(join(ROOT, 'typescript', 'map-override.ts'), 'utf8'), { mode: 'strip' });
  const wasmBridgeJs = stripTypeScriptTypes(await readFile(join(ROOT, 'typescript', 'editor-wasm.ts'), 'utf8'), { mode: 'strip' });

  return createServer(async (request, response) => {
    try {
      const url = new URL(request.url ?? '/', 'http://127.0.0.1');
      const { pathname } = url;

      if (request.method === 'GET' && pathname === '/favicon.ico') {
        response.writeHead(204).end();
        return;
      }
      if (request.method === 'GET' && pathname === '/') {
        response.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }).end(html);
        return;
      }
      if (request.method === 'GET' && pathname === '/editor.css') {
        response.writeHead(200, { 'Content-Type': 'text/css; charset=utf-8' }).end(css);
        return;
      }
      if (request.method === 'GET' && pathname === '/editor.js') {
        response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(editorJs);
        return;
      }
      if (request.method === 'GET' && pathname === '/map-override.js') {
        response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(overrideJs);
        return;
      }
      if (request.method === 'GET' && pathname === '/editor-wasm.js') {
        response.writeHead(200, { 'Content-Type': 'text/javascript; charset=utf-8' }).end(wasmBridgeJs);
        return;
      }
      if (request.method === 'GET' && pathname === '/editor.wasm') {
        response.writeHead(200, { 'Content-Type': 'application/wasm' }).end(editorWasmBuf);
        return;
      }
      if (request.method === 'GET' && pathname === '/api/sheets') {
        const list = [...sheets.entries()].map(([id, sheet]) => ({
          id,
          edition: sheet.edition,
          size: sheet.size,
          places: sheet.places.length,
          segments: sheet.segments.length,
        }));
        sendJson(response, 200, { sheets: list });
        return;
      }

      const sheetMatch = /^\/api\/sheet\/([a-z0-9-]+)$/.exec(pathname);
      if (request.method === 'GET' && sheetMatch) {
        const id = sheetMatch[1];
        const sheet = sheets.get(id);
        if (!sheet) { sendJson(response, 404, { error: `Unknown sheet: ${id}` }); return; }
        let override: MapOverrideV1 | null = null;
        try {
          const raw = JSON.parse(await readFile(join(overridesDir, `${id}.override.json`), 'utf8'));
          if (validator.validateOverride(raw) && raw.sheetId === id) override = raw;
        } catch (error) {
          if (!hasErrorCode(error, 'ENOENT')) throw error;
        }
        sendJson(response, 200, {
          sheet,
          towns: towns.filter(t => t.sheetId === id),
          override,
        });
        return;
      }

      const overrideMatch = /^\/api\/override\/([a-z0-9-]+)$/.exec(pathname);
      if (request.method === 'POST' && overrideMatch) {
        const id = overrideMatch[1];
        if (!SHEET_ID.test(id) || !sheets.has(id)) {
          sendJson(response, 404, { error: `Unknown sheet: ${id}` });
          return;
        }
        const payload = await readJsonBody(request);
        if (!validator.validateOverride(payload) || payload.sheetId !== id) {
          sendJson(response, 400, { error: 'Invalid MapOverrideV1 payload' });
          return;
        }
        await mkdir(overridesDir, { recursive: true });
        const outputPath = join(overridesDir, `${id}.override.json`);
        const normalized: MapOverrideV1 = { ...payload, updatedAt: new Date().toISOString() };
        await writeFile(outputPath, JSON.stringify(normalized, null, 2) + '\n');
        sendJson(response, 200, { saved: `data/overrides/${id}.override.json`, override: normalized });
        return;
      }

      response.writeHead(404).end('Not found');
    } catch (error) {
      sendJson(response, 500, { error: error instanceof Error ? error.message : String(error) });
    }
  });
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values } = parseArgs({
    options: {
      port: { type: 'string', default: '4182' },
      dist: { type: 'string' },
      overrides: { type: 'string' },
    },
  });
  const server = await vectorEditorServer({ distDir: values.dist, overridesDir: values.overrides });
  const port = Number(values.port);
  server.listen(port, '127.0.0.1', () => {
    console.log(`Pokéco vector map editor (Rust Wasm engine) running at http://127.0.0.1:${port}/`);
    console.log('Source data under data/world/ is read-only. Edits save to data/overrides/<sheet>.override.json.');
  });
}
