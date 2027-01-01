import type { Point } from './map-gestures.js';

// The five XY gates are integer route anchors. Fit each boulevard and its
// canal decks to the same smooth arc, leaving custom alignments alone.
export function streetCurve(feature: string, points: readonly Point[], radius: number, anchors?: ReadonlySet<string>): readonly Point[] {
  if (feature !== 'kalos/lumiose-ring' || points.length < 3 || radius <= 0 ||
      points.some(([x,y]) => Math.abs(Math.hypot(x-448,y-264)-21) > 1))
    return roundRoute(points, radius, anchors);

  const angle = ([x,y]: Point) => Math.atan2(y-264,x-448);
  const start = angle(points[0]);
  const delta = angle(points.at(-1)!) - start;
  const sweep = Math.atan2(Math.sin(delta), Math.cos(delta));
  const steps = Math.max(1, Math.ceil(Math.abs(sweep)*32));
  const gates: Point[] = [[429,256],[448,243],[467,256],[461,281],[435,281]];
  return Array.from({length: steps+1}, (_,i): Point => {
    const t = start + sweep*i/steps;
    const x = Math.cos(t), y = Math.sin(t);
    let r = 21;
    for (const [gx,gy] of gates) {
      const d = Math.hypot(gx-448,gy-264);
      const weight = Math.max(0, 1 - Math.hypot(x-(gx-448)/d,y-(gy-264)/d)*3);
      r += (d-21)*weight*weight*(3-2*weight);
    }
    return [448+r*x,264+r*y];
  });
}

function toward(vertex: Point, neighbor: Point, distance: number, length: number): Point {
  return length ? [
    vertex[0] + (neighbor[0] - vertex[0]) * distance / length,
    vertex[1] + (neighbor[1] - vertex[1]) * distance / length,
  ] : vertex;
}

function corner(before: Point, vertex: Point, after: Point, radius: number): [Point, Point] {
  const incoming = Math.hypot(before[0] - vertex[0], before[1] - vertex[1]);
  const outgoing = Math.hypot(after[0] - vertex[0], after[1] - vertex[1]);
  const distance = Math.min(radius, incoming * 0.34, outgoing * 0.34);
  return [toward(vertex, before, distance, incoming), toward(vertex, after, distance, outgoing)];
}

export function traceContour(path: Path2D, polygon: readonly Point[], radius: number): void {
  for (const [i, [enter, vertex, exit]] of contourCorners(polygon, radius).entries()) {
    if (i === 0) path.moveTo(...enter);
    else path.lineTo(...enter);
    path.quadraticCurveTo(...vertex, ...exit);
  }
  path.closePath();
}

export function contourCorners(polygon: readonly Point[], radius: number): readonly (readonly [Point, Point, Point])[] {
  return polygon.map((vertex, index) => {
    const [enter, exit] = corner(polygon.at(index - 1)!, vertex, polygon[(index + 1) % polygon.length], radius);
    return [enter, vertex, exit];
  });
}

export function roundRoute(points: readonly Point[], radius: number, anchors?: ReadonlySet<string>): readonly Point[] {
  if (points.length < 3 || radius <= 0) return points;
  const rounded: Point[] = [points[0]];
  for (let i = 1; i < points.length - 1; i++) {
    const vertex = points[i];
    if (anchors?.has(vertex.join(','))) {
      rounded.push(vertex);
      continue;
    }
    const [enter, exit] = corner(points[i - 1], vertex, points[i + 1], radius);
    rounded.push(enter);
    for (let step = 1; step <= 6; step++) {
      const t = step / 6;
      const s = 1 - t;
      rounded.push([
        s * s * enter[0] + 2 * s * t * vertex[0] + t * t * exit[0],
        s * s * enter[1] + 2 * s * t * vertex[1] + t * t * exit[1],
      ]);
    }
  }
  rounded.push(points.at(-1)!);
  return rounded;
}

export function traceLine(path: Path2D, [first, ...rest]: readonly Point[]): void {
  if (!first) return;
  path.moveTo(...first);
  for (const point of rest) path.lineTo(...point);
}

