import type { Point } from './atlas-types.js';
import type { TownExterior } from './town-buildings.js';
import type { RegionalSheet } from './regional.js';

export const materials = ['earth', 'gravel', 'stone', 'wood', 'steel', 'ash', 'sand', 'snow', 'grass', 'cycle'] as const;
export type RoadMaterial = (typeof materials)[number];
// Geometry comes from the edition segment. Widths and paint are atlas styling.
export const bridgeDesigns = {
  'unova/skyarrow-bridge': { structure: 'suspension', material: 'steel', width: 1.42, color: '#bcc8ca' },
  'unova/driftveil-drawbridge': { structure: 'lift', material: 'steel', width: 1.28, color: '#d78a71' },
  'unova/tubeline-bridge': { structure: 'tube', material: 'steel', width: 1.18, color: '#92a9b0' },
  'unova/village-bridge': { structure: 'masonry', material: 'stone', width: 1.48, color: '#d7bd91' },
  'unova/marvelous-bridge': { structure: 'arch', material: 'steel', width: 1.32, color: '#c2d1de' },
} as const;
export type BridgeDesign = (typeof bridgeDesigns)[keyof typeof bridgeDesigns];
export type RoadFinish = {
  material?: RoadMaterial;
  width?: number;
  shoulder?: number;
  density?: number;
  color?: string;
};
export type RoadStyle = RoadFinish & {
  mode?: 'legacy' | 'surface' | 'schematic';
  sheets?: Record<string, RoadFinish>;
  features?: Record<string, RoadFinish>;
  segments?: Record<string, RoadFinish>;
};
type Segment = RegionalSheet['segments'][number];
export const landMode = (mode: string) => mode === 'walk' || mode === 'trail' || mode === 'bike';
export function roadId({ feature, mode, points }: Segment): string {
  return feature + ':' + mode + ':' + points[0].join(',') + '>' + points.at(-1)!.join(',');
}
type Sheet = { id: string; sheet: RegionalSheet };
export function validateRoadStyle(style: RoadStyle, sheets: readonly Sheet[]): void {
  const object = (v: unknown) =>
    !!v &&
    typeof v === 'object' &&
    !Array.isArray(v) &&
    [Object.prototype, null].includes(Object.getPrototypeOf(v));
  function check(value: RoadFinish, root = false) {
    if (!object(value)) throw Error('Expected a road style object');
    for (const [key, v] of Object.entries(value)) {
      if (root && ['mode', 'sheets', 'features', 'segments'].includes(key)) continue;
      const range = new Map([
        ['width', [0.45, 2]],
        ['shoulder', [0, 0.25]],
        ['density', [0.25, 3]],
      ]).get(key);
      if (
        range
          ? typeof v === 'number' && v >= range[0] && v <= range[1]
          : key === 'material'
            ? materials.includes(v as RoadMaterial)
            : key === 'color' && typeof v === 'string' && /^#[\da-f]{6}$/i.test(v)
      )
        continue;
      throw Error('Invalid road property ' + key);
    }
  }
  check(style, true);
  if ('mode' in style && !['legacy', 'surface', 'schematic'].includes(style.mode!))
    throw Error('Unknown road mode');
  for (const key of ['sheets', 'features', 'segments'] as const) {
    if (!(key in style)) continue;
    if (!object(style[key])) throw Error('Invalid scope ' + key);
    const ids = new Set(
      sheets.flatMap(({ id, sheet }) =>
        key === 'sheets'
          ? [id]
          : sheet.segments
              .filter((s) => landMode(s.mode))
              .map((s) => (key === 'features' ? s.feature : roadId(s))),
      ),
    );
    for (const [id, value] of Object.entries(style[key]!)) {
      if (!ids.has(id)) throw Error('Unknown road target ' + id);
      check(value);
    }
  }
}

export function inside([x, y]: Point, ring: readonly Point[]): boolean {
  let hit = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [u, v] = ring[i],
      [a, b] = ring[j];
    if (v > y !== b > y && x < u + ((a - u) * (y - v)) / (b - v)) hit = !hit;
  }
  return hit;
}

