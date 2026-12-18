import { readFile, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';
import { validateMapOverride, type MapOverrideV1 } from '../typescript/map-override.ts';
import type { Point } from '../typescript/atlas-types.ts';

const ROOT = fileURLToPath(new URL('../', import.meta.url));
const WORLD_DIR = join(ROOT, 'data', 'world');

type LayoutFile = {
  nodes: Record<string, Point>;
  overrides?: Array<{ feature: string; from: string; to: string; via: Point[]; offshore_only?: boolean }>;
  [key: string]: unknown;
};

type TownBuildingFile = {
  towns: Array<{
    sheetId: string;
    townId: string;
    buildings: Array<{
      id: string;
      kind: string;
      center: Point;
      size: Point;
      source: string;
      names: { zh: string; en: string; ja?: string };
    }>;
    [key: string]: unknown;
  }>;
  [key: string]: unknown;
};

export async function applyOverrideToWorldSource(
  overridePath: string,
  options: { worldDir?: string; write?: boolean } = {},
): Promise<{ sheetId: string; summary: string[] }> {
  const worldDir = resolve(options.worldDir ?? WORLD_DIR);
  const raw = JSON.parse(await readFile(resolve(overridePath), 'utf8'));
  if (!validateMapOverride(raw)) throw new Error(`Invalid MapOverrideV1 file: ${overridePath}`);
  const override: MapOverrideV1 = raw;
  const sheetId = override.sheetId;
  const summary: string[] = [];

  // 1. Update regional-layouts/<sheetId>.json (place node positions)
  const layoutPath = join(worldDir, 'regional-layouts', `${sheetId}.json`);
  const layout = JSON.parse(await readFile(layoutPath, 'utf8')) as LayoutFile;
  let layoutChanged = false;
  for (const patch of override.places ?? []) {
    if (patch.op === 'move' && patch.cell && Object.hasOwn(layout.nodes, patch.id)) {
      const prev = layout.nodes[patch.id];
      const next: Point = [Math.round(patch.cell[0]), Math.round(patch.cell[1])];
      if (prev[0] !== next[0] || prev[1] !== next[1]) {
        layout.nodes[patch.id] = next;
        layoutChanged = true;
        summary.push(`[layout] move place ${patch.id}: [${prev.join(', ')}] -> [${next.join(', ')}]`);
      }
    } else if (patch.op === 'add' && patch.cell) {
      layout.nodes[patch.id] = [Math.round(patch.cell[0]), Math.round(patch.cell[1])];
      layoutChanged = true;
      summary.push(`[layout] add place position ${patch.id} at [${patch.cell.join(', ')}]`);
    }
  }

  // 2. Update town-buildings.json (building moves, updates, additions, removals)
  const buildingsPath = join(worldDir, 'town-buildings.json');
  const townFile = JSON.parse(await readFile(buildingsPath, 'utf8')) as TownBuildingFile;
  let buildingsChanged = false;
  for (const patch of override.buildings ?? []) {
    const ownerTown = townFile.towns.find(t =>
      t.sheetId === sheetId && (t.townId === patch.townId || t.buildings.some(b => b.id === patch.id)));
    if (!ownerTown) {
      summary.push(`[buildings] skipped ${patch.op} ${patch.id} (no matching town container in town-buildings.json)`);
      continue;
    }
    const townCenter = layout.nodes[ownerTown.townId];
    if (!townCenter) {
      summary.push(`[buildings] skipped ${patch.op} ${patch.id} (missing node position for ${ownerTown.townId})`);
      continue;
    }
    const idx = ownerTown.buildings.findIndex(b => b.id === patch.id);
    if (patch.op === 'remove' && idx >= 0) {
      ownerTown.buildings.splice(idx, 1);
      buildingsChanged = true;
      summary.push(`[buildings] remove ${patch.id} from ${ownerTown.townId}`);
    } else if ((patch.op === 'move' || patch.op === 'update') && idx >= 0) {
      const b = ownerTown.buildings[idx];
      if (patch.center) {
        b.center = [
          Number((patch.center[0] - townCenter[0]).toFixed(2)),
          Number((patch.center[1] - townCenter[1]).toFixed(2)),
        ];
      }
      if (patch.size) b.size = [patch.size[0], patch.size[1]];
      if (patch.names) b.names = { ...b.names, ...patch.names };
      buildingsChanged = true;
      summary.push(`[buildings] update ${patch.id} in ${ownerTown.townId}`);
    } else if (patch.op === 'add' && patch.center && patch.size && patch.names) {
      ownerTown.buildings.push({
        id: patch.id,
        kind: patch.category ?? 'house',
        center: [
          Number((patch.center[0] - townCenter[0]).toFixed(2)),
          Number((patch.center[1] - townCenter[1]).toFixed(2)),
        ],
        size: [patch.size[0], patch.size[1]],
        source: 'reviewed',
        names: { zh: patch.names.zh, en: patch.names.en, ...(patch.names.ja ? { ja: patch.names.ja } : {}) },
      });
      buildingsChanged = true;
      summary.push(`[buildings] add ${patch.id} to ${ownerTown.townId}`);
    }
  }

  for (const route of override.routes ?? []) {
    summary.push(`[routes] manual review note for ${route.op} ${route.id} (mode=${route.mode ?? 'unchanged'}, waypoints=${route.points?.length ?? 0})`);
  }

  if (options.write) {
    if (layoutChanged) await writeFile(layoutPath, JSON.stringify(layout, null, 2) + '\n');
    if (buildingsChanged) await writeFile(buildingsPath, JSON.stringify(townFile, null, 2) + '\n');
  }
  return { sheetId, summary };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { write: { type: 'boolean', default: false }, world: { type: 'string' } },
  });
  const file = positionals[0];
  if (!file) {
    console.error('Usage: node scripts/apply-map-override.ts <data/overrides/sheet.override.json> [--write]');
    process.exit(1);
  }
  const result = await applyOverrideToWorldSource(file, { write: values.write, worldDir: values.world });
  console.log(`${values.write ? 'Applied' : 'Dry-run preview for'} ${result.sheetId} (${result.summary.length} items):`);
  for (const line of result.summary) console.log('  ' + line);
  if (!values.write) console.log('Re-run with --write to merge into data/world/, then run `cargo test --locked -p pokeco-world`.');
}
