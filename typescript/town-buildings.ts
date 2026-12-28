import type { CaveFace } from './map-lines.js';
import type { AtlasNames, Exterior, Point } from './atlas-types.js';

type RoofKindWithRoof = 'lab' | 'house' | 'center' | 'shop' | 'gym';
export type RoofKind = RoofKindWithRoof | 'cave-entrance';
export type Building = { id: string; assetId?: string; kind: RoofKind; center: Point; size: Point; source: string; names: AtlasNames; roofColor?: string };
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
  const color = roofPalette(kind, roofColor)[0];
  stamp(ctx, kind, kind === 'house' ? 'cottage' : kind, color, 3, center, [width, height], selected);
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

// Local landing details, measured from the lagoon anchor. These short
// illustrative steps do not imply a walkable crossing of Route 126.
export const landings = new Map<string, Point>([
  ['hoenn/lavaridge-spa', [2, -5.3]],
  ['hoenn/sootopolis-gym', [0, -3.8]],
  ['hoenn/sootopolis-villa-4', [-12.2, -6]],
  ['hoenn/sootopolis-villa-5', [11.2, -7.6]],
  ['hoenn/sootopolis-mart', [-9, 8.5]],
  ['hoenn/sootopolis-center', [9, 6.8]],
]);

function paintSteps(ctx: CanvasRenderingContext2D, [x, y]: Point, [u, v]: Point) {
  const length = Math.hypot(u - x, v - y);
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(Math.atan2(v - y, u - x));
  ctx.fillStyle = '#806849';
  ctx.fillRect(0, -.53, length, 1.06);
  for (let t = 0; t < length; t += .4) {
    ctx.fillStyle = '#e3c891';
    ctx.fillRect(t, -.44, Math.min(.33, length - t), .88);
  }
  ctx.restore();
}

export function paintTownExterior(ctx: CanvasRenderingContext2D, town: TownExterior, origin: Point,
  cell: number, opacity: number, selection?: string, exteriors?: readonly Exterior[], resolveCave?: CaveResolver, streetsEnabled = true): void {
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(...origin);
  ctx.scale(cell, cell);
  if (town.townId === 'hoenn/sootopolis-city' || town.townId === 'hoenn/lavaridge-town') {
    const visible = (id: string) => !exteriors || exteriors.some(item => item.ref.id === id
      && town.buildings.some(b => b.id === id && b.center.every((number, i) => number + town.center[i] === item.center[i])));
    if (town.townId === 'hoenn/lavaridge-town') {
      if (visible('hoenn/lavaridge-spa') && visible('hoenn/lavaridge-center')) paintSteps(ctx, [2, -6.3], landings.get('hoenn/lavaridge-spa')!);
    } else {
      for (const { id, center, size } of town.buildings) {
        const landing = landings.get(id);
        if (landing && visible(id)) paintSteps(ctx, [center[0], center[1] + size[1] / 2], landing);
      }
    }
  }
  const floating = town.townId === 'hoenn/pacifidlog-town';
  const canopy = town.townId === 'hoenn/fortree-city';
  if (floating || canopy) {
    const decks = exteriors ?? town.buildings;
    const trees: Point[] = [];
    for (const building of decks) {
      const custom = 'ref' in building;
      const x = building.center[0] - (custom ? town.center[0] : 0);
      const y = building.center[1] - (custom ? town.center[1] : 0);
      const [w, h] = building.size;
      if (floating) {
        const edge = y + h / 2;
        ctx.fillStyle = '#553d2a';
        ctx.beginPath();
        ctx.roundRect(x - w / 2 - .12, edge - .49, w + .24, .88, .15);
        ctx.fill();
        for (let i = 0; i < 3; i++) {
          ctx.fillStyle = i % 2 ? '#a97a4a' : '#cf9f63';
          ctx.fillRect(x - w / 2, edge - .43 + i * .26, w, .22);
        }
      } else if ((custom ? building.ref.id : building.id).startsWith('hoenn/fortree-tree-') && y < 0) {
        trees.push([x, y + h / 4]);
      }
    }
    trees.sort((a, b) => a[0] - b[0]);
    for (let i = 1; i < trees.length; i++) {
      const [x, y] = trees[i - 1], [end, bottom] = trees[i];
      if (end - x > 9) continue;
      for (const dy of [-.35, 0, .35]) {
        ctx.beginPath();
        ctx.moveTo(x, y + dy);
        ctx.quadraticCurveTo((x + end) / 2, (y + bottom) / 2 + dy + 1, end, bottom + dy);
        ctx.strokeStyle = dy ? '#64482d' : '#bf9052';
        ctx.lineWidth = dy ? .09 : .52;
        ctx.stroke();
      }
    }
  }
  if (town.townId === 'kanto/mt-moon-square') {
    for (const run of moonGarden) paintFence(ctx, run);
  }
  // The summit has a private shop spur, unlike shared town streets.
  const showStreets = town.townId !== 'kanto/mt-moon-square' || !exteriors
    || exteriors.some(item => item.ref.id === 'kanto/mt-moon-square-shop');
  if (streetsEnabled && showStreets) {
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
    ctx.strokeStyle = floating ? '#67442d' : '#93774373';
    ctx.lineWidth = townStreetWidth;
    ctx.stroke(streets);
    ctx.strokeStyle = floating ? '#cda56e' : '#ecd69df0';
    ctx.lineWidth = .59;
    ctx.stroke(streets);
    ctx.save();
    ctx.setLineDash([.09, .37, .08, .8]);
    ctx.strokeStyle = '#98724444';
    ctx.lineWidth = .12;
    ctx.stroke(streets);
    ctx.restore();
  }
  if (exteriors) {
    for (const item of exteriors) {
      const asset = item.style?.assetId;
      if (asset && hasLandmark(asset)) {
        drawLandmark(ctx, asset, [item.center[0] - town.center[0], item.center[1] - town.center[1]],
          item.size, item.ref.id === selection, item.style?.roofColor);
        continue;
      }
      const kind = (item.style?.assetId as RoofKind | undefined) ?? 'house';
      paintRoof(ctx, {
        kind,
        center: [item.center[0] - town.center[0], item.center[1] - town.center[1]],
        size: item.size,
        roofColor: item.style?.roofColor,
      }, item.ref.id === selection, resolveCave);
    }
  } else {
    for (const building of town.buildings) {
      if (building.assetId && hasLandmark(building.assetId)) {
        drawLandmark(ctx, building.assetId, building.center, building.size, building.id === selection, building.roofColor);
      } else paintRoof(ctx, building, building.id === selection, resolveCave);
    }
  }
  ctx.restore();
}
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