export type Run = {
  structure?: BridgeDesign['structure'];
  start: number;
  end: number;
  points: Point[];
  material: RoadMaterial;
  width: number;
  fallback: boolean;
  shoulder: number;
  density: number;
  color?: string;
};
// Footprints and visual paths share the regional cell-centre frame. The
// edition graph retains its original place anchors and travel conditions.
type Block = { x: number; y: number; w: number; h: number; door: Point };
function intersects([x, y]: Point, [u, v]: Point, block: Block, margin = 0) {
  let lo = 0, hi = 1;
  for (const [d, a, radius] of [[u-x, block.x-x, block.w], [v-y, block.y-y, block.h]]) {
    const r = radius + margin - 1e-6;
    if (!d) {
      if (Math.abs(a) >= r) return false;
      continue;
    }
    const left = (a-r)/d, right = (a+r)/d;
    lo = Math.max(lo, Math.min(left, right));
    hi = Math.min(hi, Math.max(left, right));
    if (lo >= hi) return false;
  }
  return true;
}

// Find a short visible detour around nearby facades. Edges already clear
// retain their exact points, including rounded corners and bridge anchors.
function bypass(a: Point, b: Point, blocks: Block[], margin: number): Point[] | undefined {
  const nodes = [a, b];
  for (const { x, y, w, h } of blocks) {
    for (const dx of [w+margin, -w-margin])
      for (const dy of [h+margin, -h-margin]) nodes.push([x+dx,y+dy]);
  }
  const cost = nodes.map(() => Infinity), prev = nodes.map(() => -1);
  const done = new Set<number>();
  cost[0] = 0;
  while (true) {
    let i = -1;
    for (let k = 0; k < nodes.length; k++)
      if (!done.has(k) && cost[k] < (i < 0 ? Infinity : cost[i])) i = k;
    if (i < 0) return;
    if (i === 1) {
      const points = [];
      for (; i > 0; i = prev[i]) points.push(nodes[i]);
      return points.reverse();
    }
    done.add(i);
    const [x,y] = nodes[i];
    for (let k = 1; k < nodes.length; k++) {
      if (done.has(k)) continue;
      const [u,v] = nodes[k];
      const next = cost[i] + Math.hypot(x-u,y-v) + .05;
      if (next >= cost[k] || blocks.some(r => intersects(nodes[i],nodes[k],r, k === 1 || !i ? 0 : margin))) continue;
      cost[k] = next;
      prev[k] = i;
    }
  }
}

