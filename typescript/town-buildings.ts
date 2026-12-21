import type { CaveFace } from './map-lines.js';
import type { AtlasNames, Exterior, Point } from './atlas-types.js';

type RoofKindWithRoof = 'lab' | 'house' | 'center' | 'shop' | 'gym';
export type RoofKind = RoofKindWithRoof | 'cave-entrance';
export type Building = { id: string; kind: RoofKind; center: Point; size: Point; source: string; names: AtlasNames; roofColor?: string };
export type TownExterior = { sheetId: string; townId: string; center: Point; world: Point; cell: number;
  paths: readonly (readonly Point[])[]; buildings: readonly Building[] };

export const townStreetWidth = .82;

const ROOFS: Record<RoofKindWithRoof, readonly [roof: string, shadow: string, light: string]> = {
  lab: ['#327673', '#245856', '#7cb3a8'], house: ['#aa634c', '#784536', '#d28e6a'],
  center: ['#bd5e64', '#8f3e51', '#e38f90'], shop: ['#496d97', '#355374', '#7cabc1'],
  gym: ['#96775c', '#6e543c', '#cfab80'],
};

export function townBuildingOpacity(cellPixels: number): number {
  const t = Math.min(1, Math.max(0, (cellPixels - 6) / 4));
  return t * t * (3 - 2 * t);
}

const streetPaths = new WeakMap<TownExterior, Path2D>();