// Original elevation studies, scaled to the registered footprint. Each ID
// selects a silhouette, roof enamel and a local detail (tiers, bays or badge).
type Shape = 'memorial' | 'center' | 'shop' | 'pagoda' | 'ruin' | 'radio' | 'well' | 'lantern' | 'store' | 'office' | 'hall' | 'gate' | 'dome' | 'lab' | 'gym' | 'station' | 'cottage' | 'port';
const designs: Record<string, [Shape, string, number]> = {
  'hoenn/pacifidlog-center': ['dome','#ae5448',3],
  'sinnoh/twinleaf-player': ['hall','#557b91',3],
  'sinnoh/twinleaf-rival': ['hall','#557b91',3],
  'sinnoh/twinleaf-home': ['hall','#557b91',3],
  'sinnoh/sandgem-lab': ['hall','#557b91',3],
  'sinnoh/sandgem-assistant': ['hall','#557b91',3],
  'sinnoh/jubilife-tv': ['hall','#557b91',3],
  'sinnoh/jubilife-terminal': ['hall','#557b91',3],
  'sinnoh/jubilife-school': ['hall','#557b91',3],
  'sinnoh/jubilife-poketch': ['office','#557b91',3],
  'sinnoh/jubilife-condominiums': ['hall','#557b91',3],
  'sinnoh/oreburgh-museum': ['hall','#557b91',3],
  'sinnoh/oreburgh-gym': ['gym','#557b91',3],
  'sinnoh/floaroma-flowers': ['hall','#557b91',3],
  'sinnoh/floaroma-home': ['hall','#557b91',3],
  'sinnoh/eterna-gym': ['gym','#557b91',3],
  'sinnoh/eterna-galactic': ['office','#557b91',3],
  'sinnoh/eterna-cycles': ['hall','#557b91',3],
  'sinnoh/eterna-herbs': ['hall','#557b91',3],
  'sinnoh/eterna-condominiums': ['hall','#557b91',3],
  'sinnoh/eterna-fossil': ['hall','#557b91',3],
  'sinnoh/hearthome-contest': ['hall','#557b91',3],
  'sinnoh/hearthome-club': ['hall','#557b91',3],
  'sinnoh/hearthome-poffin': ['hall','#557b91',3],
  'sinnoh/hearthome-gym': ['gym','#557b91',3],
  'sinnoh/hearthome-foreign': ['hall','#557b91',3],
  'sinnoh/hearthome-hotel': ['hall','#557b91',3],
  'sinnoh/hearthome-bebe': ['hall','#557b91',3],
  'sinnoh/solaceon-daycare': ['hall','#557b91',3],
  'sinnoh/solaceon-news': ['office','#557b91',3],
  'sinnoh/solaceon-seals': ['hall','#557b91',3],
  'sinnoh/veilstone-warehouse': ['hall','#557b91',3],
  'sinnoh/veilstone-store': ['hall','#557b91',3],
  'sinnoh/veilstone-gym': ['gym','#557b91',3],
  'sinnoh/veilstone-headquarters': ['office','#557b91',3],
  'sinnoh/veilstone-game': ['hall','#557b91',3],
  'sinnoh/veilstone-prizes': ['hall','#557b91',3],
  'sinnoh/veilstone-massage': ['hall','#557b91',3],
  'sinnoh/pastoria-gym': ['gym','#557b91',3],
  'sinnoh/pastoria-reminder': ['hall','#557b91',3],
  'sinnoh/pastoria-home': ['hall','#557b91',3],
  'sinnoh/celestic-shop': ['hall','#557b91',3],
  'sinnoh/celestic-elder': ['hall','#557b91',3],
  'sinnoh/canalave-library': ['hall','#557b91',3],
  'sinnoh/canalave-gym': ['gym','#557b91',3],
  'sinnoh/canalave-inn': ['hall','#557b91',3],
  'sinnoh/canalave-deleter': ['hall','#557b91',3],
  'sinnoh/snowpoint-gym': ['gym','#557b91',3],
  'sinnoh/snowpoint-northeast': ['hall','#557b91',3],
  'sinnoh/sunyshore-market': ['hall','#557b91',3],
  'sinnoh/sunyshore-lighthouse': ['hall','#557b91',3],
  'sinnoh/sunyshore-gym': ['gym','#557b91',3],
  'sinnoh/sunyshore-julia': ['hall','#557b91',3],
  'sinnoh/fight-frontier': ['hall','#557b91',3],
  'sinnoh/survival-battleground': ['hall','#557b91',3],
  'sinnoh/resort-villa': ['hall','#557b91',3],
  'sinnoh/resort-syndicate': ['hall','#557b91',3],
  'sinnoh/snowpoint-temple-exterior': ['hall','#557b91',3],
  'hoenn/littleroot-player': ['cottage','#387d81',3],
  'hoenn/littleroot-neighbor': ['cottage','#387d81',3],
  'hoenn/littleroot-birch': ['lab','#387d81',3],
  'hoenn/petalburg-gym': ['gym','#387d81',3],
  'hoenn/rustboro-devon': ['office','#387d81',3],
  'hoenn/rustboro-gym': ['gym','#387d81',3],
  'hoenn/rustboro-school': ['cottage','#387d81',3],
  'hoenn/dewford-hall': ['cottage','#387d81',3],
  'hoenn/dewford-gym': ['gym','#387d81',3],
  'hoenn/slateport-tent': ['dome','#387d81',3],
  'hoenn/slateport-ocean': ['hall','#387d81',3],
  'hoenn/slateport-market': ['cottage','#387d81',3],
  'hoenn/slateport-club': ['cottage','#387d81',3],
  'hoenn/slateport-shipyard': ['port','#387d81',3],
  'hoenn/mauville-gym': ['gym','#387d81',3],
  'hoenn/mauville-bike': ['cottage','#387d81',3],
  'hoenn/mauville-game': ['dome','#387d81',3],
  'hoenn/verdanturf-tent': ['dome','#387d81',3],
  'hoenn/fallarbor-tent': ['dome','#387d81',3],
  'hoenn/fallarbor-cozmo': ['cottage','#387d81',3],
  'hoenn/lavaridge-spa': ['cottage','#387d81',3],
  'hoenn/lavaridge-gym': ['gym','#387d81',3],
  'hoenn/lavaridge-herbs': ['cottage','#387d81',3],
  'hoenn/fortree-tree-1': ['cottage','#387d81',3],
  'hoenn/fortree-tree-2': ['cottage','#387d81',3],
  'hoenn/fortree-tree-3': ['cottage','#387d81',3],
  'hoenn/fortree-gym': ['gym','#387d81',3],
  'hoenn/fortree-tree-7': ['cottage','#387d81',3],
  'hoenn/lilycove-museum': ['hall','#387d81',3],
  'hoenn/lilycove-department-store': ['store','#387d81',3],
  'hoenn/lilycove-contest': ['dome','#387d81',3],
  'hoenn/mossdeep-steven': ['cottage','#387d81',3],
  'hoenn/mossdeep-gym': ['gym','#387d81',3],
  'hoenn/mossdeep-space': ['lab','#387d81',3],
  'hoenn/sootopolis-gym': ['gym','#387d81',3],
  'hoenn/sootopolis-villa-4': ['cottage','#387d81',3],
  'hoenn/sootopolis-villa-5': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-1': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-3': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-4': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-5': ['cottage','#387d81',3],
  'hoenn/pacifidlog-raft-6': ['cottage','#387d81',3],
  'hoenn/pokemon-league-exterior': ['hall','#387d81',3],
  'hoenn/sky-pillar-exterior': ['ruin','#387d81',3],
  'hoenn/weather-institute-exterior': ['lab','#387d81',3],
  'hoenn/safari-zone-exterior': ['gate','#387d81',3],
  'hoenn/cable-car-base-exterior': ['cottage','#387d81',3],
  'hoenn/battle-frontier-exterior': ['gate','#387d81',3],
  'hoenn/briney-dock-exterior': ['cottage','#387d81',3],
  'hoenn/slateport-harbor-exterior': ['port','#387d81',3],
  'hoenn/lilycove-harbor-exterior': ['port','#387d81',3],
  'johto/cherrygrove-guide-house': ['cottage','#997142',3],
  'johto/olivine-cafe': ['cottage','#377679',4],
  'johto/cianwood-studio': ['cottage','#586ca1',3],
  'johto/blackthorn-move-house': ['cottage','#606192',4],
  'kanto/fuji-house': ['cottage','#78628a',3],
  'kanto/psychic-house': ['cottage','#88567a',4],
  'kanto/copycat-house': ['cottage','#bf7c72',3],
  'kanto/celadon-restaurant': ['cottage','#ba6943',5],
  'kanto/mt-moon-square-shop': ['cottage','#537b70',3],
  'johto/sprout-tower': ['pagoda','#357969',3],
  'johto/bell-tower': ['pagoda','#a44e34',5],
  'johto/burned-tower': ['ruin','#67504c',2],
  'johto/embedded-tower-exterior': ['ruin','#84766a',3],
  'johto/slowpoke-well': ['well','#b96760',0],
  'johto/goldenrod-radio-tower': ['radio','#b55c3d',4],
  'kanto/lavender-radio-tower': ['radio','#83659d',3],
  'kanto/pokemon-tower': ['memorial','#63527d',6],
  'johto/olivine-lighthouse': ['lantern','#b54739',3],
  'johto/goldenrod-department-store': ['store','#d38637',5],
  'kanto/celadon-department-store': ['store','#318072',4],
  'kanto/silph-co': ['office','#427490',6],
  'kanto/celadon-condominiums': ['office','#537b57',4],
  'johto/goldenrod-station': ['station','#94614b',3],
  'kanto/saffron-station': ['station','#486d82',4],
  'johto/olivine-port-exterior': ['port','#387d81',3],
  'kanto/vermilion-port-exterior': ['port','#b75438',4],
  'johto/elm-lab': ['lab','#397974',2],
  'kanto/oak-lab': ['lab','#a36949',3],
  'kanto/power-plant-exterior': ['lab','#84775a',4],
  'johto/global-terminal': ['dome','#4376aa',3],
  'johto/pokeathlon-dome-exterior': ['dome','#ac5637',5],
  'johto/battle-frontier-exterior': ['dome','#5a779c',6],
  'kanto/indigo-plateau-exterior': ['hall','#655c91',6],
  'kanto/pewter-museum': ['hall','#846f56',5],
  'johto/dance-theater': ['hall','#a13f44',4],
  'kanto/soul-house': ['hall','#695779',3],
  'kanto/fighting-dojo': ['hall','#79533e',2],
  'johto/violet-academy': ['hall','#55798a',4],
  'kanto/trainer-house': ['hall','#478486',3],
  'kanto/pokemon-fan-club': ['dome','#bc6459',2],
  'johto/bell-gate': ['gate','#a44937',3],
  'johto/goldenrod-tunnel': ['gate','#597281',1],
  'johto/goldenrod-tunnel-north': ['gate','#677d89',2],
  'johto/cliff-edge-gate-exterior': ['gate','#7e5947',3],
  'johto/safari-zone-gate-exterior': ['gate','#698240',4],
  'kanto/league-reception-gate-exterior': ['gate','#525176',4],
  'kanto/cycling-road-north-gate-exterior': ['gate','#4b8292',2],
  'kanto/cycling-road-south-gate-exterior': ['gate','#64799b',2],
  'kanto/pal-park': ['gate','#478255',5],
  'johto/kurts-house': ['cottage','#526771',2],
  'johto/cianwood-pharmacy': ['cottage','#457951',3],
  'johto/team-rocket-hq': ['cottage','#876144',4],
  'johto/moomoo-farm-exterior': ['cottage','#a44735',5],
  'johto/day-care-exterior': ['cottage','#c48a35',3],
  'johto/mr-pokemon-house-exterior': ['cottage','#556aa1',2],
  'kanto/sea-cottage-exterior': ['cottage','#407892',4],
  'johto/goldenrod-game-corner': ['dome','#825997',3],
  'kanto/celadon-game-corner': ['dome','#a24c67',4],
  'johto/goldenrod-flower-shop': ['cottage','#ba5a87',4],
  'johto/goldenrod-bike-shop': ['cottage','#377e85',3],
  'kanto/red-home': ['cottage','#b85547',2],
  'kanto/blue-home': ['cottage','#426992',2],
  'johto/new-bark-player-home': ['cottage','#a65042',3],
  'johto/new-bark-neighbor-home': ['cottage','#50769b',3],
  'johto/violet-gym': ['gym','#6695ad',1],
  'johto/azalea-gym': ['gym','#718946',2],
  'johto/goldenrod-gym': ['gym','#bd7288',3],
  'johto/ecruteak-gym': ['gym','#635783',4],
  'johto/cianwood-gym': ['gym','#a35839',5],
  'johto/olivine-gym': ['gym','#657780',6],
  'johto/mahogany-gym': ['gym','#438da4',7],
  'johto/blackthorn-gym': ['gym','#655394',8],
  'kanto/pewter-gym': ['gym','#827059',1],
  'kanto/cerulean-gym': ['gym','#3d83ad',2],
  'kanto/vermilion-gym': ['gym','#b59032',3],
  'kanto/celadon-gym': ['gym','#49814e',4],
  'kanto/fuchsia-gym': ['gym','#8c619b',5],
  'kanto/saffron-gym': ['gym','#ab5769',6],
  'kanto/seafoam-gym-exterior': ['gym','#b94832',7],
  'kanto/viridian-gym': ['gym','#81654c',8],
};