function clearStreet(points: readonly Point[], blocks: Block[]): readonly Point[] {
  if (!blocks.length) return points;
  const xs = points.map(p => p[0]), ys = points.map(p => p[1]);
  const l = Math.min(...xs)-5, r = Math.max(...xs)+5, t = Math.min(...ys)-5, b = Math.max(...ys)+5;
  blocks = blocks.filter(o => o.x+o.w >= l && o.x-o.w <= r && o.y+o.h >= t && o.y-o.h <= b);
  if (!blocks.length) return points;
  // A spur may end inside its own roof. Drop the last bend inside the
  // forecourt, then enter from the south rather than tracing the roof edge.
  const approachEnd = (input: readonly Point[]): readonly Point[] => {
    const door = blocks.find(o => intersects(input[0],input[0],o))?.door;
    if (!door) return input;
    const step: Point = [door[0],door[1]+.55];
    if (blocks.some(o => intersects(door,step,o))) return [door,...input.slice(1)];
    let cut = 1;
    while (cut < input.length-1 && Math.hypot(input[cut][0]-door[0],input[cut][1]-door[1]) < 2.4) cut++;
    return [door,step,...input.slice(cut)];
  };
  points = [...approachEnd([...approachEnd(points)].reverse())].reverse();
  const routed: Point[] = [];
  for (const [i,p] of points.entries()) {
    const inside = blocks.find(b => intersects(p,p,b));
    if (inside && i > 0 && i < points.length - 1) continue;
    const end = inside?.door ?? p;
    const start = routed.at(-1);
    if (!start) { routed.push(end); continue; }
    if (start[0] === end[0] && start[1] === end[1]) continue;
    if (!blocks.some(b => intersects(start,end,b))) { routed.push(end); continue; }
    // Rejoin the original line immediately outside the obstruction. In
    // particular, a town near Route 12 must not shift the distant pier.
    const dx = end[0]-start[0], dy = end[1]-start[1], len = Math.hypot(dx,dy);
    let enter = len, exit = 0;
    for (const block of blocks) if (intersects(start,end,block)) {
      const at = ((block.x-start[0])*dx + (block.y-start[1])*dy)/len;
      const radius = (block.w*Math.abs(dx) + block.h*Math.abs(dy))/len + 2;
      enter = Math.min(enter, at-radius);
      exit = Math.max(exit, at+radius);
    }
    const along = (n: number): Point => [start[0]+dx*n/len, start[1]+dy*n/len];
    const left = enter > 0 ? along(enter) : start;
    const right = exit < len ? along(exit) : end;
    if (left !== start) routed.push(left);
    const near = blocks.filter(b => intersects(left,right,b,5));
    const path = bypass(left,right,near,.46) ?? bypass(left,right,near,.23) ?? bypass(left,right,near,0);
    if (!path) throw Error('No clear street between ' + start + ' and ' + end);
    routed.push(...path);
    if (right !== end) routed.push(end);
  }
  // Trim acute reversals left by a removed bend, only when the shortcut
  // stays clear of every facade. Retain the last half-cell into a doorway.
  for (let j = routed.length-2; j > 0; j--) {
    const a = routed[j-1], [x,y] = routed[j], b = routed[j+1];
    const turn = (a[0]-x)*(b[0]-x)+(a[1]-y)*(b[1]-y);
    if (turn > 0 && !blocks.some(o => intersects(a,b,o,.12))) routed.splice(j,1);
  }
  return routed;
}

type Crossing = { feature: string; points: readonly Point[]; solar?: boolean };
// Select the longest uninterrupted straight crossing after rounding the road.
// The approach to the forest retains the deck but carries no suspension cables.
export function suspensionReach(points: readonly Point[], ground: (x:number,y:number) => string | undefined): Point[] {
  let best: Point[] = [], longest = 0;
  for (let i = 1; i < points.length; i++) {
    const [x,y] = points[i-1], [u,v] = points[i];
    if (x !== u && y !== v) continue;
    const length = Math.abs(u-x) + Math.abs(v-y);
    if (length < 4) continue;
    const dx = Math.sign(u-x), dy = Math.sign(v-y);
    const at = (d:number): Point => [x+d*dx,y+d*dy];
    let start = 0;
    for (let d = 0; d <= length; d++) {
      const [a,b] = at(d);
      const terrain = ground(a+.5,b+.5);
      if (terrain !== 'water' && terrain !== 'shallows' && terrain !== 'deep_sea') {
        start = d+1;
      } else if (d-start >= 4 && d-start > longest) {
        longest = d-start;
        best = [at(start),at(d)];
      }
    }
  }
  return best;
}

