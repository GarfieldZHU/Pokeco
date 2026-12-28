import { readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { approach, approaches, roadId, survey, landMode } from '../typescript/road-model.ts';
import { roundRoute, riverBridges } from '../typescript/map-lines.ts';
import { terrainProfile } from '../typescript/terrain-style.ts';
import type { RendererBootstrap } from '../typescript/atlas-client.ts';

export async function writeRoads(assets: string) {
  const read = async (path: string) => JSON.parse(await readFile(path, 'utf8'));
  const data: RendererBootstrap = await read(join(assets, 'renderer.json'));
  const sheets = [];
  for (const { id, sheet } of data.worldSheets) {
    const edition = await read('data/world/editions/' + id + '.json');
    const { nodes } = await read('data/world/regional-layouts/' + id + '.json');
    const edges = new Map<string, { from: string; to: string; direction: string; requires: string[] }[]>();
    for (const way of edition.ways)
      for (const path of way.paths) {
        for (let i = 1; i < path.nodes.length; i++) {
          const from = path.nodes[i - 1],
            to = path.nodes[i];
          const key = [way.feature, path.mode, nodes[from], nodes[to]].join('|');
          const variants = edges.get(key) ?? [];
          edges.set(key, variants);
          variants.push({ from, to, direction: path.direction, requires: path.requires ?? [] });
        }
      }
    const anchors = new Set([
      ...sheet.places.map((p) => p.cell.join()),
      ...sheet.segments.flatMap((s) => [s.points[0].join(), s.points.at(-1)!.join()]),
    ]);
    const radius = terrainProfile(data.terrainStyle, 'sheet:' + id).route;
    const { runs } = survey(
      sheet,
      data.townBuildings?.filter((t) => t.sheetId === id),
    );
    const degree = new Map<string, number>(),
      occupied = new Map<string, string>();
    const overlaps = new Set<string>();
    const segments = sheet.segments.map((s) => {
      const { feature, mode, points } = s;
      const key = roadId(s);
      for (const p of [points[0], points.at(-1)!]) degree.set(p.join(), 1 + (degree.get(p.join()) ?? 0));
      if (landMode(mode))
        for (let i = 1; i < points.length; i++) {
          const [x, y] = points[i - 1],
            [u, v] = points[i];
          const horizontal = y === v;
          for (
            let p = horizontal ? Math.min(x, u) : Math.min(y, v);
            p < (horizontal ? Math.max(x, u) : Math.max(y, v));
            p++
          ) {
            const cell = horizontal ? 'h' + p + ',' + y : 'v' + x + ',' + p;
            const other = occupied.get(cell);
            if (other) overlaps.add(other + ' | ' + key);
            occupied.set(cell, key);
          }
        }
      const route = edges.get([feature, mode, points[0], points.at(-1)].join('|'))?.shift();
      const source = sheet.places.find((p) => p.id === feature)?.url;
      return {
        key,
        edge: route && [feature, mode, route.from, route.to].join(':'),
        feature,
        mode,
        points,
        route,
        source,
        legacyCoreAt20px: landMode(mode) ? 9 : 2,
        access: Object.hasOwn(approaches, feature),
        runs: runs({ ...s, points: roundRoute(points, radius, anchors) }),
      };
    });
    const towns = data.townBuildings?.filter((t) => t.sheetId === id) ?? [];
    sheets.push({
      id,
      regions: sheet.regions,
      segments,
      overlaps: [...overlaps],
      terminals: [...degree].filter(([, n]) => n === 1).map(([p]) => p),
      unverified: segments.filter((s) => !s.route || !s.source).map((s) => s.key),
      bridges: riverBridges.filter((b) => segments.some((s) => s.feature === b.feature)),
      entrances: towns.flatMap((t) =>
        t.buildings.map((b) => ({
          id: b.id,
          source: b.source,
          approach: approach(b.id, [b.center[0], b.center[1] + b.size[1] / 2]).map(([x, y]) => [
            x + t.center[0],
            y + t.center[1],
          ]),
          door: [t.center[0] + b.center[0], t.center[1] + b.center[1] + b.size[1] / 2],
        })),
      ),
      missingExteriors: sheet.places
        .filter((p) => p.kind === 'settlement' && !towns.some((t) => t.townId === p.id))
        .map((p) => p.id),
    });
  }
  await writeFile(
    join(assets, 'roads.json'),
    JSON.stringify({
      version: 1,
      units: 'sheet cells',
      runs: 'estimated',
      sheets,
      transfers: data.views.flatMap((v) => v.transfers ?? []),
    }),
  );
}