export function hasLandmark(id: string) { return Object.hasOwn(designs, id); }

const illustrations = new Map(Object.entries({
  'hoenn/pacifidlog-center': 'emerald/clinic',
  'sinnoh/twinleaf-player': 'red',
  'sinnoh/twinleaf-rival': 'blue',
  'sinnoh/twinleaf-home': 'blue',
  'sinnoh/sandgem-lab': 'lab',
  'sinnoh/sandgem-assistant': 'flowers',
  'sinnoh/jubilife-tv': 'platinum/tv',
  'sinnoh/jubilife-terminal': 'arcade',
  'sinnoh/jubilife-school': 'emerald/school',
  'sinnoh/jubilife-poketch': 'office',
  'sinnoh/jubilife-condominiums': 'goldenrod',
  'sinnoh/oreburgh-museum': 'museum',
  'sinnoh/oreburgh-gym': 'emerald/stone',
  'sinnoh/floaroma-flowers': 'flowers',
  'sinnoh/floaroma-home': 'blue',
  'sinnoh/eterna-gym': 'green',
  'sinnoh/eterna-galactic': 'platinum/headquarters',
  'sinnoh/eterna-cycles': 'emerald/bike',
  'sinnoh/eterna-herbs': 'flowers',
  'sinnoh/eterna-condominiums': 'goldenrod',
  'sinnoh/eterna-fossil': 'dojo',
  'sinnoh/hearthome-contest': 'emerald/contest',
  'sinnoh/hearthome-club': 'red',
  'sinnoh/hearthome-poffin': 'flowers',
  'sinnoh/hearthome-gym': 'purple',
  'sinnoh/hearthome-foreign': 'platinum/chapel',
  'sinnoh/hearthome-hotel': 'celadon',
  'sinnoh/hearthome-bebe': 'blue',
  'sinnoh/solaceon-daycare': 'red',
  'sinnoh/solaceon-news': 'office',
  'sinnoh/solaceon-seals': 'flowers',
  'sinnoh/veilstone-warehouse': 'arcade',
  'sinnoh/veilstone-store': 'emerald/lily',
  'sinnoh/veilstone-gym': 'orange',
  'sinnoh/veilstone-headquarters': 'platinum/headquarters',
  'sinnoh/veilstone-game': 'arcade',
  'sinnoh/veilstone-prizes': 'shop',
  'sinnoh/veilstone-massage': 'flowers',
  'sinnoh/pastoria-gym': 'azure',
  'sinnoh/pastoria-reminder': 'red',
  'sinnoh/pastoria-home': 'blue',
  'sinnoh/celestic-shop': 'shop',
  'sinnoh/celestic-elder': 'dojo',
  'sinnoh/canalave-library': 'platinum/library',
  'sinnoh/canalave-gym': 'emerald/stone',
  'sinnoh/canalave-inn': 'blue',
  'sinnoh/canalave-deleter': 'red',
  'sinnoh/snowpoint-gym': 'platinum/ice',
  'sinnoh/snowpoint-northeast': 'platinum/snowy',
  'sinnoh/sunyshore-market': 'emerald/market',
  'sinnoh/sunyshore-lighthouse': 'platinum/beacon',
  'sinnoh/sunyshore-gym': 'azure',
  'sinnoh/sunyshore-julia': 'flowers',
  'sinnoh/fight-frontier': 'gate',
  'sinnoh/survival-battleground': 'dojo',
  'sinnoh/resort-villa': 'platinum/villa',
  'sinnoh/resort-syndicate': 'emerald/contest',
  'sinnoh/snowpoint-temple-exterior': 'platinum/temple',
  'hoenn/littleroot-player': 'red',
  'hoenn/littleroot-neighbor': 'blue',
  'hoenn/littleroot-birch': 'emerald/birch',
  'hoenn/petalburg-gym': 'orange',
  'hoenn/rustboro-devon': 'emerald/devon',
  'hoenn/rustboro-gym': 'emerald/stone',
  'hoenn/rustboro-school': 'emerald/school',
  'hoenn/dewford-hall': 'dojo',
  'hoenn/dewford-gym': 'orange',
  'hoenn/slateport-tent': 'emerald/tent',
  'hoenn/slateport-ocean': 'emerald/ocean',
  'hoenn/slateport-market': 'emerald/market',
  'hoenn/slateport-club': 'flowers',
  'hoenn/slateport-shipyard': 'emerald/shipyard',
  'hoenn/mauville-gym': 'azure',
  'hoenn/mauville-bike': 'emerald/bike',
  'hoenn/mauville-game': 'arcade',
  'hoenn/verdanturf-tent': 'emerald/tent',
  'hoenn/fallarbor-tent': 'emerald/tent',
  'hoenn/fallarbor-cozmo': 'blue',
  'hoenn/lavaridge-spa': 'emerald/bath',
  'hoenn/lavaridge-gym': 'orange',
  'hoenn/lavaridge-herbs': 'flowers',
  'hoenn/fortree-tree-1': 'emerald/tree',
  'hoenn/fortree-tree-2': 'emerald/tree',
  'hoenn/fortree-tree-3': 'emerald/tree',
  'hoenn/fortree-gym': 'emerald/canopy',
  'hoenn/fortree-tree-7': 'emerald/tree',
  'hoenn/lilycove-museum': 'museum',
  'hoenn/lilycove-department-store': 'emerald/lily',
  'hoenn/lilycove-contest': 'emerald/contest',
  'hoenn/mossdeep-steven': 'blue',
  'hoenn/mossdeep-gym': 'purple',
  'hoenn/mossdeep-space': 'emerald/space',
  'hoenn/sootopolis-gym': 'azure',
  'hoenn/sootopolis-villa-4': 'emerald/villa',
  'hoenn/sootopolis-villa-5': 'emerald/villa',
  'hoenn/pacifidlog-raft-1': 'emerald/raft',
  'hoenn/pacifidlog-raft-3': 'emerald/raft',
  'hoenn/pacifidlog-raft-4': 'emerald/raft',
  'hoenn/pacifidlog-raft-5': 'emerald/raft',
  'hoenn/pacifidlog-raft-6': 'emerald/raft',
  'hoenn/pokemon-league-exterior': 'emerald/league',
  'hoenn/sky-pillar-exterior': 'emerald/pillar',
  'hoenn/weather-institute-exterior': 'emerald/weather',
  'hoenn/safari-zone-exterior': 'emerald/safari',
  'hoenn/cable-car-base-exterior': 'emerald/gondola',
  'hoenn/battle-frontier-exterior': 'gate',
  'hoenn/briney-dock-exterior': 'emerald/cottage',
  'hoenn/slateport-harbor-exterior': 'emerald/port',
  'hoenn/lilycove-harbor-exterior': 'emerald/port',

  'johto/bell-gate': 'gate', 'johto/kurts-house': 'dojo', 'kanto/soul-house': 'memorial',
  'kanto/pewter-museum': 'museum', 'johto/goldenrod-flower-shop': 'flowers',
  'kanto/celadon-condominiums': 'office', 'johto/global-terminal': 'arcade',
  'johto/goldenrod-game-corner': 'arcade', 'kanto/celadon-game-corner': 'arcade',
  'johto/violet-gym': 'azure', 'johto/azalea-gym': 'green', 'johto/goldenrod-gym': 'orange',
  'johto/ecruteak-gym': 'purple', 'johto/cianwood-gym': 'orange', 'johto/olivine-gym': 'azure',
  'johto/mahogany-gym': 'azure', 'johto/blackthorn-gym': 'purple',
  'kanto/pewter-gym': 'orange', 'kanto/cerulean-gym': 'azure', 'kanto/vermilion-gym': 'orange',
  'kanto/celadon-gym': 'green', 'kanto/fuchsia-gym': 'purple', 'kanto/saffron-gym': 'purple',
  'kanto/viridian-gym': 'orange',
  'johto/bell-tower': 'bell', 'johto/burned-tower': 'ruin', 'johto/sprout-tower': 'sprout',
  'johto/olivine-lighthouse': 'lighthouse', 'johto/slowpoke-well': 'well', 'johto/dance-theater': 'theater',
  'kanto/fighting-dojo': 'dojo', 'kanto/red-home': 'red', 'kanto/blue-home': 'blue',
  'johto/new-bark-player-home': 'red', 'johto/new-bark-neighbor-home': 'blue',
  'johto/goldenrod-department-store': 'goldenrod', 'kanto/celadon-department-store': 'celadon',
  'kanto/silph-co': 'office', 'johto/goldenrod-radio-tower': 'radio', 'kanto/lavender-radio-tower': 'lavender',
  'johto/goldenrod-station': 'station', 'kanto/saffron-station': 'station',
  'johto/elm-lab': 'lab', 'kanto/oak-lab': 'lab', house: 'red', shop: 'shop', center: 'center',
}));
const artwork = new Map<string, HTMLImageElement>();
const unavailable = new Set<string>();
const loading = new Map<string, Promise<void>>();