export function survey(sheet: RegionalSheet, exteriors: readonly TownExterior[] = [], crossings: readonly Crossing[] = []) {
  const blocks: Block[] = exteriors.flatMap(town => town.buildings.filter(b => b.kind !== 'cave-entrance').map(b => {
    const x = town.center[0] + b.center[0] - .5, y = town.center[1] + b.center[1] - .5;
    return { x, y, w: b.size[0]/2, h: b.size[1]/2, door: [x, y+b.size[1]/2] as Point };
  }));
  const publicAccess = new Map<string, Point[]>();
  for (const town of exteriors)
    for (const b of town.buildings) {
      const pts = approach(b.id, [b.center[0], b.center[1] + b.size[1] / 2]);
      if (pts.length)
        publicAccess.set(
          b.id,
          pts.map(([x, y]) => [town.center[0] + x - 0.5, town.center[1] + y - 0.5]),
        );
    }
  const towns = sheet.places.filter((p) => p.kind === 'settlement');
  const layers = [...sheet.layers].reverse().map(({ terrain, polygon }) => {
    const xs = polygon.map((p) => p[0]),
      ys = polygon.map((p) => p[1]);
    return {
      terrain,
      polygon,
      left: Math.min(...xs),
      right: Math.max(...xs),
      top: Math.min(...ys),
      bottom: Math.max(...ys),
    };
  });
  function ground(x: number, y: number) {
    return layers.find(
      (l) => x >= l.left && x <= l.right && y >= l.top && y <= l.bottom && inside([x, y], l.polygon),
    )?.terrain;
  }
  function classify(s: Segment, x: number, y: number): [RoadMaterial, number] {
    if (s.mode === 'bike') return ['cycle', 1];
    if (s.feature === 'alola/seafolk-boardwalk' || s.feature === 'alola/seafolk-port-approach') return ['wood', 1.25];
    if (s.feature.endsWith('-bridge') || s.feature.endsWith('-drawbridge')) return ['wood', 0.84];
    if (/^sinnoh\/route-21[67]$/.test(s.feature)) return ['snow', 0.88];
    if (s.feature === 'hoenn/route-113') return ['ash', 1];
    if (towns.some((t) => Math.hypot(t.cell[0] - x, t.cell[1] - y) < 8)) return ['stone', 1.4];
    switch (ground(x + 0.5, y + 0.5)) {
      case 'city':
        return ['stone', 1.4];
      case 'sand':
        return ['sand', 0.94];
      case 'forest':
        return ['grass', 0.8];
      case 'snow':
        return ['snow', 0.82];
      case 'volcanic':
        return ['ash', 0.76];
      case 'marsh':
        return ['wood', 0.84];
      case 'mountain':
      case 'cliff':
      case 'foothill':
        return ['gravel', 0.74];
      default:
        return s.mode === 'trail' ? ['gravel', 0.72] : ['earth', 1.08];
    }
  }
  // Distance on the rounded centerline, in sheet cells. Never introduce routing nodes.
  function runs(s: Segment, finish: RoadFinish = {}): Run[] {
    const result: Run[] = [];
    const bridge = Object.hasOwn(bridgeDesigns, s.feature)
      ? bridgeDesigns[s.feature as keyof typeof bridgeDesigns] : undefined;
    const spans = crossings.filter(c => c.feature === s.feature);
    const access = publicAccess.get(s.feature);
    if (access) s = { ...s, points: access };
    // Route 36's last straight crosses the Violet Gym roof. Preserve both
    // graph endpoints and shift just the section across its forecourt.
    if (roadId(s) === 'johto/route-36:walk:166,187>187,211') {
      s = {
        ...s,
        points: [
          ...s.points.slice(0, -1).filter(([x]) => x < 179.5),
          [179.5, 211],
          [180.1, 211.2],
          [180.6, 212.25],
          [181, 212.55],
          [184.9, 212.55],
          [185.4, 212.25],
          [185.9, 211.2],
          [186.3, 211],
          [187, 211],
        ],
      };
    }
    // Preserve the shared eastbound avenue before snapping to the station
    // entrance. Otherwise its diagonal shortcut clips the tower footprint
    // and the detour creates a second curb just below the avenue.
    if (roadId(s) === 'kalos/lumiose-station:walk:448,267>473,264' &&
        s.points[1][1] === 267 && s.points[1][0] > 456) {
      s = {...s, points:[s.points[0],[456,267],...s.points.slice(1)]};
    }
    if (!landMode(s.mode)) return result;
    s = { ...s, points: clearStreet(s.points, blocks) };
    let start = 0;
    for (let i = 1; i < s.points.length; i++) {
      const [x, y] = s.points[i - 1],
        [u, v] = s.points[i];
      const length = Math.hypot(u - x, v - y),
        count = Math.ceil(length);
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const [base, size] = bridge ? [bridge.material, bridge.width] : classify(s, x + (u - x) * t, y + (v - y) * t);
        const cx = x + (u - x) * t + 0.5,
          cy = y + (v - y) * t + 0.5;
        // Schematic coastlines sometimes cross a route. Never invent a bridge.
        const wet = (x: number, y: number) =>
          ['ocean', 'water', 'lake', 'lagoon', 'deep_sea', 'shallows', 'waterfall'].includes(
            ground(x, y) ?? 'ocean',
          );
        const crossing = spans.find(c => c.points.slice(1).some(([ex,ey],i) => {
          const [sx,sy] = c.points[i];
          const px = cx-.5, py = cy-.5;
          return Math.hypot(px-Math.max(Math.min(sx,ex),Math.min(Math.max(sx,ex),px)),
            py-Math.max(Math.min(sy,ey),Math.min(Math.max(sy,ey),py))) <= .78;
        }));
        const deck = !!crossing || !!bridge || base === 'wood' || s.feature === 'kanto/route-17';
        const fallback = !deck && wet(cx, cy);
        const material = finish.material ?? (crossing ? crossing.solar || s.feature === 'sinnoh/canalave-port' ? 'steel' : 'wood' : access ? 'stone' : base);
        let width = fallback ? 0.45 : access ? 0.62 : (finish.width ?? (crossing ? 1 : size));
        let shoulder = fallback ? 0 : access ? 0.1 : (finish.shoulder ?? 0.12);
        if (!deck && !fallback) {
          const nx = (v - y) / length,
            ny = (x - u) / length;
          const clear = (r: number) => !wet(cx + nx * r, cy + ny * r) && !wet(cx - nx * r, cy - ny * r);
          if (!clear(width / 2 + shoulder)) {
            shoulder = 0;
            while (width > 0.45 && !clear(width / 2)) width = Math.max(0.45, width - 0.15);
          }
        }
        const end = start + length / count;
        const next: Point =
          k + 1 === count ? [u, v] : [x + ((u - x) * (k + 1)) / count, y + ((v - y) * (k + 1)) / count];
        const last = result.at(-1);
        if (
          last &&
          last.material === material &&
          last.width === width &&
          last.fallback === fallback &&
          last.shoulder === shoulder
        ) {
          if (k > 0) last.points.pop();
          last.points.push(next);
          last.end = end;
        } else
          result.push({
            start,
            end,
            material,
            width,
            shoulder,
            fallback,
            density: finish.density ?? 1,
            structure: bridge?.structure,
            color: finish.color ?? (finish.material ? undefined : bridge?.color),
            points: [[x + ((u - x) * k) / count, y + ((v - y) * k) / count], next],
          });
        start = end;
      }
    }
    return result;
  }
  return { ground, runs };
}