function polygon(ctx: CanvasRenderingContext2D, fill: string, points: readonly Point[]): void {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function roofPalette(kind: RoofKindWithRoof, roofColor?: string): readonly [roof: string, shadow: string, light: string] {
  if (!roofColor || !/^#[0-9a-fA-F]{6}$/.test(roofColor)) return ROOFS[kind];
  const r = parseInt(roofColor.slice(1, 3), 16);
  const g = parseInt(roofColor.slice(3, 5), 16);
  const b = parseInt(roofColor.slice(5, 7), 16);
  const hex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const shadow = `#${hex(r * 0.72)}${hex(g * 0.72)}${hex(b * 0.72)}`;
  const light = `#${hex(r + (255 - r) * 0.35)}${hex(g + (255 - g) * 0.35)}${hex(b + (255 - b) * 0.35)}`;
  return [roofColor, shadow, light];
}

// One transparent, original rock shelf shared by regional and editable mouths.
// The bottom centre is the route anchor. Keep the recess higher against the slope.
let caveStamp: HTMLCanvasElement | undefined;
function makeCaveStamp(): HTMLCanvasElement {
  const canvas = document.createElement('canvas');
  canvas.width = 200;
  canvas.height = 144;
  const ctx = canvas.getContext('2d')!;
  ctx.scale(2, 2);
  const wash = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.save();
    ctx.translate(x, y);
    ctx.scale(w, h);
    const fade = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    fade.addColorStop(0, color);
    fade.addColorStop(1, color.slice(0, 7) + '00');
    ctx.fillStyle = fade;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  };
  const layer = (path: string, fill: string | CanvasGradient) => {
    ctx.fillStyle = fill;
    ctx.fill(new Path2D(path));
  };
  wash(50, 37, 50, 36, '#373c40ed');
  wash(52, 50, 48, 13, '#373130ae');
  wash(49, 57, 27, 15, '#d8b981c9');

  // Fractured bedding, lit from the upper left. Translucent edges carry
  // through the underlying terrain colour without reading the map canvas.
  layer('M5 49L16 33L25 29L36 19L51 20L60 16L73 24L82 26L94 49L75 54L21 52Z', '#58574e90');
  layer('M9 45L27 21L38 20L49 15L45 25L26 34L19 45Z', '#cfbf987e');
  layer('M23 35L35 23L44 23L38 27L57 22L73 26L79 34L58 30L39 33Z', '#e2cda593');
  layer('M67 29L77 27L87 38L82 37L91 48L72 51Z', '#504d48ae');
  layer('M14 50L24 36L37 30L29 47L23 52Z', '#88816c');
  layer('M16 46L25 35L32 34L25 38Z', '#e9d4a9ac');
  const recess = ctx.createLinearGradient(48, 32, 51, 54);
  recess.addColorStop(0, '#121922');
  recess.addColorStop(.56, '#22252b');
  recess.addColorStop(.84, '#49403a');
  recess.addColorStop(1, '#978266');
  layer('M23 51L28 39L33 37L36 32L47 29L55 30L59 28L68 33L74 43L76 51Q52 48 23 51Z', recess);
  layer('M26 47L31 33L45 29L37 35L34 43Z', '#5f5a50b3');
  layer('M64 32L74 37L80 51L71 49Z', '#777160');
  layer('M69 34L75 36L81 46L76 43Z', '#e2cca18a');
  layer('M26 52Q49 46 73 51L66 55L51 53L40 56Z', '#b09977a6');
  layer('M36 52L48 50L63 51L50 52Z', '#efd6a473');

  // Deterministic talus clusters; leave the central approach walkable.
  let seed = 73;
  const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
  for (let i = 0; i < 74; i++) {
    const side = i % 2 ? 1 : -1;
    const x = 50 + side * (15 + 30 * random());
    const y = 47 + random() * 13 - Math.abs(x - 50) * .13;
    const r = (.4 + 4 * random() ** 4) * Math.min(1, (61 - y) / 7);
    ctx.globalAlpha = .35 + random() * .55;
    polygon(ctx, '#484640', [[x-r,y],[x,y-r],[x+r,y],[x+r*1.3,y+r*.6],[x-r,y+r*.45]]);
    polygon(ctx, '#dbc698', [[x-r,y],[x,y-r],[x+r*.65,y-r*.5],[x,y]]);
  }
  // Broken mineral highlights follow the strata, never the dark opening.
  ctx.globalCompositeOperation = 'source-atop';
  for (let i = 0; i < 420; i++) {
    const x = 9 + random() * 82;
    const y = 16 + random() * 36;
    if (y > 28 && Math.abs(x - 50) < 12 + (y - 28) * .66) continue;
    ctx.globalAlpha = .1 + random() * .26;
    const length = .4 + random() * 3.2;
    polygon(ctx, i % 2 ? '#fff1c4' : '#392f2a', [[x,y],[x+length,y-1.4],[x+.6,y+.5]]);
  }
  return canvas;
}

export function paintCaveExterior(ctx: CanvasRenderingContext2D, center: Point, size: Point, selected: boolean,
  { offset: [dx, dy], angle }: CaveFace): void {
  caveStamp ??= makeCaveStamp();
  ctx.save();
  ctx.translate(...center);
  // Limit the threshold wash to the Seafoam proportions, even when the
  // nearest route node is several cells away. Routes own the longer line.
  ctx.translate(dx, dy + size[1] / 2);
  ctx.rotate(angle);
  const reach = size[0] * .2;
  const scale = reach / Math.max(reach, Math.hypot(dx, dy));
  const x = (-dx * Math.cos(angle) - dy * Math.sin(angle)) * scale;
  const y = (dx * Math.sin(angle) - dy * Math.cos(angle)) * scale;
  const path = ctx.createLinearGradient(0, 0, x, y);
  path.addColorStop(0, '#76604c');
  path.addColorStop(.46, '#b69b72da');
  path.addColorStop(1, '#ecd39a00');
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.quadraticCurveTo(0, y * .7, x, y);
  ctx.lineCap = 'round';
  ctx.lineWidth = reach;
  ctx.strokeStyle = path;
  ctx.stroke();
  ctx.translate(0, -size[1] * .18);
  ctx.scale(size[0] / 100, size[1] / 72);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(caveStamp, -50, -36, 100, 72);
  if (selected) {
    ctx.strokeStyle = '#ffe596';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.ellipse(0, 6, 33, 17, 0, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.restore();
}

export type CaveResolver = (center: Point, size: Point) => CaveFace | undefined;

export function paintRoof(ctx: CanvasRenderingContext2D, building: Pick<Building, 'kind' | 'center' | 'size'> & { roofColor?: string }, selected: boolean, resolveCave?: CaveResolver): void {
  const { kind, center, size: [width, height], roofColor } = building;
  if (kind === 'cave-entrance') {
    const face = resolveCave?.(center, building.size);
    if (face) paintCaveExterior(ctx, center, building.size, selected, face);
    return;
  }
  const [roof, shadow, light] = roofPalette(kind, roofColor);
  const x = -width / 2;
  const y = -height / 2;
  const edge = height * .25;
  const canopyBottom = y + height * .76;
  const gable = kind === 'house';
  ctx.save();
  ctx.translate(...center);
  ctx.beginPath();
  ctx.roundRect(x + .18, y + .23, width + .12, height + .1, .16);
  ctx.fillStyle = '#173e3a53';
  ctx.fill();
  ctx.beginPath();
  ctx.roundRect(x, y, width, height, .16);
  ctx.fillStyle = '#e7d1a5';
  ctx.fill();
  ctx.strokeStyle = selected ? '#ffe596' : '#354448';
  ctx.lineWidth = selected ? .14 : .09;
  ctx.stroke();
  polygon(ctx, shadow, [[x, canopyBottom], [x + width, canopyBottom], [x + width, y + edge],
    [x + width / 2, y + .07], [x, y + edge]]);
  if (gable) {
    polygon(ctx, roof, [[x + .05, y + edge], [0, y + .07], [0, canopyBottom], [x + .05, canopyBottom]]);
    polygon(ctx, light, [[x + .22, y + edge], [0, y + .08], [0, y + .15], [x + .22, y + edge + .1]]);
  } else {
    polygon(ctx, roof, [[x + .09, y + .2], [x + width - .09, y + .2], [x + width - .09, canopyBottom - .19], [x + .09, canopyBottom - .19]]);
    ctx.fillStyle = light;
    ctx.fillRect(x + .24, y + .33, width - .48, .12);
    ctx.fillStyle = '#e0ebdbbd';
    const markY = y + (canopyBottom - y) * .58;
    if (kind === 'center') {
      ctx.fillRect(-.25, markY - .065, .5, .13);
      ctx.fillRect(-.065, markY - .25, .13, .5);
    } else ctx.fillRect(-.34, markY - .1, .68, .20);
  }
  ctx.beginPath();
  for (let row = 1; row <= 3; row++) {
    const stripe = canopyBottom - .18 - row * .18;
    ctx.moveTo(x + .17, stripe);
    ctx.lineTo(x + width - .17, stripe);
  }
  ctx.strokeStyle = '#fff0bc29';
  ctx.lineWidth = .035;
  ctx.stroke();
  ctx.fillStyle = '#4b6c76';
  ctx.fillRect(x + .35, canopyBottom + .13, .43, height * .11);
  ctx.fillRect(x + width - .78, canopyBottom + .13, .43, height * .11);
  ctx.fillStyle = '#6d5b50';
  ctx.fillRect(-.23, canopyBottom + .09, .46, height * .24 - .09);
  ctx.restore();
}

// Low split rails in local cell coordinates. Break the runs at garden gates.
function paintFence(ctx: CanvasRenderingContext2D, run: readonly Point[]): void {
  ctx.save();
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  function rail(height: number, color: string, width: number) {
    ctx.beginPath();
    for (const [x, y] of run) ctx.lineTo(x, y - height);
    ctx.lineWidth = width;
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  rail(-.05, '#34492854', .2);
  rail(.22, '#604e38', .19);
  rail(.26, '#dfbd82', .095);
  function post(x: number, y: number) {
    ctx.fillStyle = '#665137';
    ctx.fillRect(x - .092, y - .43, .184, .47);
    ctx.fillStyle = '#bf9061';
    ctx.fillRect(x - .065, y - .36, .092, .34);
    ctx.fillStyle = '#ffe4a6';
    ctx.fillRect(x - .085, y - .46, .17, .095);
  }
  post(...run[0]);
  for (let i = 1; i < run.length; i++) {
    const [x, y] = run[i - 1];
    const dx = run[i][0] - x, dy = run[i][1] - y;
    const count = Math.ceil(Math.hypot(dx, dy) / .84);
    for (let j = 1; j <= count; j++) post(x + dx * j / count, y + dy * j / count);
  }
  ctx.restore();
}

const moonGarden: readonly (readonly Point[])[] = [
  [[-13.4, 4.4], [-15.1, 4.2], [-16.8, 2], [-16.8, -3.1], [-15.2, -5], [-8.8, -5.2], [-7.7, -4.3], [-7.7, -1.2]],
  [[-7.7, .9], [-7.8, 3.1], [-9.3, 4.4], [-11.5, 4.4]],
];

export function paintTownExterior(ctx: CanvasRenderingContext2D, town: TownExterior, origin: Point,
  cell: number, opacity: number, selection?: string, exteriors?: readonly Exterior[], resolveCave?: CaveResolver): void {
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(...origin);
  ctx.scale(cell, cell);
  if (town.townId === 'kanto/mt-moon-square') {
    for (const run of moonGarden) paintFence(ctx, run);
  }
  // The summit has a private shop spur, unlike shared town streets.
  const showStreets = town.townId !== 'kanto/mt-moon-square' || !exteriors
    || exteriors.some(item => item.ref.id === 'kanto/mt-moon-square-shop');
  if (showStreets) {
    let streets = streetPaths.get(town);
    if (!streets) {
      streets = new Path2D();
      for (const path of town.paths) {
        streets.moveTo(...path[0]);
        for (const point of path.slice(1)) streets.lineTo(...point);
      }
      streetPaths.set(town, streets);
    }
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#5b694967';
    ctx.lineWidth = townStreetWidth;
    ctx.stroke(streets);
    ctx.strokeStyle = '#e6d2a7';
    ctx.lineWidth = .59;
    ctx.stroke(streets);
  }
  if (exteriors) {
    for (const item of exteriors) {
      const kind = (item.style?.assetId as RoofKind | undefined) ?? 'house';
      paintRoof(ctx, {
        kind,
        center: [item.center[0] - town.center[0], item.center[1] - town.center[1]],
        size: item.size,
        roofColor: item.style?.roofColor,
      }, item.ref.id === selection, resolveCave);
    }
  } else {
    for (const building of town.buildings) paintRoof(ctx, building, building.id === selection, resolveCave);
  }
  ctx.restore();
}

/** Windows use the same facade rectangles as paintRoof, including edited positions. */
export function paintTownLights(ctx: CanvasRenderingContext2D, town: TownExterior, origin: Point,
  cell: number, opacity: number, glow: (ctx: CanvasRenderingContext2D, point: Point, radius: number, opacity: number) => void,
  exteriors?: readonly Exterior[]): void {
  const buildings = exteriors ? exteriors.map(item => ({ kind: item.style?.assetId ?? 'house',
    center: [item.center[0] - town.center[0], item.center[1] - town.center[1]] as Point, size: item.size })) : town.buildings;
  ctx.save();
  ctx.translate(...origin);
  ctx.scale(cell, cell);
  ctx.globalAlpha *= opacity;
  for (const { kind, center: [cx, cy], size: [width, height] } of buildings) {
    if (kind === 'cave-entrance') continue;
    const y = cy - height / 2 + height * .76 + .13;
    for (const x of [cx - width / 2 + .35, cx + width / 2 - .78]) {
      glow(ctx, [x + .215, y + height * .055], .72, .7);
      ctx.fillStyle = '#ffe0a3';
      ctx.fillRect(x, y, .43, height * .11);
    }
  }
  ctx.restore();
}
