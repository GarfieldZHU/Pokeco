import { contourCorners } from '../typescript/map-lines.ts';
import { terrainProfile, type TerrainStyle } from '../typescript/terrain-style.ts';
import { townStreetWidth, type TownExterior } from '../typescript/town-buildings.ts';
import type { Point } from '../typescript/atlas-types.ts';
import type { RegionalSheet } from '../typescript/regional.ts';

type Segment = readonly [Point, Point];
type Polygon = readonly Point[];
const epsilon = 1e-8;
const water = new Set(['ocean', 'shallows', 'deep_sea', 'lagoon', 'lake', 'water', 'waterfall']);
const cross = ([x, y]: Point, [ax, ay]: Point, [bx, by]: Point) => (ax - x) * (by - y) - (ay - y) * (bx - x);

function pairs(points: Polygon, close = false): Segment[] {
  return points.slice(close ? 0 : 1).map((point, index) => [points.at(close ? index - 1 : index)!, point]);
}

function intersects([a, b]: Segment, [c, d]: Segment): boolean {
  return [0, 1].every(axis => Math.max(Math.min(a[axis], b[axis]), Math.min(c[axis], d[axis]))
      <= Math.min(Math.max(a[axis], b[axis]), Math.max(c[axis], d[axis])) + epsilon)
    && cross(a, b, c) * cross(a, b, d) <= epsilon && cross(c, d, a) * cross(c, d, b) <= epsilon;
}

function inside([x, y]: Point, ring: Polygon): boolean {
  let result = false;
  for (const [[ax, ay], [bx, by]] of pairs(ring, true)) {
    if ((ay > y) !== (by > y) && x < ax + (bx - ax) * (y - ay) / (by - ay)) result = !result;
  }
  return result;
}

function edgesTouch(a: Polygon, b: Polygon): boolean {
  const bEdges = pairs(b, true);
  return pairs(a, true).some(edge => bEdges.some(other => intersects(edge, other)));
}

function overlaps(a: Polygon, b: Polygon): boolean {
  return inside(a[0], b) || inside(b[0], a) || edgesTouch(a, b);
}

function overlapsInLine(a: Segment, b: Segment): boolean {
  if (b.some(point => Math.abs(cross(...a, point)) > epsilon)) return false;
  const axis = Math.abs(a[0][0] - a[1][0]) >= Math.abs(a[0][1] - a[1][1]) ? 0 : 1;
  return Math.min(Math.max(a[0][axis], a[1][axis]), Math.max(b[0][axis], b[1][axis]))
    - Math.max(Math.min(a[0][axis], a[1][axis]), Math.min(b[0][axis], b[1][axis])) > epsilon;
}

function streetFootprint([[ax, ay], [bx, by]]: Segment): Polygon {
  const length = Math.hypot(bx - ax, by - ay);
  if (length <= epsilon) throw new Error('Town street has a zero-length segment');
  const along = (bx - ax) * townStreetWidth / (2 * length);
  const across = (by - ay) * townStreetWidth / (2 * length);
  // The square caps bound the whole rounded stroke, including the joints.
  return [[ax - along - across, ay - across + along], [ax - along + across, ay - across - along],
    [bx + along + across, by + across - along], [bx + along - across, by + across + along]];
}