export function distanceToLineSquared([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const span = dx * dx + dy * dy;
  const t = span ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / span)) : 0;
  return (x - ax - t * dx) ** 2 + (y - ay - t * dy) ** 2;
}

export type CaveFace = { offset: Point; angle: number };

// Project the trail endpoint onto the same rounded outline as traceContour.
// A chord spanning the opening smooths out small changes of slope at vertices.
export function caveFace(layers: readonly { terrain: string; polygon: readonly Point[] }[], radius: number,
  [x, y]: Point, width: number): CaveFace | undefined {
  let best = width * 1.25;
  let face: CaveFace | undefined;
  for (const { terrain, polygon } of layers) {
    if (!['mountain', 'cliff', 'volcanic', 'snow', 'foothill'].includes(terrain) || polygon.length < 3) continue;
    if (polygon.every(p => p[0] < x - best) || polygon.every(p => p[0] > x + best)
      || polygon.every(p => p[1] < y - best) || polygon.every(p => p[1] > y + best)) continue;
    const ring = roundRoute([polygon.at(-1)!, ...polygon, polygon[0]], radius).slice(1, -1);
    const lengths = [0];
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length];
      lengths.push(lengths[i] + Math.hypot(b[0] - a[0], b[1] - a[1]));
    }
    const perimeter = lengths.at(-1)!;
    if (!perimeter) continue;
    const along = (s: number): Point => {
      const d = ((s % perimeter) + perimeter) % perimeter;
      const i = lengths.findIndex(v => v > d) - 1;
      const a = ring[i], b = ring[(i + 1) % ring.length];
      return toward(a, b, d - lengths[i], lengths[i + 1] - lengths[i]);
    };
    for (const [i, a] of ring.entries()) {
      const b = ring[(i + 1) % ring.length];
      const length = lengths[i + 1] - lengths[i];
      if (!length) continue;
      const dot = (x - a[0]) * (b[0] - a[0]) + (y - a[1]) * (b[1] - a[1]);
      const s = lengths[i] + Math.max(0, Math.min(length, dot / length));
      const [px, py] = toward(a, b, s - lengths[i], length);
      const distance = Math.hypot(px - x, py - y);
      if (distance >= best) continue;
      const left = along(s - width * .35), right = along(s + width * .35);
      let angle = Math.atan2(right[1] - left[1], right[0] - left[0]);
      // Local +Y faces the approach, even for reversed polygon winding.
      if ((y - py) * Math.cos(angle) - (x - px) * Math.sin(angle) < 0) angle += Math.PI;
      best = distance;
      face = { offset: [px - x, py - y], angle };
    }
  }
  return face;
}

// Wet spans only. Both the baker and the route overlay use these cell-centre
// polylines so a bridge never exempts the rest of its road from validation.
export const riverBridges: readonly { feature: string; points: readonly Point[]; solar?: boolean }[] = [
  // Schematic street crossings over the Saison Canal in the X/Y sheet.
  { feature: 'kalos/lumiose-ring', points: [[430, 254], [430, 252], [431, 252], [431, 251], [432, 251], [432, 250], [433, 250], [433, 249]] },
  { feature: 'kalos/lumiose-avenues', points: [[437, 262], [437, 256], [432, 256]] },
  { feature: 'kalos/lumiose-avenues', points: [[451, 276], [461, 276], [461, 279]] },
  { feature: 'kalos/lumiose-ring', points: [[466, 274], [466, 276], [465, 276], [465, 277], [464, 277], [464, 278], [463, 278], [463, 279], [462, 279]] },
  { feature: 'sinnoh/route-215', points: [[602, 264], [620, 264]] },
  { feature: 'sinnoh/route-222', points: [[793, 419], [793, 406]], solar: true },
  { feature: 'sinnoh/canalave-port', points: [[109, 345], [100, 345]] },
  { feature: 'sinnoh/route-205', points: [[256, 252], [256, 267]] },
  { feature: 'sinnoh/route-205', points: [[273, 254], [273, 270]] },
  { feature: 'sinnoh/route-205', points: [[312, 239], [322, 239], [322, 241], [347, 241]] },
  { feature: 'sinnoh/route-209', points: [[510, 358], [510, 342]] },
  { feature: 'sinnoh/route-208', points: [[460, 362], [471, 362]] },
  { feature: 'sinnoh/route-210', points: [[549, 224], [549, 239]] },
  { feature: 'sinnoh/route-210', points: [[549, 240], [549, 256]] },
  { feature: 'johto/route-31', points: [[205, 212], [193, 212]] },
  { feature: 'johto/route-32', points: [[192, 265], [198, 265], [198, 290], [190, 290]] },
  { feature: 'kanto/route-24', points: [[601, 156], [601, 115]] },
  { feature: 'kanto/route-12', points: [[704, 259], [704, 301]] },
  { feature: 'kanto/route-12', points: [[704, 304], [704, 330]] },
  { feature: 'kanto/route-15', points: [[603, 369], [637, 369]] },
  { feature: 'hoenn/route-104', points: [[116, 272], [116, 263]] },
  { feature: 'hoenn/route-114', points: [[175, 112], [175, 134]] },
  { feature: 'hoenn/route-120', points: [[577, 164], [541, 164]] },
  { feature: 'hoenn/route-119-bridge', points: [[433, 157], [450, 157]] },
  { feature: 'hoenn/route-119-bridge', points: [[456, 196], [433, 196]] },
];

