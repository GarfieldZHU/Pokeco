import { readFileSync } from 'node:fs';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { Point } from '../typescript/atlas-types.ts';
import type { RoofKind } from '../typescript/town-buildings.ts';
import type { TerrainStyle } from '../typescript/terrain-style.ts';
import { validateTownExterior } from './validate-town-exterior.ts';
import { caveFace, riverBridges, roundRoute, sinnohEntrances } from '../typescript/map-lines.ts';
import { terrainProfile } from '../typescript/terrain-style.ts';

interface Site {
  id: string;
  label: string;
  kind: RoofKind;
  center: Point;
  size: Point;
  approach?: Point[];
}

const plans: Record<string, { source: string; sites: Site[] }> =
  JSON.parse(readFileSync(new URL('../data/world/platinum-reservations.json', import.meta.url), 'utf8'));

export function platinumReview(sheet: RegionalSheet, style: TerrainStyle) {
  const errors: string[] = [];
  const { route: radius, contour } = terrainProfile(style, 'sheet:platinum');
  const entrances = sinnohEntrances(sheet);
  for (const [x, y] of entrances) {
    if (!caveFace(sheet.layers, contour, [x + .5, y + .5], 2.5)) errors.push('Missing cliff at ' + [x, y]);
  }
  const settlements = sheet.places.filter(p => p.kind === 'settlement');
  const bridges = riverBridges.filter(b => b.feature.startsWith('sinnoh/'));
  for (const bridge of bridges) {
    const segments = sheet.segments.filter(s => s.feature === bridge.feature && s.mode === 'walk');
    for (const [x, y] of bridge.points) {
      const attached = segments.some(s => s.points.slice(1).some(([a, b], i) => {
        const [u, v] = s.points[i];
        return x >= Math.min(a, u) && x <= Math.max(a, u) && y >= Math.min(b, v) && y <= Math.max(b, v);
      }));
      if (!attached) errors.push('Detached bridge ' + bridge.feature + ' at ' + [x, y]);
    }
  }
  const anchors = new Set(sheet.places.map(p => p.cell.join(',')));
  for (const { points } of sheet.segments) {
    anchors.add(points[0].join(','));
    anchors.add(points.at(-1)!.join(','));
  }
  const routes = sheet.segments.map(segment => roundRoute(segment.points, radius, anchors));
  const towns = settlements.map(({ id: townId, cell, name }) => {
    const plan = plans[townId];
    const before = errors.length;
    if (!plan?.sites.length || !plan.source.startsWith('https://')) throw Error('Missing survey ' + townId);
    const center: Point = [cell[0] + .5, cell[1] + .5];
    const paths: Point[][] = [];
    const buildings = plan.sites.map(({ id, label, kind, center: offset, size, approach }) => {
      const [x, y] = offset;
      const door: Point = [x, y + size[1] / 2];
      const street = door[1] + 1;
      const access = ({ temple: 'snowpoint-temple', headquarters: 'galactic-hq', frontier: 'battle-frontier' } as Record<string, string>)[id];
      if (access) {
        const marker = sheet.places.find(p => p.id === 'sinnoh/' + access);
        if (!marker || x + cell[0] !== marker.cell[0] || street + cell[1] !== marker.cell[1])
          errors.push('Unregistered entrance ' + id);
      }
      const path: Point[] = [door, [x, street], ...(approach ?? [[0, street] as Point, [0, 0] as Point])];
      paths.push(path.filter(([a, b], i) => !i || a !== path[i-1][0] || b !== path[i-1][1]));
      return { id: townId + '/' + id, center: offset, size, kind, door, label };
    });
    const town = { sheetId: 'platinum', townId, name, source: plan.source, center, buildings, paths };
    try {
      validateTownExterior(town, center, sheet, style, true);
    } catch (error) { errors.push(String(error)); }
    for (const [index, building] of buildings.entries()) {
      const [x, y] = building.center;
      const [w, h] = building.size;
      if (!(w > 0 && h > 0) || buildings.findIndex(b => b.id === building.id) !== index)
        errors.push('Invalid reservation ' + building.id);
      for (const other of buildings.slice(0, index)) {
        if (Math.abs(other.center[0] - x) < (w + other.size[0]) / 2 + .7 &&
          Math.abs(other.center[1] - y) < (h + other.size[1]) / 2 + .7) errors.push('Overlap ' + building.id);
      }
      const crosses = (line: readonly Point[], dx: number, dy: number) => line.slice(1).some(([a,b], i) => {
        const [u,v] = line[i];
        return Math.max(a,u) > dx - w / 2 - .4 && Math.min(a,u) < dx + w / 2 + .4 &&
          Math.max(b,v) > dy - h / 2 - .4 && Math.min(b,v) < dy + h / 2 + .4;
      });
      if (paths.some((line, j) => crosses(j === index ? line.slice(1) : line, x, y)) ||
          routes.some(line => crosses(line, x + cell[0], y + cell[1]))) errors.push('Road through ' + building.id);
    }
    return { ...town, conflicts: errors.slice(before) };
  });
  for (const key of Object.keys(plans)) if (!towns.some(t => t.townId === key)) errors.push('Orphan town ' + key);
  if (errors.length) {
    if (process.env.CI || process.env.POKECO_REVIEW_DRAFT !== '1') throw Error(errors.join('\n'));
    console.warn(errors.join('\n'));
  }
  return { towns, bridges, entrances };
}