// Surveyed approach axes, relative to the HGSS settlement anchor. The last
// bend is derived from the effective doorway, never from the roof center.
export const approaches: Record<string, readonly Point[]> = {
  'johto/elm-lab': [[-4, 0]],
  'johto/new-bark-player-home': [[3.5, 0]],
  'johto/new-bark-neighbor-home': [
    [5.7, 0],
    [5.7, 5.6],
  ],
  'johto/new-bark-residence': [
    [-5.5, 0],
    [-5.5, 5.8],
  ],
  'johto/cherrygrove-center': [[2.6, 0]],
  'johto/cherrygrove-poke-mart': [[-4, 0]],
  'johto/cherrygrove-guide-house': [
    [0, 0],
    [0, 5.5],
  ],
  'johto/sprout-tower': [[-1, 0]],
  'johto/violet-gym': [[-4, 1.55]],
  'johto/violet-center': [
    [6, 1],
    [6, 5.5],
  ],
  'johto/violet-poke-mart': [[0, 5]],
  'johto/kurts-house': [[-1, 0]],
  'johto/azalea-gym': [
    [1.5, 0],
    [1.5, 6.2],
  ],
  'kanto/mt-moon-square-shop': [
    [0, 0],
    [-4.5, 0],
  ],
};
export function approach(id: string, door: Point): readonly Point[] {
  const axis = approaches[id];
  if (!axis) return [];
  const [x, y] = door;
  const [u, v] = axis.at(-1)!;
  if (v < y + 0.4 || v - y > 5 || Math.abs(x - u) > 6) return [];
  return [...axis, ...(x === u ? [] : [[x, v] as Point]), door];
}

