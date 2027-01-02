import { roadBoundary, crossings, roadJoin, laneCurve, continuousLanes } from './road-joins.js';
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
  villageReach,
  validateRoadStyle,
  type RoadStyle,
  type RoadMaterial,
  type Run,
} from './road-model.js';
import type { Point, Exterior } from './atlas-types.js';
import type { RegionalSheet } from './regional.js';
import type { WorldSheetData } from './world-sheets.js';

type Paving = RoadMaterial | 'setts' | 'limestone' | 'terracotta' | 'granite';
const colors: Record<Paving, string> = {
  setts: '#a9aaa1',
  limestone: '#e1cfab',
  terracotta: '#cc9e82',
  granite: '#a6b6bc',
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
function cityStone(feature: string): Paving {
  switch (feature) {
    case 'kalos/lumiose-ring': return 'setts';
    case 'kalos/lumiose-avenues': return 'limestone';
    case 'kalos/lumiose-station': return 'granite';
    default: return 'stone';
  }
}

type Part = Run & {
  paving: Paving;
  junctions?: {other: Part; at: Point}[];
  body?: Path2D;
  cap?: Point;
  seam?: NonNullable<ReturnType<typeof roadJoin>>;
  next?: Run & { paving: Paving };
  join?: ReturnType<typeof compileJoin>;
  truss?: ReturnType<typeof prepareTruss>; path: Path2D; mode: string; feature: string; bounds: number[] };
const between = (v: number) => Math.max(0, Math.min(1, v));
const unit = 16;
function world([x,y]: Point): [number,number] {
  return [(x+.5)*unit,(y+.5)*unit];
}

function casing(run: Run) {
  return run.fallback ? '#274849b0' : run.material === 'steel' ? '#415764'
    : run.material === 'snow' ? '#70879b' : '#78654b';
}

function compileJoin(join: NonNullable<ReturnType<typeof roadJoin>>, next: Run) {
  const steps = 12;
  function ribbon(shoulder: boolean, from = 0) {
    const path = new Path2D();
    for (let i = from; i <= steps; i++) path.lineTo(...world(join.section(i/steps, shoulder)[0]));
    for (let i = steps; i >= from; i--) path.lineTo(...world(join.section(i/steps, shoulder)[1]));
    path.closePath();
    return path;
  }
  // Nested fills keep the original world-space texture on both sides.
  // Correct for source-over compositing to get a smoothstep opacity ramp.
  const bands = [];
  let previous = 0;
  for (let i = 1; i < steps; i++) {
    if (join.deck && i !== steps/2) continue;
    const t = i/(steps-1);
    const opacity = join.deck ? 1 : t*t*(3-2*t);
    bands.push({path: ribbon(false,i), alpha: (opacity-previous)/(1-previous)});
    previous = opacity;
  }
  return {edge: ribbon(true), core: ribbon(false), bands, next, start: join.start, end: join.end};
}

function street(path: Path2D, points: readonly Point[], pinned?: Set<string>) {
  path.moveTo(...points[0]);
  for (let i = 1; i < points.length; i++) {
    const turn = i+1 < points.length && !pinned?.has(points[i].join()) && laneCurve(points[i-1],points[i],points[i+1]);
    if (turn) {
      path.lineTo(...turn[0]);
      path.quadraticCurveTo(...points[i],...turn[1]);
    } else path.lineTo(...points[i]);
  }
}

function tile(material: Paving, color: string, size: number) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const c = canvas.getContext('2d')!;
  c.scale(size / 64, size / 64);
  c.fillStyle = color;
  c.fillRect(0, 0, 64, 64);
  let seed = 3727;
  const random = () => (seed = (Math.imul(1664525, seed) + 1013904223) >>> 0) / 4294967296;
  // Integer repetitions keep the masonry bond continuous at tile edges.
  if (material === 'limestone' || material === 'setts' || material === 'granite' || material === 'terracotta') {
    const [w,h] = material === 'limestone' ? [16,16] : material === 'granite' ? [32,16]
      : material === 'setts' ? [8,8] : [8,4];
    for (let y = 0; y < 64; y += h) {
      const offset = material === 'limestone' ? 0 : (y/h % 2)*w/2;
      for (let x = offset; x < 64; x += w) {
        const tone = random() > .5 ? '#fff5dd25' : '#45332414';
        for (const u of [x,x-64]) {
          c.fillStyle = '#43363344';
          c.fillRect(u,y,w,1);
          c.fillRect(u,y,1,h);
          c.fillStyle = '#fff8d954';
          c.fillRect(u+1,y+1,w-1,1);
          c.fillStyle = tone;
          c.fillRect(u+1,y+2,w-1,h-2);
        }
      }
    }
  }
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

// Clip the blend to the original two road cores by stroking the same paths.
// No circular patch can spill onto the bank, a roof or a neighbouring lot.
function feather(ctx: CanvasRenderingContext2D, at: Point, radius: number, color: string, scale: number) {
  const [x,y] = at;
  // Limit expensive night filters and path rasterization to the join.
  const r = (radius+.83)*scale;
  ctx.beginPath();
  ctx.rect(x-r,y-r,2*r,2*r);
  ctx.clip();
  const fade = ctx.createRadialGradient(x,y,radius*scale, x,y,(radius+.83)*scale);
  fade.addColorStop(0,color);
  fade.addColorStop(.5,color+'80');
  fade.addColorStop(1,color+'00');
  ctx.strokeStyle = fade;
}

function outsideRoad(line: Point[], radius: number) {
  const mask = new Path2D();
  mask.rect(-4096,-4096,8192,8192);
  const edge = roadBoundary(line,radius);
  if (edge.length) {
    mask.moveTo(...edge[0]);
    for (let i = 1; i < edge.length; i++) mask.lineTo(...edge[i]);
    mask.closePath();
  }
  return mask;
}

function streetLevel(run: Part) {
  return !run.fallback && !run.structure && run.material !== 'wood' && run.material !== 'steel' && (run.mode === 'walk' || run.mode === 'trail');
}

export function createRoads(
  style: RoadStyle,
  sheets: readonly WorldSheetData[],
  towns: readonly import('./town-buildings.js').TownExterior[] = [],
) {
  const publicFeatures = new Set(sheets.flatMap(({ sheet }) => sheet.segments.map((s) => s.feature)));
  validateRoadStyle(style, sheets);
  const laneCache = new WeakMap<import('./town-buildings.js').TownExterior, Path2D>();
  const painted = new Map<string,Part[]>();
  const taps = new WeakMap<import('./town-buildings.js').TownExterior, WeakMap<Part,{line: Point[]; points: Point[]; mask: Path2D}>>();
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
      const connected = continuousLanes(paths, town.buildings.map(b =>
        [b.center[0], b.center[1]+b.size[1]/2]));
      const stops = new Set(connected.flatMap(path => [path[0].join(),path.at(-1)!.join()]));
      for (const path of connected) street(streets, path, stops);
      for (const path of laneElbows(town.townId, connected)) {
        streets.moveTo(...path[0]);
        for (const p of path.slice(1)) streets.lineTo(...p);
      }
      laneCache.set(town, streets);
    }
    const lanes = new Path2D(streets);
    const spurs: Point[][] = [];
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
      const branch: Point[] = [[x + (u-x)*t, y + (v-y)*t], ...points.slice(1)];
      if (arm) {
        const [a,b] = arm[0][0] === x && arm[0][1] === y ? arm[1] : arm.at(-2)!;
        branch.unshift([(a+x)/2, (b+y)/2]);
      }
      street(lanes,branch);
      spurs.push(branch);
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
    const paving = town.townId === 'kalos/lumiose-city' && style.mode !== 'schematic' &&
      !finish?.material && !style.material && !finish?.color && !style.color ? 'terracotta' : material;
    const color = finish?.color ?? style.color ?? colors[paving];
    ctx.save();
    const [cx,cy] = town.center;
    const fades: {at:Point; radius:number; color:string}[] = [];
    const canvasWidth = ctx.canvas.width, canvasHeight = ctx.canvas.height;
    const camera = ctx.getTransform();
    let reach = 0;
    for (const paths of [town.paths,spurs]) for (const path of paths)
      for (const [x,y] of path) reach = Math.max(reach,Math.abs(x),Math.abs(y));
    reach += townStreetWidth/2 + 1; // The maximum configured half-width is one cell.
    let survey = taps.get(town);
    if (!survey) taps.set(town,survey = new WeakMap());
    for (const run of painted.get(town.sheetId) ?? []) {
      if (!streetLevel(run)) continue;
      const [l,t,r,b] = run.bounds;
      if (cx+reach < l || cy+reach < t || cx-reach > r || cy-reach > b) continue;
      let cached = survey.get(run);
      if (!cached) {
        const line: Point[] = run.points.map(([x,y]) => [x+.5-cx,y+.5-cy]);
        const points = town.paths.flatMap(path => crossings(line,path));
        survey.set(run,cached = {line,points,mask: outsideRoad(line,run.width/2-.01)});
      }
      const {line,points} = cached;
      const all = spurs.length ? points.concat(spurs.flatMap(path => crossings(line,path))) : points;
      const size = width(run,cell);
      ctx.clip(cell >= 8 ? cached.mask : outsideRoad(line,size/2-.01),'evenodd');
      const radius = size/2;
      for (const [i,at] of all.entries()) {
        const x = camera.e + at[0]*camera.a, y = camera.f + at[1]*camera.d;
        const pad = (radius+.83)*camera.a;
        if (x < -pad || y < -pad || x > canvasWidth+pad || y > canvasHeight+pad) continue;
        if (all.some(([x,y],j) => j<i && Math.hypot(at[0]-x,at[1]-y)<.5)) continue;
        fades.push({at,radius,color:run.color ?? colors[run.paving]});
      }
    }
    ctx.lineWidth = townStreetWidth;
    ctx.strokeStyle = material === 'snow' ? '#70879b' : '#78654b';
    ctx.stroke(lanes);
    ctx.lineWidth = townStreetWidth - .2;
    const level = !texture || style.mode === 'schematic' || cell < 9 ? 0 : cell >= 30 ? 128 : 64;
    ctx.strokeStyle = surface(ctx,paving,color,level,finish?.density ?? style.density ?? 1,1);
    ctx.stroke(lanes);
    for (const fade of fades) {
      ctx.save();
      feather(ctx,fade.at,fade.radius,fade.color,1);
      ctx.stroke(lanes);
      ctx.restore();
    }
    ctx.restore();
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
  function surface(ctx: CanvasRenderingContext2D, material: Paving, color: string,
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
      const spans = runs(segment, finish);
      const paving = (run: Run) =>
        run.material === 'stone' && !finish.material && !finish.color && style.mode !== 'schematic'
          ? cityStone(segment.feature) : run.material;
      const joins = spans.slice(1).map((b,i) => roadJoin(spans[i],b));
      for (const [i,run] of spans.entries()) {
        const before = joins[i-1], after = joins[i];
        const body = before || after ? new Path2D() : undefined;
        if (body) {
          // Overlap the end of the ribbon by a sub-cell sliver to avoid
          // antialiasing cracks on fractional camera positions.
          body.moveTo(...world(before?.end ?? run.points[0]));
          for (const p of run.points.slice(1,-1)) body.lineTo(...world(p));
          body.lineTo(...world(after?.start ?? run.points.at(-1)!));
        }
        const path = new Path2D();
        const xs: number[] = [],
          ys: number[] = [];
        for (const [x, y] of run.points) {
          xs.push(x + 0.5);
          ys.push(y + 0.5);
          path.lineTo((x + 0.5) * unit, (y + 0.5) * unit);
        }
        result.push({
          ...run, body,
          paving: paving(run),
          cap: body && !Object.hasOwn(approaches, segment.feature)
            ? (!before ? run.points[0] : !after ? run.points.at(-1) : undefined) : undefined,
          seam: after, next: after && {...spans[i+1], paving: paving(spans[i+1])},
          truss: run.structure && prepareTruss(
            run.structure === 'suspension' ? suspensionReach(run.points, ground) :
              segment.feature === 'unova/village-bridge' ? villageReach(run.points, ground) : run.points,
            run.structure, run.width, unit, segment.feature,
          ),
          path,
          mode: segment.mode,
          feature: segment.feature,
          bounds: [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)],
        });
      }
    }
    // The station walk shares its first block with an avenue. Keep the
    // richer plaza finish on top across the entire common stretch.
    if (result.some(r => r.paving === 'granite'))
      result.sort((a,b) => Number(b.paving === 'granite') - Number(a.paving === 'granite'));
    const groundRuns = style.mode === 'schematic' ? [] : result.filter(streetLevel);
    for (const [i,run] of groundRuns.entries()) {
      const [x,y,u,v] = run.bounds;
      for (let j = 0; j < i; j++) {
        const other = groundRuns[j];
        if (run.feature === other.feature || (run.paving === other.paving && run.color === other.color)) continue;
        const [l,t,r,b] = other.bounds;
        if (x>r || y>b || u<l || v<t) continue;
        for (const at of crossings(run.points,other.points))
          (run.junctions ??= []).push({other,at: world(at)});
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
    if (style.mode !== 'schematic') painted.set(id,visible);
    ctx.save();
    ctx.setLineDash([]);
    const detail = pixels >= 8 && style.mode !== 'schematic';
    const paint = (run: Run, paving: Paving) => surface(ctx, paving, run.color ?? colors[paving], level, run.density, unit);
    ctx.lineJoin = 'round';
    // Cases first, then cores. Keep the uncut path for dashes and hit tests.
    for (const edge of [true,false]) {
      for (const run of visible) {
        const body = detail && run.body;
        ctx.setLineDash(run.fallback ? [.42 * unit, .32 * unit] : []);
        ctx.lineCap = body || run.fallback || Object.hasOwn(approaches, run.feature) ? 'butt' : 'round';
        ctx.lineWidth = (width(run, pixels) + (edge ? 2 * Math.max(1 / pixels, run.shoulder) : 0)) * unit;
        ctx.strokeStyle = edge
          ? casing(run)
          : run.fallback ? '#f6deb0' : paint(run,run.paving);
        ctx.stroke(body || run.path);
        if (!body) continue;
        ctx.fillStyle = ctx.strokeStyle;
        if (run.cap) {
          ctx.beginPath();
          ctx.arc(...world(run.cap), ctx.lineWidth/2, 0, Math.PI*2);
          ctx.fill();
        }
        if (!run.seam || !run.next) continue;
        const join = run.join ??= compileJoin(run.seam, run.next);
        if (edge && casing(run) !== casing(join.next)) {
          const fade = ctx.createLinearGradient(...world(join.start), ...world(join.end));
          fade.addColorStop(0, casing(run));
          fade.addColorStop(1, casing(join.next));
          ctx.fillStyle = fade;
        }
        ctx.fill(edge ? join.edge : join.core);
        if (edge) continue;
        const opacity = ctx.globalAlpha;
        ctx.fillStyle = paint(join.next,run.next.paving);
        for (const band of join.bands) {
          ctx.globalAlpha = opacity * band.alpha;
          ctx.fill(band.path);
        }
        ctx.globalAlpha = opacity;
      }
    }
    ctx.lineCap = 'butt';
    ctx.setLineDash([]);
    if (detail) for (const run of visible) {
      if (!run.junctions) continue;
      for (const {other,at} of run.junctions) {
        if (!visible.includes(other)) continue;
        ctx.save();
        const priority = (arm: Part) => arm.paving === 'setts' ? 3 : arm.paving === 'limestone' ? 2 : arm.width;
        const main = priority(run) > priority(other) ? run : other;
        const branch = main === run ? other : run;
        feather(ctx,at,main.width/2,main.color ?? colors[main.paving],unit);
        ctx.lineWidth = branch.width*unit;
        ctx.stroke(branch.body ?? branch.path);
        ctx.lineWidth = main.width*unit;
        ctx.strokeStyle = paint(main,main.paving);
        ctx.stroke(main.body ?? main.path);
        ctx.restore();
      }
    }
    for (const run of visible) {
      if (run.fallback) continue;
      if (run.truss) {
        if (texture && style.mode !== 'schematic' && pixels > 4) {
          ctx.save();
          ctx.globalAlpha *= Math.min(1, (pixels - 4) / 3);
          run.truss(ctx, pixels, show('buildings'));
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