export function loadElevation(id: string): Promise<void> | undefined {
  const name = illustrations.get(id);
  if (!name || unavailable.has(name) || artwork.has(name) || typeof Image === 'undefined') return;
  if (!loading.has(name)) {
    const image = new Image();
    image.src = new URL('buildings/' + name + '.webp', import.meta.url).href;
    loading.set(name, image.decode().then(() => { artwork.set(name, image); }, () => {
      // Keep the vector fallback if a release is unavailable offline.
      unavailable.add(name);
    }).finally(() => loading.delete(name)));
  }
  return loading.get(name);
}

// One transparent elevation per design and tint. A bounded cache keeps the
// pan/zoom path to one blit, including the shadow and the garden at its feet.
let cachedPixels = 0;
const elevations = new Map<string, HTMLCanvasElement>();

function stamp(ctx: CanvasRenderingContext2D, id: string, shape: Shape, color: string, detail: number,
  [x, y]: Point, [w, h]: Point, selected: boolean) {
  const transform = ctx.getTransform();
  const span = Math.max(w * Math.hypot(transform.a, transform.b), h * Math.hypot(transform.c, transform.d));
  const level = span <= 32 ? 32 : span <= 64 ? 64 : span <= 128 ? 128 : span <= 256 ? 256 : span <= 512 ? 512 : 1024;
  const original = designs[id]?.[1] ?? ROOFS[id as RoofKindWithRoof]?.[0];
  const art = color === original ? artwork.get(illustrations.get(id) ?? '') : undefined;
  const ready = art && art.naturalWidth > 0;
  const key = id + ':' + color + ':' + level + (ready ? ':art:' + w / h : '');
  let image = elevations.get(key);
  if (image) {
    elevations.delete(key);
  } else {
    // Downsample small roofs once. Keep the working set under 24 MiB of RGBA.
    while (cachedPixels + level * level > 6 * 1024 * 1024 || elevations.size >= 256) {
      const oldest = elevations.keys().next().value!;
      cachedPixels -= elevations.get(oldest)!.width ** 2;
      elevations.delete(oldest);
    }
    image = document.createElement('canvas');
    const resolution = Math.max(level, 128);
    image.width = image.height = resolution;
    const brush = image.getContext('2d')!;
    brush.scale(resolution / 100, resolution / 100);
    if (ready) {
      const ratio = art.naturalWidth / art.naturalHeight * h / w;
      const width = Math.min(100, 100 * ratio);
      const height = width / ratio;
      brush.fillStyle = '#253b3040';
      brush.beginPath();
      brush.ellipse(51, 94, width * .47, 5, 0, 0, Math.PI * 2);
      brush.fill();
      brush.imageSmoothingQuality = 'high';
      brush.drawImage(art, 50 - width / 2, 100 - height, width, height);
    } else paintElevation(brush, id, shape, color, detail);
    if (level < resolution) {
      const reduced = document.createElement('canvas');
      reduced.width = reduced.height = level;
      const filter = reduced.getContext('2d')!;
      filter.imageSmoothingQuality = 'high';
      filter.drawImage(image, 0, 0, level, level);
      image = reduced;
    }
    cachedPixels += level * level;
  }
  elevations.set(key, image);
  ctx.drawImage(image, x - w / 2, y - h / 2, w, h);
  if (selected) {
    ctx.save();
    ctx.strokeStyle = '#ffe597';
    ctx.lineWidth = .12;
    ctx.beginPath();
    ctx.roundRect(x - w / 2, y - h / 2, w, h, .24);
    ctx.stroke();
    ctx.restore();
  }
}

