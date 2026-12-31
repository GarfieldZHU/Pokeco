import { townStreetWidth } from './town-buildings.js';
import { riverBridges, landingDecks } from './map-lines.js';
import { prepareTruss } from './bridge-art.js';
import {
  approaches,
  streetAccess,
  laneElbows,
  landMode,
  roadId,
  survey,
  suspensionReach,
  validateRoadStyle,
  type RoadStyle,
  type RoadMaterial,
  type Run,
} from './road-model.js';
import type { Point, Exterior } from './atlas-types.js';
import type { RegionalSheet } from './regional.js';
import type { WorldSheetData } from './world-sheets.js';

const colors: Record<RoadMaterial, string> = {
  stone: '#cdc4aa',
  earth: '#dfbd87',
  gravel: '#beaa90',
  grass: '#c6b979',
  wood: '#bb8c5f',
  steel: '#a7b8c0',
  sand: '#eed299',
  ash: '#b5aba7',
  snow: '#e1edf2',
  cycle: '#d19983',
};
type Part = Run & { truss?: ReturnType<typeof prepareTruss>; path: Path2D; mode: string; feature: string; bounds: number[] };
const between = (v: number) => Math.max(0, Math.min(1, v));
const unit = 16;
function tile(material: RoadMaterial, color: string, size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.scale(size / 64, size / 64);
  c.fillStyle = color;
  c.fillRect(0, 0, 64, 64);
  let seed = 3727;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  if (material === 'stone') {
    for (let row = 0; row < 8; row++)
      for (let col = -1; col < 4; col++) {
        const x = 16 * col + 8 * (row % 2),
          y = row * 8;
        c.fillStyle = '#51433955';
        c.fillRect(x, y, 16, 1);
        c.fillRect(x, y, 1, 8);
        c.fillStyle = '#fff9d490';
        c.fillRect(x + 1, y + 1, 15, 1);
        c.fillStyle = random() > 0.5 ? '#ffeed52a' : '#43382612';
        c.fillRect(x + 1, y + 2, 15, 6);
      }
  }
  if (material === 'steel') {
    c.fillStyle = '#ffffff30';
    c.fillRect(0, 0, 64, 1);
    c.fillStyle = '#31495436';
    c.fillRect(0, 63, 64, 1);
    return canvas;
  }
  for (let i = 0; i < 175; i++) {
    const x = random() * 64,
      y = random() * 64;
    c.fillStyle = random() > 0.45 ? '#fffae554' : material === 'grass' ? '#50623466' : '#60432739';
    c.fillRect(x, y, 0.65 + random() * 1.75, material === 'ash' ? 0.78 : 1.1);
  }
  return canvas;
}