// A local spur is illustrative. Never extend a street across a mountain,
// another building, or a lagoon just to satisfy the entrance inventory.
export function streetAccess(town: TownExterior, id: string, door: Point) {
  // These doors open directly onto the existing avenue and station walk.
  // Keep the surveyed pavement when overlays move or hide the facade.
  if (town.townId === 'kalos/lumiose-city') {
    if (id === 'kalos/prism-tower' && door[0] === 0 && door[1] === 0)
      return {kind: 'street', path: [[0,1] as Point, door]};
    if (id === 'kalos/lumiose-station' && door[0] === 25 && door[1] === -1.5)
      return {kind: 'street', path: [[25,0] as Point, door]};
  }
  const path = approach(id, door);
  if (path.length) return { kind: 'axis', path };
  let distance = Infinity, start: Point | undefined;
  for (const street of town.paths) {
    for (let i = 1; i < street.length; i++) {
      const [a,b] = street[i-1], dx = street[i][0]-a, dy = street[i][1]-b;
      const t = Math.min(1, Math.max(0, ((door[0]-a)*dx+(door[1]-b)*dy)/(dx*dx+dy*dy || 1)));
      const p: Point = [a+t*dx,b+t*dy];
      const d = Math.hypot(p[0]-door[0],p[1]-door[1]);
      if (d < 1e-6 && (dx || dy)) return { kind: 'street', path: [street[t < .5 ? i : i-1],door] };
      if (d < distance) { distance = d; start = p; }
    }
  }
  if (start && distance <= 1.6 && !town.buildings.some(({center:[x,y],size:[w,h]}) =>
    intersects(start!,door,{x,y,w:w/2,h:h/2,door}))) return { kind: 'spur', path: [start,door] };
  return { kind: 'unverified', path: [] };
}

// Butt caps stop at thresholds. Add short overlapping elbows at shared
// endpoints so separately surveyed legs get a real join in both paint passes.
export function laneElbows(townId: string, paths: readonly (readonly Point[])[]): Point[][] {
  const arms = new Map<string, Point>();
  const joins: Point[][] = [];
  function add(p: Point, q: Point) {
    const key = p.join(',');
    const mid: Point = [(p[0]+q[0])/2, (p[1]+q[1])/2];
    const prior = arms.get(key);
    if (prior) joins.push([prior, p, mid]);
    else arms.set(key, mid);
  }
  for (const path of paths) {
    if (path.length < 2) continue;
    add(path[0], path[1]);
    add(path.at(-1)!, path.at(-2)!);
  }
  // The library lane ends at the unrounded west bend. Meet the existing
  // curved centerline on land, without moving the deck or changing routing.
  if (townId === 'sinnoh/canalave-city' && arms.has('-16,0')) {
    joins.push([arms.get('-16,0')!, [-16,0], [-15.235,.765]]);
  }
  return joins;
}

// Trim dry approaches while preserving the sampled curve between wet reaches.
export function villageReach(points: readonly Point[], ground: (x:number,y:number) => string | undefined): Point[] {
  if (points.length < 4) return [];
  const west = suspensionReach(points.slice(0,2),ground);
  const east = suspensionReach(points.slice(-2).reverse(),ground);
  if (!west.length || !east.length) return [];
  const reach = [west[0],...points.slice(1,-1),east[0]];
  for (let i=1; i<reach.length; i++) {
    const [x,y] = reach[i-1], [u,v] = reach[i];
    const steps = Math.max(1,Math.ceil(Math.hypot(u-x,v-y)));
    for (let j=0; j<=steps; j++)
      if (ground(x+.5+(u-x)*j/steps,y+.5+(v-y)*j/steps) !== 'water') return [];
  }
  return reach;
}