// Live approach decks have one dry end and one travel handoff. Unlike
// through bridges they do not grant a crossing exemption to the baker.
export const landingDecks: typeof riverBridges = [
  { feature: 'sinnoh/fuego-ironworks', points: [[226, 201], [226, 206]] },
  { feature: 'sinnoh/iron-island', points: [[95, 248], [95, 253]] },
  { feature: 'sinnoh/canalave-port', points: [[102, 354], [102, 359]] },
  { feature: 'sinnoh/snowpoint-port', points: [[418, 111], [425, 111]] },
  { feature: 'sinnoh/fight-area-port', points: [[677, 161], [677, 166], [676, 166]] },
];

export function sinnohEntrances(sheet: import('./regional.js').RegionalSheet): Point[] {
  const endpoints: Point[] = [];
  const approaches = new Set(sheet.segments.filter(s => s.mode !== 'cave')
    .flatMap(s => [s.points[0].join(','), s.points.at(-1)!.join(',')]));
  for (const segment of sheet.segments.filter(s => s.mode === 'cave')) {
    for (const point of [segment.points[0], segment.points.at(-1)!]) {
      if (approaches.has(point.join(','))) endpoints.push(point);
    }
  }
  for (const place of sheet.places) {
    if (['sinnoh/wayward-cave', 'sinnoh/wayward-hidden', 'sinnoh/oreburgh-mine',
      'sinnoh/iron-island', 'sinnoh/solaceon-ruins', 'sinnoh/turnback-cave', 'sinnoh/ruin-maniac-cave'].includes(place.id))
      endpoints.push(place.cell);
  }
  return [...new Map(endpoints.map(point => [point.join(','), point])).values()];
}

// HGSS shore approaches are presentation geometry only. Keep graph permissions
// and the offshore clip of the S.S. Aqua route intact, including on edited sheets.
export function ferryLandings(sheet: import('./regional.js').RegionalSheet) {
  return sheet.segments.flatMap(({ feature, mode, points, offshore_only }) => {
    if (feature !== 'johto/ss-aqua' || mode !== 'ferry' || !offshore_only || points.length < 4) return [];
    return [[points[0], points[1]], [points.at(-1)!, points.at(-2)!]].map(([shore, sea]) => {
      // Only the surveyed port pairs have a known facade offset. An edited
      // endpoint keeps its own anchor. The original graph stays unchanged.
      const key = shore.join() + '>' + sea.join();
      const door: Point = key === '77,201>77,207' ? [77,202] : key === '616,316>616,319' ? [616,315] : shore;
      // Cover the legacy walk endpoint as well when roofs are hidden.
      const start = key === '77,201>77,207' ? shore : door;
      return { feature, mode, door, points: [start, sea] as const };
    });
  });
}