export function createRoads(
  style: RoadStyle,
  sheets: readonly WorldSheetData[],
  towns: readonly import('./town-buildings.js').TownExterior[] = [],
) {
  const publicFeatures = new Set(sheets.flatMap(({ sheet }) => sheet.segments.map((s) => s.feature)));
  validateRoadStyle(style, sheets);
  const laneCache = new WeakMap<import('./town-buildings.js').TownExterior, Path2D>();
  function lanes(
    ctx: CanvasRenderingContext2D,
    town: import('./town-buildings.js').TownExterior,
    screen: Point,
    cell: number,
    opacity: number,
    buildings: readonly Exterior[] | undefined,
    texture = true,
  ) {
    const doors: Point[] = [];
    let streets = laneCache.get(town);
    if (!streets) {
      streets = new Path2D();
      const paths = town.paths.filter(([[x,y]]) => !town.buildings.some(b => Object.hasOwn(approaches, b.id)
        && Math.hypot(x - b.center[0], y - b.center[1] - b.size[1] / 2) < .001));
      for (const path of [...paths, ...laneElbows(town.townId, paths)]) {
        streets.moveTo(...path[0]);
        for (const point of path.slice(1)) streets.lineTo(...point);
      }
      laneCache.set(town, streets);
    }
    const lanes = new Path2D(streets);
    const items = buildings ?? town.buildings.map(b => ({
      ref: { id: b.id, namespace: 'pokeco' }, size: b.size,
      center: [b.center[0]+town.center[0], b.center[1]+town.center[1]],
      entrances: [[0,b.size[1]/2]],
    }));
    for (const b of items) {
      if (b.ref.namespace !== 'pokeco' || !b.entrances.length) continue;
      const [dx, dy] = b.entrances[0];
      if (dy !== b.size[1] / 2 || Math.abs(dx) > b.size[0] / 2) continue;
      const door: Point = [b.center[0] - town.center[0] + dx, b.center[1] - town.center[1] + dy];
      const id = b.ref.id;
      const { kind, path: points } = streetAccess(town, id, door);
      if (kind === 'street') continue;
      if (!points.length) continue;
      const blocked = kind !== 'spur' && points.slice(1).some(([x, y], i) => {
        const [a, b] = points[i];
        return items.some((item) => {
          const u = item.center[0] - town.center[0],
            v = item.center[1] - town.center[1];
          return (
            Math.abs(u - Math.max(Math.min(a, x), Math.min(Math.max(a, x), u))) < item.size[0] / 2 + 0.34 &&
            Math.abs(v - Math.max(Math.min(b, y), Math.min(Math.max(b, y), v))) < item.size[1] / 2 + 0.34 &&
            !(item.ref.id === id && i === points.length - 2)
          );
        });
      });
      if (blocked) continue;
      doors.push(door);
      if (kind === 'axis' && publicFeatures.has(id)) continue;
      const [[x, y], [u, v]] = points;
      const length = Math.hypot(u - x, v - y);
      const t = kind === 'spur' ? 0 : Math.min(0.45, 0.56 / length);
      // Include the final half-leg when a dynamic doorstep meets a street
      // endpoint. Butt caps still stop exactly at the door.
      const arm = kind === 'spur' && town.paths.find(path => path.length > 1 &&
        [path[0], path.at(-1)!].some(p => p[0] === x && p[1] === y));
      if (arm) {
        const [a,b] = arm[0][0] === x && arm[0][1] === y ? arm[1] : arm.at(-2)!;
        lanes.moveTo((a+x)/2, (b+y)/2);
        lanes.lineTo(x,y);
      } else lanes.moveTo(x + (u - x) * t, y + (v - y) * t);
      for (const p of points.slice(1)) lanes.lineTo(...p);
    }
    ctx.save();
    ctx.translate(...screen);
    ctx.scale(cell, cell);
    ctx.globalAlpha *= opacity;
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    const finish = style.sheets?.[town.sheetId];
    const material = finish?.material ?? style.material ?? (town.townId === 'hoenn/pacifidlog-town' ? 'wood'
      : town.townId === 'sinnoh/snowpoint-city' ? 'snow' : town.townId.endsWith('-city') ? 'stone' : 'earth');
    const color = finish?.color ?? style.color ?? colors[material];
    ctx.lineWidth = townStreetWidth;
    ctx.strokeStyle = material === 'snow' ? '#70879b' : '#78654b';
    ctx.stroke(lanes);
    ctx.lineWidth = townStreetWidth - .2;
    const level = !texture || style.mode === 'schematic' || cell < 9 ? 0 : cell >= 30 ? 128 : 64;
    ctx.strokeStyle = surface(ctx,material,color,level,finish?.density ?? style.density ?? 1,1);
    ctx.stroke(lanes);
    for (const [x, y] of doors) {
      ctx.fillStyle = '#927659';
      ctx.fillRect(x - 0.38, y, 0.76, 0.36);
      ctx.fillStyle = '#edd8b7';
      ctx.fillRect(x - 0.37, y, 0.74, 0.13);
      ctx.fillRect(x - 0.37, y + 0.18, 0.74, 0.12);
    }
    ctx.restore();
  }
  const compiled = new WeakMap<RegionalSheet['segments'], Part[]>();
  const cache = new Map<string, CanvasPattern>();
  function surface(ctx: CanvasRenderingContext2D, material: RoadMaterial, color: string,
    level: number, density: number, units: number) {
    if (!level) return color;
    const key = [material,color,level,density,units].join(':');
    let pattern = cache.get(key);
    if (!pattern) {
      pattern = ctx.createPattern(tile(material, color, level), 'repeat') ?? undefined;
      if (!pattern) return color;
      pattern.setTransform(new DOMMatrix().scale((4 * units) / level / density));
      if (cache.size >= 48) cache.delete(cache.keys().next().value!);
      cache.set(key, pattern);
    }
    return pattern;
  }
  const levels = new WeakMap<RegionalSheet['segments'], number>();
  function parts(id: string, sheet: RegionalSheet, segments: RegionalSheet['segments']) {
    const existing = compiled.get(segments);
    if (existing) return existing;
    const result: Part[] = [],
      seen = new Set<string>();
    const { runs, ground } = survey(
      sheet,
      towns.filter((t) => t.sheetId === id),
      [...riverBridges, ...landingDecks],
    );
    for (const segment of segments) {
      const key = roadId(segment);
      if (!landMode(segment.mode) || seen.has(key)) continue;
      seen.add(key);
      const finish = {
        ...style,
        ...style.sheets?.[id],
        ...style.features?.[segment.feature],
        ...style.segments?.[key],
      };
      for (const run of runs(segment, finish)) {
        const path = new Path2D();
        const xs: number[] = [],
          ys: number[] = [];
        for (const [x, y] of run.points) {
          xs.push(x + 0.5);
          ys.push(y + 0.5);
          path.lineTo((x + 0.5) * unit, (y + 0.5) * unit);
        }
        result.push({
          ...run,
          truss: run.structure && prepareTruss(
            run.structure === 'suspension' ? suspensionReach(run.points, ground) : run.points,
            run.structure, run.width, unit,
          ),
          path,
          mode: segment.mode,
          feature: segment.feature,
          bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
        });
      }
    }
    compiled.set(segments, result);
    return result;
  }
  function width(run: Run, pixels: number) {
    const t = style.mode === 'schematic' ? 1 : between((pixels - 3) / 5);
    return Math.max(2 / pixels, 0.45 + t * (run.width - 0.45));
  }
  function draw(
    ctx: CanvasRenderingContext2D,
    id: string,
    sheet: RegionalSheet,
    segments: RegionalSheet['segments'],
    pixels: number,
    origin: Point,
    viewport: Point,
    show: (id: string) => boolean,
    texture: boolean,
  ) {
    if (pixels < 3) return false;
    const visible = parts(id, sheet, segments).filter(
      ({ mode, bounds: [x, y, u, v] }) =>
        origin[0] + (u + 3) * pixels >= 0 &&
        origin[1] + (v + 3) * pixels >= 0 &&
        origin[0] + (x - 3) * pixels <= viewport[0] &&
        origin[1] + (y - 3) * pixels <= viewport[1] &&
        show('route:' + mode),
    );
    const resolution = ctx.getTransform().a * unit;
    const old = levels.get(segments) ?? 0;
    const level =
      !texture || style.mode === 'schematic'
        ? 0
        : resolution >= (old === 128 ? 24 : 30)
          ? 128
          : resolution >= (old ? 7 : 9)
            ? 64
            : 0;
    levels.set(segments, level);
    ctx.save();
    ctx.setLineDash([]);
    // Cases first, then cores. No transverse outlines at forks or material boundaries.
    for (const run of visible) {
      // An unresolved wet interval is a guide line, never paved ground.
      ctx.setLineDash(run.fallback ? [.42 * unit, .32 * unit] : []);
      ctx.lineCap = run.fallback || Object.hasOwn(approaches, run.feature) ? 'butt' : 'round';
      ctx.lineWidth = (width(run, pixels) + 2 * Math.max(1 / pixels, run.shoulder)) * unit;
      ctx.strokeStyle = run.fallback ? '#274849b0' : run.material === 'steel' ? '#415764' : run.material === 'snow' ? '#70879b' : '#78654b';
      ctx.stroke(run.path);
    }
    for (const run of visible) {
      // An unresolved wet interval is a guide line, never paved ground.
      ctx.setLineDash(run.fallback ? [.42 * unit, .32 * unit] : []);
      ctx.lineCap = run.fallback || Object.hasOwn(approaches, run.feature) ? 'butt' : 'round';
      const w = width(run, pixels);
      const color = run.fallback ? '#f6deb0' : (run.color ?? colors[run.material]);
      ctx.lineWidth = w * unit;
      ctx.strokeStyle = surface(ctx, run.material, color, run.fallback ? 0 : level, run.density, unit);
      ctx.stroke(run.path);
    }
    ctx.lineCap = 'butt';
    for (const run of visible) {
      if (run.fallback) continue;
      if (run.truss) {
        if (texture && style.mode !== 'schematic' && pixels > 4) {
          ctx.save();
          ctx.globalAlpha *= Math.min(1, (pixels - 4) / 3);
          run.truss(ctx, pixels);
          ctx.restore();
        }
        continue;
      }
      if (!level && run.mode !== 'bike') continue;
      const deck = run.material === 'wood',
        bike = run.mode === 'bike';
      const spacing = ((deck ? 0.5 : bike ? 1.15 : 0.82) * unit) / run.density;
      ctx.setLineDash([
        spacing * (deck ? 0.13 : bike ? 0.55 : 0.39),
        spacing * (deck ? 0.87 : bike ? 0.45 : 0.61),
      ]);
      ctx.lineDashOffset = run.start * unit;
      ctx.lineWidth = unit * width(run, pixels) * (deck ? 0.98 : bike ? 0.105 : 0.48);
      ctx.strokeStyle = deck ? '#533a2990' : bike ? '#fff5c4' : '#fff4db28';
      ctx.stroke(run.path);
    }
    ctx.restore();
    return true;
  }
  function hit(
    id: string,
    sheet: RegionalSheet,
    segments: RegionalSheet['segments'],
    point: Point,
    pixels: number,
    show: (id: string) => boolean,
    result: Set<string>,
  ) {
    if (pixels < 3) return;
    for (const run of parts(id, sheet, segments)) {
      const r = Math.max(4 / pixels, width(run, pixels) / 2 + Math.max(1 / pixels, run.shoulder));
      const [x, y] = point,
        [l, t, u, v] = run.bounds;
      if (
        x + 0.5 < l - r ||
        x + 0.5 > u + r ||
        y + 0.5 < t - r ||
        y + 0.5 > v + r ||
        !show('route:' + run.mode)
      )
        continue;
      for (let i = 1; i < run.points.length; i++) {
        const [a, b] = run.points[i - 1],
          dx = run.points[i][0] - a,
          dy = run.points[i][1] - b;
        const k = between(((x - a) * dx + (y - b) * dy) / (dx * dx + dy * dy || 1));
        if ((x - a - k * dx) ** 2 + (y - b - k * dy) ** 2 <= r * r) {
          result.add(run.feature);
          break;
        }
      }
    }
  }
  function scene(ctx: CanvasRenderingContext2D, path: Path2D, trail: boolean, span: number, texture: boolean) {
    const material = style.material ?? (trail ? 'gravel' : 'earth');
    const color = style.color ?? colors[material];
    ctx.lineWidth = Math.min(span, (style.width ?? span / unit) * unit);
    ctx.strokeStyle = '#775f44';
    ctx.stroke(path);
    ctx.lineWidth = Math.max(0.2 * unit, ctx.lineWidth - 2 * (style.shoulder ?? 0.12) * unit);
    ctx.strokeStyle = color;
    if (texture && style.mode !== 'schematic' && ctx.getTransform().a * unit >= 9) {
      const key = 'scene:' + material;
      let pattern = cache.get(key);
      if (!pattern) {
        pattern = ctx.createPattern(tile(material, color, 64), 'repeat') ?? undefined;
        if (pattern) {
          pattern.setTransform(new DOMMatrix().scale(1 / (style.density ?? 1)));
          if (cache.size >= 48) cache.delete(cache.keys().next().value!);
          cache.set(key, pattern);
        }
      }
      if (pattern) ctx.strokeStyle = pattern;
    }
    ctx.stroke(path);
  }
  return { draw, hit, lanes, scene };
}
export type RoadRenderer = ReturnType<typeof createRoads>;
