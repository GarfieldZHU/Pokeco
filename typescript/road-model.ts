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
export function survey(sheet: RegionalSheet, exteriors: readonly TownExterior[] = []) {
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
    if (!landMode(s.mode)) return result;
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
        const deck = !!bridge || base === 'wood' || s.feature === 'kanto/route-17';
        const fallback = !deck && wet(cx, cy);
        const material = finish.material ?? (access ? 'stone' : base);
        let width = fallback ? 0.45 : access ? 0.62 : (finish.width ?? size);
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
