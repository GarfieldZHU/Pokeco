import { execFile, spawn } from 'node:child_process';
import { access, copyFile, mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { promisify } from 'node:util';
import { EditorWasmEngine } from '../typescript/editor-wasm.ts';
import type { MapOverrideV1 } from '../typescript/map-override.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';
import { hasErrorCode } from './node-error.ts';
import { ensureEditorWasm } from './vector-editor.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const DEFAULT_DIST = join(ROOT, 'dist');
const DEFAULT_OVERRIDES = join(ROOT, 'data', 'overrides');
const runFile = promisify(execFile);

function runInherit(cmd: string, args: string[], env: NodeJS.ProcessEnv = process.env): Promise<void> {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(cmd, args, { cwd: ROOT, stdio: 'inherit', env });
    child.on('error', reject);
    child.on('exit', code => {
      if (code === 0) resolvePromise();
      else reject(new Error(`${cmd} ${args.join(' ')} exited with code ${code ?? 'null'}`));
    });
  });
}

export function resolveOverrideFile(input: string, overridesDir = DEFAULT_OVERRIDES): string {
  if (/^[a-z0-9-]+$/.test(input)) return join(overridesDir, `${input}.override.json`);
  return resolve(input);
}

export async function listOverrideFiles(overridesDir = DEFAULT_OVERRIDES): Promise<string[]> {
  const entries = await readdir(overridesDir).catch(error => {
    if (hasErrorCode(error, 'ENOENT')) return [] as string[];
    throw error;
  });
  return entries.filter(name => name.endsWith('.override.json')).sort();
}

export async function loadValidatorEngine(): Promise<EditorWasmEngine> {
  const wasmPath = await ensureEditorWasm();
  const buf = await readFile(wasmPath);
  return EditorWasmEngine.fromBytes(
    new Uint8Array(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength)),
  );
}

export async function checkOverrides(options: { distDir?: string; overridesDir?: string } = {}): Promise<{
  checked: number;
  summaries: string[];
}> {
  const distDir = resolve(options.distDir ?? DEFAULT_DIST);
  const overridesDir = resolve(options.overridesDir ?? DEFAULT_OVERRIDES);
  const files = await listOverrideFiles(overridesDir);
  if (files.length === 0) {
    return { checked: 0, summaries: ['No *.override.json files found in data/overrides/.'] };
  }

  const engine = await loadValidatorEngine();
  let sheets: Map<string, RegionalSheet> | null = null;
  let towns: TownExterior[] = [];
  try {
    const release = JSON.parse(await readFile(join(distDir, 'release.json'), 'utf8')) as { assets: string };
    const renderer = JSON.parse(await readFile(join(distDir, release.assets, 'renderer.json'), 'utf8')) as {
      worldSheets: Array<{ id: string; sheet: RegionalSheet }>;
      townBuildings?: TownExterior[];
    };
    sheets = new Map(renderer.worldSheets.map(item => [item.id, item.sheet]));
    towns = renderer.townBuildings ?? [];
  } catch (error) {
    if (!hasErrorCode(error, 'ENOENT')) throw error;
  }

  const summaries: string[] = [];
  for (const file of files) {
    const expectedSheetId = file.slice(0, -'.override.json'.length);
    const fullPath = join(overridesDir, file);
    const parsed = JSON.parse(await readFile(fullPath, 'utf8'));
    if (!engine.validateOverride(parsed) || parsed.sheetId !== expectedSheetId) {
      throw new Error(`Invalid MapOverrideV1 schema in ${file}`);
    }
    const override = parsed as MapOverrideV1;
    if (sheets) {
      const sheet = sheets.get(expectedSheetId);
      if (!sheet) throw new Error(`Unknown sheetId "${expectedSheetId}" in ${file}`);
      engine.loadSession(expectedSheetId, sheet, towns.filter(t => t.sheetId === expectedSheetId), override);
    }
    const p = override.places?.length ?? 0;
    const r = override.routes?.length ?? 0;
    const b = override.buildings?.length ?? 0;
    const t = override.buildingTypes?.length ?? 0;
    summaries.push(`✓ ${file} (places: ${p}, routes: ${r}, buildings: ${b}, customTypes: ${t})`);
  }
  return { checked: files.length, summaries };
}