export function drawLandmark(ctx: CanvasRenderingContext2D, id: string, center: Point, size: Point,
  selected: boolean, tint?: string): void {
  const [shape, color, detail] = designs[id];
  stamp(ctx, id, shape, tint ?? color, detail, center, size, selected);
}

function paintElevation(ctx: CanvasRenderingContext2D, id: string, shape: Shape, color: string, detail: number) {
  const [, shade, sun] = roofPalette('house', color);
  const timber = '#674d39', ink = '#39403b', cream = '#fff1c5', brass = '#ecb64e';
  type Paint = string | CanvasGradient;
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  function blend(y: number, h: number, ...colors: string[]) {
    const g = ctx.createLinearGradient(0, y, 0, y + h);
    colors.forEach((c, i) => g.addColorStop(i / (colors.length - 1), c));
    return g;
  }
  function path(d: string, fill: Paint, edge?: string, width = 1.35) {
    const p = new Path2D(d);
    ctx.fillStyle = fill;
    ctx.fill(p);
    if (edge) {
      ctx.strokeStyle = edge;
      ctx.lineWidth = width;
      ctx.stroke(p);
    }
  }
  function box(x: number, y: number, w: number, h: number, c: Paint, r = 0) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.roundRect(x, y, w, h, r);
    ctx.fill();
  }
  function oval(x: number, y: number, a: number, b: number, c: Paint) {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.ellipse(x, y, a, b, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  function hedge(x: number, y: number) {
    oval(x + 1, y + 1, 8, 4, '#37472d65');
    for (const [u, v] of [[3, -5], [-3, -4], [0, -8]]) {
      oval(x + u, y + v, 5, 5, blend(y + v - 5, 10, '#b5c962', '#739848', '#37634a'));
      oval(x + u - 1, y + v - 2, 2, 1, '#e7e79799');
    }
    if (id.includes('flower')) for (const dx of [-4, 0, 4]) oval(x + dx, y - 6 - dx % 3, 1.9, 2, '#ffc7c1');
  }
  function panes(x: number, y: number, w: number, h: number, n: number) {
    const step = w / n;
    for (let i = 0; i < n; i++) {
      const a = x + step * i;
      box(a, y, step - 1, h, ink, .8);
      box(a + 1, y + 1, step - 3, h - 2, blend(y, h, '#34566b', '#73adaf', '#c8e5cb'));
      box(a + 1, y + 2, step - 3, 1.1, '#fffded96');
      box(a - .4, y + h, step, 1.2, cream);
    }
  }
  function body(x: number, y: number, w: number, bottom: number) {
    const b = x + w, h = bottom - y;
    box(x, y, w, h, blend(y, h, '#88694f', '#e4c99c', '#f9e9bd', '#bea175'), 1);
    box(x, bottom - 4, w, 4, '#776653');
    path(`M${b} ${bottom}l9 -9v-${h - 4}l-9 5Z`, '#89735d', '#5a5246');
    box(x, y, 2, h, timber);
    box(b - 2, y, 2, h, timber);
  }
  function door() {
    box(39, 73, 22, 19, timber, 1);
    box(41, 74, 18, 18, blend(74, 18, '#283743', '#74543c'));
    panes(43, 76, 15, 9, 2);
    box(49, 75, 1.5, 17, timber);
    oval(53, 87, 1, 1, brass);
    for (let i = 0; i < 3; i++) {
      box(38 - i * 2, 91 + i * 2.4, 24 + i * 4, 3, '#877760');
      box(38 - i * 2, 91 + i * 2.4, 24 + i * 4, 1.7, '#edddaf');
    }
  }
  function tiled(y: number, half: number, rise: number, curl = 0) {
    const left = 47 - half, right = 47 + half;
    const top = y - rise, a = 51 - half * .53, b = 51 + half * .53;
    const surface = `M${left} ${y - curl}Q47 ${y + curl} ${right} ${y - curl}L${b} ${top}H${a}Z`;
    path(`M${right} ${y - curl}l5 -9L${b + 2} ${top - 3}l-4 3Z`, shade, ink);
    path(surface, blend(top, rise, sun, color, shade), ink);
    ctx.save();
    ctx.clip(new Path2D(surface));
    for (let j = 0; j < 12; j++) {
      const from = a + (b - a) * j / 11, to = left + half * 2 * j / 11;
      path(`M${from} ${top}L${to} ${y}h1.7Z`, '#fff1bb4d');
    }
    for (let k = top + 5; k < y; k += 5) {
      path(`M0 ${k - curl}Q47 ${k + curl} 98 ${k - curl}`, 'transparent', '#281e242d', 1.5);
    }
    path(`M${b} ${top}L${right} ${y - curl}H${right - half * .43}Z`, '#352b383d');
    ctx.restore();
    box(a - 2, top - 2, b - a + 4, 3, shade, 1);
    box(a - 2, top - 2, b - a + 4, 1, cream);
    path(`M${left} ${y - curl}Q47 ${y + curl} ${right} ${y - curl}`, 'transparent', timber, 3);
    path(`M${left} ${y - curl - 1}Q47 ${y + curl - 1} ${right} ${y - curl - 1}`, 'transparent', sun, 1.3);
  }
  ctx.save();
  ctx.translate(53, 82);
  ctx.scale(1, .37);
  oval(0, 0, 50, 50, (() => {
    const g = ctx.createRadialGradient(0, 0, 17, 0, 0, 50);
    g.addColorStop(0, '#233823aa');
    g.addColorStop(1, '#28442500');
    return g;
  })());
  ctx.restore();
  path('M10 88L29 60L84 58L99 78L85 94L25 94Z', '#293d2f42');
  if (shape === 'well') {
    oval(49, 72, 35, 19, '#706353');
    for (let i = 0; i < 3; i++) {
      oval(49, 69 - 6 * i, 35, 18, blend(53, 28, '#716b60', '#c3b298', '#706253'));
      oval(49, 67 - 6 * i, 35, 17, '#dfcead');
    }
    oval(49, 55, 26, 12, blend(43, 24, '#161f27', '#21565e', '#52928c'));
    for (let i = 0; i < 12; i++) {
      const a = i * Math.PI / 6;
      path(`M${49 + 26 * Math.cos(a)} ${55 + 12 * Math.sin(a)}l${9 * Math.cos(a)} ${5 * Math.sin(a)}`, 'transparent', '#90836e');
    }
    for (const x of [19, 73]) {
      box(x, 26, 7, 39, timber);
      box(x, 26, 2, 39, '#cf965a');
    }
    box(25, 38, 50, 5, timber);
    box(47, 37, 2, 20, brass);
    box(42, 53, 12, 10, '#af7e49', 2);
    oval(48, 53, 6, 2, ink);
    tiled(34, 42, 22, 3);
    hedge(18, 82);
    hedge(79, 83);
    return;
  }
  if (shape === 'pagoda' || shape === 'ruin') {
    body(17, 61, 61, 92);
    if (shape === 'pagoda') {
      box(48, 1, 3, 20, timber);
      for (let i = 0; i < 4; i++) oval(49, 3 + i * 3, 1.8 + i, 1.6, brass);
    } else {
      for (const x of [24, 39, 63, 74]) {
        path(`M${x} 69l-5 -${43 + x % 16}l4 5l2 -6l6 50Z`, '#443734', '#282b27');
      }
      path('M18 37L69 21L70 26L17 42Z', '#655040', ink);
    }
    for (let i = 0; i < detail; i++) {
      const y = 73 - i * (shape === 'ruin' ? 17 : 58 / detail);
      const half = 44 - i * 4;
      body(60 - half, y - 5, half * 2 - 26, y + 8);
      panes(64 - half, y + 1, half * 2 - 33, 5, 3);
      box(55 - half, y + 7, half * 2 - 16, 2, timber);
      tiled(y, half, Math.min(18, 53 / detail), 4);
    }
    if (shape === 'ruin') {
      path('M23 37L43 49L49 43L73 70L55 65L47 72L34 53Z', '#392f2c', '#97785c');
      path('M10 78L60 50L63 54L12 83Z', '#634739', '#3c342d');
    }
  } else if (shape === 'radio') {
    const goldenrod = id === 'johto/goldenrod-radio-tower';
    body(14, 64, 64, 92);
    panes(18, 74, 18, 10, 2);
    panes(64, 74, 12, 10, 1);
    path('M11 66L21 55H91L80 66Z', sun, ink);
    box(11, 65, 70, 6, shade);
    body(29, 29, 39, 64);
    for (let i = 0; i < detail; i++) {
      const y = 31 + i * 32 / detail;
      box(26, y, 45, 3, color);
      panes(31, y + 3, 36, 32 / detail - 4, goldenrod ? 4 : 3);
    }
    path('M23 29L31 21H80L73 29Z', sun, ink);
    box(23, 28, 50, 4, shade);
    path('M38 24L50 2L62 24M44 14L56 21M56 14L44 21', 'transparent', shade, 2);
    oval(50, 3, 2, 2, '#ef6945');
    if (goldenrod) {
      box(33, 11, 34, 2, color);
      box(38, 7, 24, 2, color);
      oval(48, 67, 8, 7, shade);
      oval(48, 67, 5, 4, brass);
    } else {
      path('M62 23Q79 26 83 9Z', cream, ink);
      path('M73 20L69 11', 'transparent', timber, 2);
    }
  } else if (shape === 'lantern') {
    body(19, 70, 57, 92);
    tiled(73, 37, 16);
    path('M26 69L33 29H67L74 69Q51 79 26 69Z', blend(30, 42, '#835f52', cream, '#f9e7c8', '#ac926c'), ink);
    for (let y = 35; y <= 61; y += 13) {
      box(31, y, 39, 4, color);
      panes(43, y + 4, 12, 7, 1);
    }
    path('M57 32H67L74 69L57 73Z', '#44314548');
    box(27, 21, 46, 12, ink, 3);
    box(30, 22, 40, 9, blend(22, 9, cream, brass), 2);
    for (const x of [37, 49, 61]) box(x, 21, 2, 12, timber);
    box(23, 32, 54, 3, timber);
    tiled(21, 27, 14);
  } else if (shape === 'store' || shape === 'office' || shape === 'memorial') {
    const store = shape === 'store', memorial = shape === 'memorial';
    body(10, 22, 72, 92);
    for (let i = 0; i < detail; i++) {
      const y = 25 + i * 46 / detail;
      box(9, y - 2, 74, 3, i % 2 ? shade : color);
      panes(14, y + 1, 65, 46 / detail - 3, memorial ? 3 : store ? 6 : 5);
      path(`M82 ${y}l10 -9v4l-10 9Z`, shade);
    }
    path('M8 21L21 7H94L82 21Z', sun, ink);
    box(8, 20, 75, 5, color);
    box(23, 10, 23, 7, shade);
    box(23, 8, 23, 4, cream);
    if (memorial) {
      tiled(23, 40, 14, 3);
      box(43, 26, 11, 44, shade);
      oval(49, 34, 4, 5, brass);
    } else if (store) {
      box(52, 4, 24, 15, shade, 2);
      box(54, 5, 20, 10, cream, 1);
      for (let i = 0; i < 3; i++) box(56 + 6 * i, 7, 4, 6, color);
    }
    panes(14, 76, 64, 11, 6);
    for (let i = 0; i < 10; i++) box(6 + i * 8, 68, 8, 9, store && i % 2 ? cream : color, 2);
  } else {
    body(10, 46, 72, 92);
    panes(15, 68, 20, 14, 2);
    panes(64, 68, 15, 14, 2);
    if (shape === 'dome' || shape === 'gym' || shape === 'station' || shape === 'center') {
      const g = ctx.createRadialGradient(34, 22, 3, 48, 43, 42);
      g.addColorStop(0, sun);
      g.addColorStop(.6, color);
      g.addColorStop(1, shade);
      box(5, 43, 87, 21, shade, 7);
      path('M5 53Q5 10 50 10Q92 10 92 53Q49 66 5 53Z', g, ink);
      for (const u of [16, 29, 66, 79]) path(`M49 11Q${u} 16 ${u} 55`, 'transparent', '#fff7c555');
      box(9, 57, 78, 4, cream, 2);
      oval(48, 39, 19, 17, shade);
      oval(48, 37, 16, 15, cream);
      if (shape === 'station') {
        path('M48 26V37L57 41', 'transparent', ink, 3);
      } else if (shape === 'center') {
        path('M34 37A14 13 0 0 1 62 37Z', color);
        box(34, 36, 28, 3, ink);
        oval(48, 37, 6, 6, ink);
        oval(48, 37, 3, 3, cream);
      } else if (shape === 'gym') {
        oval(48, 37, 14, 13, shade);
        const sides = detail + 2;
        ctx.beginPath();
        for (let i = 0; i < sides; i++) {
          const angle = i * Math.PI * 2 / sides;
          ctx.lineTo(48 + 11 * Math.sin(angle), 37 - 11 * Math.cos(angle));
        }
        ctx.fillStyle = brass;
        ctx.fill();
        path('M48 27L56 39L48 36L40 39Z', cream);
      } else panes(37, 31, 23, 11, Math.min(detail, 4));
    } else if (shape === 'lab' || shape === 'port' || shape === 'shop') {
      path('M5 54L17 16H92L86 54Z', blend(16, 38, sun, color, shade), ink);
      path('M86 54L92 16L95 42L86 62Z', shade, ink);
      for (let i = 0; i < 4; i++) box(16, 21 + i * 7, 67, 1.6, '#fff6d551');
      box(5, 53, 82, 9, color);
      box(5, 54, 82, 3, cream);
      if (shape === 'shop') {
        for (let i = 0; i < 9; i++) box(6 + i * 9, 55, 9, 9, i % 2 ? cream : sun, 2);
        box(31, 26, 37, 16, cream, 3);
        box(35, 30, 29, 8, shade, 2);
      } else {
        box(17, 14, 33, 23, timber);
        panes(19, 16, 30, 18, detail);
        for (const x of [64, 76]) {
          box(x, 8, 9, 24, '#806453');
          box(x, 11, 4, 20, '#ccb392');
          box(x - 1, 8, 11, 5, shade);
        }
        if (shape === 'port') {
          oval(49, 51, 10, 10, cream);
          oval(49, 51, 6, 6, shade);
        }
      }
    } else {
      const ornate = shape === 'hall' || shape === 'gate';
      body(21, 27, 52, 53);
      panes(26, 34, 43, 10, detail);
      tiled(33, 35, 21, ornate ? 4 : 0);
      tiled(63, 44, ornate ? 17 : 22, ornate ? 5 : 0);
      if (ornate) {
        for (const x of [11, 76]) box(x, 61, 5, 29, timber);
        box(35, 49, 25, 12, timber);
        box(38, 51, 19, 8, brass);
      } else {
        path('M32 63L50 46L68 63Z', cream, timber, 2);
        oval(50, 57, 4, 4, timber);
        oval(50, 57, 2, 2, brass);
      }
    }
    tiled(74, 18, 10, 1);
  }
  if (shape === 'gate') {
    box(28, 66, 40, 26, blend(66, 26, ink, '#ad9368', '#e6d2a7'));
    box(25, 64, 46, 5, shade);
  } else door();
  if (id.endsWith('bike-shop')) {
    for (const x of [20, 34]) {
      oval(x, 79, 6, 6, ink);
      oval(x, 79, 4, 4, cream);
    }
    path('M20 79L26 69L34 79H20M25 70H21M34 79L30 66H34', 'transparent', '#aa452e', 2);
  } else if (id.endsWith('pharmacy')) {
    box(13, 64, 20, 20, cream, 3);
    box(16, 71, 14, 6, color);
    box(20, 67, 6, 14, color);
  } else if (id.endsWith('soul-house')) {
    for (const x of [20, 70]) {
      box(x, 69, 6, 20, '#85766d');
      box(x - 2, 66, 10, 8, cream);
      box(x - 3, 64, 12, 3, shade);
    }
  } else if (id.endsWith('dance-theater')) {
    for (const x of [18, 29, 69, 80]) {
      oval(x, 68, 5, 9, '#ac4232');
      oval(x - 1, 66, 2, 5, '#ffaf5c');
    }
  } else if (id.endsWith('power-plant-exterior')) {
    path('M52 26L38 47H47L41 62L61 40H51L58 26Z', brass, ink);
  } else if (id.endsWith('goldenrod-department-store')) {
    // Rooftop terrace and round shop sign, distinct from Celadon's canopy.
    box(17, 7, 29, 8, shade);
    for (const x of [20, 28, 36]) box(x, 4, 4, 11, cream);
    oval(65, 15, 12, 12, shade);
    oval(65, 15, 9, 9, brass);
    oval(65, 15, 5, 5, cream);
  }
  if (shape !== 'ruin' && shape !== 'port') {
    hedge(12, 92);
    hedge(82, 89);
  }
}