export function validateTownExterior(town: Pick<TownExterior, 'sheetId' | 'townId' | 'paths'> & {
    buildings: readonly { id: string; center: Point; size: Point }[]
  },
  center: Point, sheet: RegionalSheet, style?: TerrainStyle, reservation = false): void {
  const profile = terrainProfile(style, 'sheet:' + town.sheetId);
  const terrain = sheet.layers.flatMap(({ terrain, polygon }, index) => {
    // The surveyed Anistar platform is a dry layer above its lake. Apply
    // the same rounded-edge clearance as land, including any later water.
    const platform = town.sheetId === 'x-y' && town.townId === 'kalos/anistar-city' && terrain === 'city';
    if (!platform && terrain !== 'land' && !water.has(terrain) && !((reservation || town.sheetId === 'black-white') && ['mountain', 'cliff', 'volcanic'].includes(terrain))) return [];
    const radius = terrain === 'land' || terrain === 'shallows' ? profile.coast : profile.contour;
    // A quadratic remains inside its control triangle. Exclude these triangles from coast clearances.
    const corners = contourCorners(polygon, radius).filter(([a, b, c]) => Math.abs(cross(a, b, c)) > epsilon);
    return [{ polygon, land: platform || terrain === 'land', index, corners }];
  });
  const afloat = town.sheetId === 'emerald' && town.townId === 'hoenn/pacifidlog-town';
  const safe = (footprint: Polygon) => afloat
    ? footprint.every(([x, y]) => Math.abs(x - center[0]) <= 9 && Math.abs(y - center[1]) <= 7)
      && !terrain.some(layer => layer.land && overlaps(layer.polygon, footprint))
    : terrain.some(({ polygon, land, index, corners }) => land
    && footprint.every(point => inside(point, polygon))
    && !edgesTouch(footprint, polygon)
    && !corners.some(corner => overlaps(corner, footprint))
    && !terrain.some(other => other.index > index && !other.land
      && (overlaps(other.polygon, footprint) || other.corners.some(corner => overlaps(corner, footprint)))));
  const absolute = ([x, y]: Point): Point => [center[0] + x, center[1] + y];
  for (const building of town.buildings) {
    const [x, y] = absolute(building.center);
    // The painted shadow and selection border extend past the nominal roof.
    const horizontal = building.size[0] / 2 + .35;
    const vertical = building.size[1] / 2 + .35;
    if (afloat && Math.abs(y - center[1]) < vertical + 1) throw new Error('Raft blocks Route 132');
    if (!safe([[x - horizontal, y - vertical], [x + horizontal, y - vertical],
      [x + horizontal, y + vertical], [x - horizontal, y + vertical]])) {
      throw new Error(`Building footprint crosses edition land boundary: ${town.townId} / ${building.id}`);
    }
  }

  const access = sheet.segments.filter(segment => ['walk', 'trail', 'bike'].includes(segment.mode) ||
    (town.townId === 'unova/anville-town' && segment.feature === 'unova/anville-subway' && segment.mode === 'rail'))
    .flatMap(segment => pairs(segment.points.map(([x, y]): Point => [x + .5, y + .5])));
  const roads = town.paths.flatMap(path => pairs(path.map(absolute)));
  if (town.sheetId === 'emerald' || town.sheetId === 'black-white' || town.sheetId === 'x-y') {
    // A contact at the doorstep is expected. Interior crossings are not.
    for (const building of town.buildings) {
      const [x, y] = absolute(building.center);
      const [w, h] = building.size.map(side => side / 2 - .001);
      const roof: Polygon = [[x-w, y-h], [x+w, y-h], [x+w, y+h], [x-w, y+h]];
      const crosses = (segment: Segment) => inside(segment[0], roof)
        || pairs(roof, true).some(edge => intersects(edge, segment));
      // An edition entry can terminate at its own POI. Only a due-south
      // approach through the doorway may end at the registered center.
      const ownEntry = ([a,b]: Segment) => town.sheetId === 'x-y'
        && a[0] === x && a[1] > y+h && b[0] === x && b[1] === y
        && sheet.places.some(place => place.id === building.id && place.cell[0]+.5 === x && place.cell[1]+.5 === y);
      if (roads.some(crosses) || access.some(segment => crosses(segment) && !ownEntry(segment))) {
        throw new Error('Approach crosses a roof: ' + building.id);
      }
    }
  }
  for (const road of roads) {
    if (!safe(streetFootprint(road))) throw new Error('Town street crosses edition land boundary: ' + town.townId + ' ' + JSON.stringify(road));
    if (!reservation && access.some(segment => overlapsInLine(road, segment))) throw new Error('Town street duplicates edition route: ' + town.townId);
  }
  const connected = new Set(roads.filter(road => access.some(segment => intersects(road, segment))
    || (afloat && road.some(([x, y]) => x === center[0] && Math.abs(y - center[1]) === 1))));
  let previous = -1;
  while (connected.size !== previous) {
    previous = connected.size;
    for (const road of roads) {
      if (!connected.has(road) && [...connected].some(segment => intersects(road, segment))) connected.add(road);
    }
  }
  if (connected.size !== roads.length) throw new Error('Town street is disconnected from edition routes: ' + town.townId);
}