export async function exportOverride(
  sheetOrFile: string,
  outFile?: string,
  options: { overridesDir?: string } = {},
): Promise<{ source: string; destination: string; override: MapOverrideV1 }> {
  const overridesDir = resolve(options.overridesDir ?? DEFAULT_OVERRIDES);
  const source = resolveOverrideFile(sheetOrFile, overridesDir);
  const raw = JSON.parse(await readFile(source, 'utf8'));
  const engine = await loadValidatorEngine();
  if (!engine.validateOverride(raw)) {
    throw new Error(`Invalid MapOverrideV1 file: ${source}`);
  }
  const normalized: MapOverrideV1 = { ...raw, updatedAt: new Date().toISOString() };
  const destination = resolve(outFile ?? `${normalized.sheetId}.override.export.json`);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify(normalized, null, 2) + '\n');
  return { source, destination, override: normalized };
}

async function ensureDistReady(): Promise<void> {
  try {
    await access(join(DEFAULT_DIST, 'release.json'));
  } catch {
    console.log('dist/ not found — running initial build first...');
    await runInherit(process.execPath, ['scripts/build-web.ts']);
  }
}

async function main(): Promise<void> {
  const [command, ...rest] = process.argv.slice(2);
  if (!command || command === 'help' || command === '--help') {
    console.log([
      'Pokéco Vector Map Editor CLI shortcuts:',
      '  pnpm run editor                                 Build dist/ if needed & launch editor UI',
      '  pnpm run editor:preview                         Build dist/ with --overrides & launch preview',
      '  pnpm run editor:check                           Validate all data/overrides/*.override.json via Rust Wasm',
      '  pnpm run editor:export                          List saved overrides',
      '  pnpm run editor:export -- <sheet> [out.json]    Validate & export a standalone override JSON',
      '  pnpm run editor:merge -- <sheet> [--write]      Dry-run or merge override into data/world/ via Rust CLI',
    ].join('\n'));
    return;
  }

  if (command === 'start') {
    await ensureDistReady();
    await runInherit(process.execPath, ['scripts/vector-editor.ts', ...rest]);
    return;
  }

  if (command === 'preview') {
    await runInherit(process.execPath, ['scripts/build-web.ts', '--overrides']);
    await runInherit(process.execPath, ['scripts/preview.ts', ...rest]);
    return;
  }

  if (command === 'check') {
    const result = await checkOverrides();
    for (const line of result.summaries) console.log(line);
    return;
  }

  if (command === 'export') {
    const [target, outFile] = rest;
    if (!target) {
      const result = await checkOverrides();
      for (const line of result.summaries) console.log(line);
      if (result.checked > 0) {
        console.log('Tip: pass a sheet ID to export, e.g. `pnpm run editor:export -- hgss ./hgss.override.json`');
      }
      return;
    }
    const exported = await exportOverride(target, outFile);
    console.log(`Exported validated override ${exported.override.sheetId} -> ${exported.destination}`);
    return;
  }

  if (command === 'merge') {
    const positional = rest.find(arg => !arg.startsWith('-'));
    if (!positional) {
      console.error('Usage: pnpm run editor:merge -- <sheetId | path/to/override.json> [--write]');
      process.exit(1);
    }
    const overridePath = resolveOverrideFile(positional);
    const flags = rest.filter(arg => arg !== positional);
    await runInherit('cargo', [
      'run', '--locked', '-p', 'pokeco-editor', '--bin', 'apply-override', '--',
      overridePath, ...flags,
    ]);
    return;
  }

  if (command === 'import') {
    const [filePath] = rest;
    if (!filePath) {
      console.error('Usage: node scripts/editor-cli.ts import <path/to/sheet.override.json>');
      process.exit(1);
    }
    const resolved = resolve(filePath);
    const parsed = JSON.parse(await readFile(resolved, 'utf8'));
    const engine = await loadValidatorEngine();
    if (!engine.validateOverride(parsed)) {
      throw new Error(`Invalid MapOverrideV1 file: ${resolved}`);
    }
    await mkdir(DEFAULT_OVERRIDES, { recursive: true });
    const destination = join(DEFAULT_OVERRIDES, `${parsed.sheetId}.override.json`);
    await copyFile(resolved, destination);
    console.log(`Imported override into data/overrides/${parsed.sheetId}.override.json`);
    return;
  }

  // Fallback check if unknown command
  const { stdout } = await runFile(process.execPath, ['scripts/editor-cli.ts', '--help'], { cwd: ROOT });
  console.error(`Unknown editor command: ${command}\n\n${stdout}`);
  process.exit(1);
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  await main();
}
