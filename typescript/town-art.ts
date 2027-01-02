export { districtLights } from './lumiose-districts.js';
import { paintDistricts, prismLights } from './lumiose-districts.js';
import { reflectWindows } from './shore-light.js';
import { paintLumiose } from './lumiose-art.js';
import { sharedElevation, elevationFit, paintShared, serviceLights } from './town-elevations.js';
import { roofBatchSpan } from './roof-batch.js';
import { designs, landings, paintCaveExterior, townStreetWidth, hasLandmark,
  type Shape, type Building, type RoofKind, type RoofKindWithRoof, type TownExterior, type CaveResolver } from './town-buildings.js';
import type { Exterior, ExteriorLight, Point } from './atlas-types.js';

const ROOFS: Record<RoofKindWithRoof, readonly [roof: string, shadow: string, light: string]> = {
  lab: ['#327673', '#245856', '#7cb3a8'], house: ['#aa634c', '#784536', '#d28e6a'],
  center: ['#bd5e64', '#8f3e51', '#e38f90'], shop: ['#496d97', '#355374', '#7cabc1'],
  gym: ['#96775c', '#6e543c', '#cfab80'],
};

const streetPaths = new WeakMap<TownExterior, Path2D>();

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

export function paintRoof(ctx: CanvasRenderingContext2D, building: Pick<Building, 'kind' | 'center' | 'size'> & { roofColor?: string }, selected: boolean, resolveCave?: CaveResolver, sheetId = 'hgss'): void {
  const { kind, center, size: [width, height], roofColor } = building;
  if (kind === 'cave-entrance') {
    const face = resolveCave?.(center, building.size);
    if (face) paintCaveExterior(ctx, center, building.size, selected, face);
    return;
  }
  const color = roofPalette(kind, roofColor)[0];
  stamp(ctx, kind, kind === 'house' ? 'cottage' : kind, color, 3, center, [width, height], selected, sheetId, roofColor);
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

// Keep a single batch inside the existing painter order. Small facades fit
// the sprite atlas with a transparent guard band. Larger art stays native.
function batchRoofs(ctx: CanvasRenderingContext2D, town: TownExterior, cell: number,
  items: readonly Exterior[], batch: import('./gpu-sprites.js').GpuSprites) {
  let left = Infinity, top = Infinity, right = -Infinity, bottom = -Infinity;
  for (const b of items) {
    const dx = (b.center[0] - town.center[0]) * cell;
    const dy = (b.center[1] - town.center[1]) * cell;
    left = Math.min(left, dx);
    top = Math.min(top, dy);
    right = Math.max(right, dx);
    bottom = Math.max(bottom, dy);
  }
  const x = Math.floor(left) - 40, y = Math.floor(top) - 40;
  const width = Math.ceil(right) + 40 - x, height = Math.ceil(bottom) + 40 - y;
  const dpr = Math.ceil(ctx.getTransform().a / cell - 1e-6);
  if (width * height * dpr ** 2 > 1024 * 1024) return false;
  const sprites = items.map(b => {
    const asset = b.style?.assetId ?? 'house';
    const color = b.style?.roofColor;
    const ready = artwork.has(illustrations.get(asset) ?? '');
    return {
      key: JSON.stringify([town.sheetId, asset, color, b.size, cell, ready]),
      x: (b.center[0] - town.center[0]) * cell - x, y: (b.center[1] - town.center[1]) * cell - y,
      paint(brush: CanvasRenderingContext2D) {
        brush.scale(cell, cell);
        if (hasLandmark(asset)) drawLandmark(brush, asset, [0,0], b.size, false, color, town.sheetId);
        else paintRoof(brush, {kind: asset as RoofKind, center: [0,0], size: b.size, roofColor: color}, false, undefined, town.sheetId);
      },
    };
  });
  if (!batch.draw(sprites, {width, height, dpr})) return false;
  ctx.drawImage(batch.canvas, x/cell, y/cell, width/cell, height/cell);
  return true;
}

export function paintTownExterior(ctx: CanvasRenderingContext2D, town: TownExterior, origin: Point,
  cell: number, opacity: number, selection?: string, exteriors?: readonly Exterior[], resolveCave?: CaveResolver, streetsEnabled = true,
  getBatch?: () => import('./gpu-sprites.js').GpuSprites | undefined): void {
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(...origin);
  ctx.scale(cell, cell);
  // Leave the east–west carriageway and the two door aprons unobstructed.
  if (town.townId === 'unova/black-city' && (!exteriors || exteriors.length)) {
    ctx.save();
    ctx.beginPath();
    ctx.roundRect(-5.7, -4.6, 11.4, 4.04, [.65, .65, .18, .18]);
    ctx.fillStyle = '#3f5054';
    ctx.fill();
    ctx.clip();
    for (let y = 0; y < 6; y++) {
      for (let x = 0; x < 15; x++) {
        ctx.fillStyle = ['#66747b','#627076','#586870'][(x + y*2) % 3];
        ctx.fillRect(-6 + x*.86 - y%2*.43, -4.5 + y*.65, .82, .61);
      }
    }
    ctx.fillStyle = '#b2b9a3';
    for (const x of [-5.6,-.5,4.9]) ctx.fillRect(x,-.79,.7,.15);
    ctx.restore();
  }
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
    // Stops sit on the center of an existing road or a doorway.
    ctx.lineCap = 'butt';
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
    const span = getBatch && opacity === 1 && exteriors.length >= 3
      ? roofBatchSpan(exteriors, cell, selection) : undefined;
    for (let i = 0; i < exteriors.length; i++) {
      if (span && i === span.start) {
        const batch = getBatch?.();
        const run = span.end === exteriors.length && !i ? exteriors : exteriors.slice(i,span.end);
        if (batch && batchRoofs(ctx, town, cell, run, batch)) {
          i = span.end - 1;
          continue;
        }
      }
      const item = exteriors[i];
      const asset = item.style?.assetId;
      if (asset && hasLandmark(asset)) {
        drawLandmark(ctx, asset, [item.center[0] - town.center[0], item.center[1] - town.center[1]],
          item.size, item.ref.id === selection, item.style?.roofColor, town.sheetId);
        continue;
      }
      const kind = (item.style?.assetId as RoofKind | undefined) ?? 'house';
      paintRoof(ctx, {
        kind,
        center: [item.center[0] - town.center[0], item.center[1] - town.center[1]],
        size: item.size,
        roofColor: item.style?.roofColor,
      }, item.ref.id === selection, resolveCave, town.sheetId);
    }
  } else {
    for (const building of town.buildings) {
      if (building.assetId && hasLandmark(building.assetId)) {
        drawLandmark(ctx, building.assetId, building.center, building.size, building.id === selection, building.roofColor, town.sheetId);
      } else paintRoof(ctx, building, building.id === selection, resolveCave, town.sheetId);
    }
  }
  ctx.restore();
}
// Artistic anchors in fitted facade coordinates. No implication of opening hours.
const windows: ExteriorLight[] = [{at:[.26,.78]}, {at:[.74,.78]}];
const illustrationLights: Record<string, ExteriorLight[]> = {
  'platinum/fossil-hall': [{at:[.5,.85]}, {at:[.16,.89],radius:.13}, {at:[.84,.89],radius:.13}],
  'platinum/global-terminal': [{at:[.5,.91]}, {at:[.5,.32],radius:.22,kind:'portal'}],
  'platinum/veilstone-store': [{at:[.5,.94]}, {at:[.22,.56],radius:.18}, {at:[.78,.56],radius:.18}],
  'platinum/beacon': [{at:[.32,.17], radius:.52, kind:'lighthouse'}, {at:[.66,.82], radius:.14}],
};
const profiles: Partial<Record<Shape, ExteriorLight[]>> = {
  well: [], ruin: [],
  lantern: [{at:[.5,.2], radius:.59, kind:'lighthouse'}],
  pagoda: [{at:[.5,.84]}, {at:[.5,.63], radius:.13}],
  center: [{at:[.5,.75], radius:.32}, {at:[.5,.46], radius:.16}],
  gym: [{at:[.5,.8], radius:.28}],
  port: [{at:[.5,.82], radius:.28}],
  station: [{at:[.3,.79]}, {at:[.5,.78]}, {at:[.7,.79]}],
  store: [...windows, {at:[.27,.55]}, {at:[.73,.55]}],
};

function facade(w: number, h: number, art?: HTMLImageElement): Point {
  if (!art?.naturalWidth) return [w,h];
  const scale = Math.min(w/art.naturalWidth,h/art.naturalHeight);
  return [art.naturalWidth*scale,art.naturalHeight*scale];
}

export function paintTownLights(ctx: CanvasRenderingContext2D, town: TownExterior, origin: Point,
  cell: number, opacity: number, glow: typeof import('./map-lighting.js').paintBeacon,
  exteriors?: readonly Exterior[], sheet?: import('./regional.js').RegionalSheet): void {
  const lamps: Parameters<typeof reflectWindows>[3] = [];
  ctx.save();
  ctx.translate(...origin);
  ctx.scale(cell, cell);
  ctx.globalAlpha *= opacity;
  for (const b of exteriors ?? town.buildings) {
    const custom = 'ref' in b;
    const id = custom ? b.style?.assetId ?? 'house' : b.assetId ?? b.kind;
    if (id === 'cave-entrance') continue;
    const shape = designs[id]?.[0] ?? id as Shape;
    const color = custom ? b.style?.roofColor : b.roofColor;
    const original = designs[id]?.[1] ?? ROOFS[id as RoofKindWithRoof]?.[0];
    const shared = sharedElevation(id);
    const key = !shared && illustrations.get(id);
    const art = key && (!color || color === original) ? artwork.get(key) : undefined;
    const fitted = id === 'kalos/prism-tower' ? prismLights
      : key && art?.naturalWidth ? illustrationLights[key] : undefined;
    const lights = (custom ? b.style?.lights : undefined) ?? (shared ? serviceLights : fitted) ?? profiles[shape] ?? windows;
    if (!lights.length) continue;
    const [w,h] = shared ? elevationFit(shared,...b.size) : facade(...b.size,art);
    const left = b.center[0] - (custom ? town.center[0] : 0) - w/2;
    const top = b.center[1] - (custom ? town.center[1] : 0) + b.size[1]/2 - h;
    for (const {at:[u,v],kind = 'warm',radius = .21} of lights) {
      const point: Point = [left+u*w,top+v*h];
      const r = Math.min(w,h)*radius;
      if (sheet) lamps.push({point,radius:r,kind});
      glow(ctx,point,r,.83,kind);
      if (r*cell >= 4) glow(ctx,point,r*.28,.98,kind);
    }
  }
  if (sheet) reflectWindows(ctx,town,sheet,lamps);
  ctx.restore();
}

const illustrations = new Map(Object.entries({

  'sinnoh/jubilife-tv': 'platinum/tv',
  'sinnoh/jubilife-terminal': 'platinum/global-terminal',
  'sinnoh/jubilife-school': 'emerald/school',
  'sinnoh/jubilife-poketch': 'office',
  'sinnoh/jubilife-condominiums': 'goldenrod',
  'sinnoh/oreburgh-museum': 'platinum/fossil-hall',
  'sinnoh/floaroma-flowers': 'flowers',
  'sinnoh/eterna-galactic': 'platinum/headquarters',
  'sinnoh/eterna-cycles': 'emerald/bike',
  'sinnoh/eterna-herbs': 'flowers',
  'sinnoh/eterna-condominiums': 'goldenrod',
  'sinnoh/eterna-fossil': 'dojo',
  'sinnoh/hearthome-contest': 'emerald/contest',
  'sinnoh/hearthome-club': 'red',
  'sinnoh/hearthome-poffin': 'flowers',
  'sinnoh/hearthome-foreign': 'platinum/chapel',
  'sinnoh/hearthome-hotel': 'celadon',
  'sinnoh/solaceon-daycare': 'red',
  'sinnoh/solaceon-news': 'office',
  'sinnoh/veilstone-warehouse': 'arcade',
  'sinnoh/veilstone-store': 'platinum/veilstone-store',
  'sinnoh/veilstone-headquarters': 'platinum/headquarters',
  'sinnoh/veilstone-game': 'arcade',
  'sinnoh/veilstone-prizes': 'shop',
  'sinnoh/veilstone-massage': 'flowers',
  'sinnoh/pastoria-reminder': 'red',
  'sinnoh/celestic-shop': 'shop',
  'sinnoh/celestic-elder': 'dojo',
  'sinnoh/canalave-library': 'platinum/library',
  'sinnoh/canalave-inn': 'blue',
  'sinnoh/snowpoint-gym': 'platinum/ice',
  'sinnoh/snowpoint-northeast': 'platinum/snowy',
  'sinnoh/sunyshore-market': 'emerald/market',
  'sinnoh/sunyshore-lighthouse': 'platinum/beacon',
  'sinnoh/sunyshore-julia': 'flowers',
  'sinnoh/fight-frontier': 'gate',
  'sinnoh/survival-battleground': 'dojo',
  'sinnoh/resort-villa': 'platinum/villa',
  'sinnoh/resort-syndicate': 'emerald/contest',
  'sinnoh/snowpoint-temple-exterior': 'platinum/temple',

  'hoenn/rustboro-devon': 'emerald/devon',
  'hoenn/rustboro-school': 'emerald/school',
  'hoenn/dewford-hall': 'dojo',
  'hoenn/slateport-tent': 'emerald/tent',
  'hoenn/slateport-ocean': 'emerald/ocean',
  'hoenn/slateport-market': 'emerald/market',
  'hoenn/slateport-club': 'flowers',
  'hoenn/slateport-shipyard': 'emerald/shipyard',
  'hoenn/mauville-bike': 'emerald/bike',
  'hoenn/mauville-game': 'arcade',
  'hoenn/verdanturf-tent': 'emerald/tent',
  'hoenn/fallarbor-tent': 'emerald/tent',
  'hoenn/fallarbor-cozmo': 'blue',
  'hoenn/lavaridge-spa': 'emerald/bath',
  'hoenn/lavaridge-herbs': 'flowers',
  'hoenn/fortree-tree-1': 'emerald/tree',
  'hoenn/fortree-tree-2': 'emerald/tree',
  'hoenn/fortree-tree-3': 'emerald/tree',
  'hoenn/fortree-gym': 'emerald/canopy',
  'hoenn/fortree-tree-7': 'emerald/tree',
  'hoenn/lilycove-museum': 'museum',
  'hoenn/lilycove-department-store': 'emerald/lily',
  'hoenn/lilycove-contest': 'emerald/contest',
  'hoenn/mossdeep-space': 'emerald/space',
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

  'johto/bell-tower': 'bell', 'johto/burned-tower': 'ruin', 'johto/sprout-tower': 'sprout',
  'johto/olivine-lighthouse': 'lighthouse', 'johto/slowpoke-well': 'well', 'johto/dance-theater': 'theater',
  'kanto/fighting-dojo': 'dojo',
  'johto/goldenrod-department-store': 'goldenrod', 'kanto/celadon-department-store': 'celadon',
  'kanto/silph-co': 'office', 'johto/goldenrod-radio-tower': 'radio', 'kanto/lavender-radio-tower': 'lavender',
  'johto/goldenrod-station': 'station', 'kanto/saffron-station': 'station',
}));
const artwork = new Map<string, HTMLImageElement>();
const unavailable = new Set<string>();
const loading = new Map<string, Promise<void>>();

export function loadElevation(id: string): Promise<void> | undefined {
  if (sharedElevation(id)) return;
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
  [x, y]: Point, [w, h]: Point, selected: boolean, sheetId: string, tint?: string) {
  const transform = ctx.getTransform();
  const span = Math.max(w * Math.hypot(transform.a, transform.b), h * Math.hypot(transform.c, transform.d));
  const level = span <= 32 ? 32 : span <= 64 ? 64 : span <= 128 ? 128 : span <= 256 ? 256 : span <= 512 ? 512 : 1024;
  const original = designs[id]?.[1] ?? ROOFS[id as RoofKindWithRoof]?.[0];
  const shared = sharedElevation(id);
  const art = !shared && color === original ? artwork.get(illustrations.get(id) ?? '') : undefined;
  const ready = art && art.naturalWidth > 0;
  const key = shared ? [sheetId,id,tint,w,h,level].join(':')
    : id + ':' + color + ':' + level + (ready ? ':art:' + w / h : '');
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
    // Ground the fitted facade, leaving the last two units clear for the door.
    const foot = shared ? elevationFit(shared,w,h)[0]/w : facade(w,h,art)[0]/w;
    brush.save();
    brush.translate(51,93);
    brush.scale(47*foot,5);
    const contact = brush.createRadialGradient(0,0,.36,0,0,1);
    contact.addColorStop(0,'#172e36a0');
    contact.addColorStop(1,'#172e3600');
    brush.fillStyle = contact;
    brush.fillRect(-1,-1,2,2);
    brush.restore();
    brush.save();
    if (id.startsWith('kalos/')) {
      paintLumiose(brush,id,color,level);
    } else if (shared) {
      const accent = (shared === 'home' || shared === 'gym') && id !== 'house' ? color : undefined;
      paintShared(brush,shared,sheetId,id,w,h,level,tint ?? (id.startsWith('kanto/') || id.startsWith('johto/') || id.startsWith('unova/nuvema-') ? accent : undefined));
    } else if (ready) {
      const [fw,fh] = facade(w,h,art);
      const width = 100*fw/w, height = 100*fh/h;
      // Keep individual landmark silhouettes. Flatten specular highlights
      // once in the stamp, never during camera motion.
      brush.filter = level <= 64 ? 'saturate(.82) contrast(.86)' : 'saturate(.9) contrast(.93)';
      brush.imageSmoothingQuality = 'high';
      brush.drawImage(art, 50 - width / 2, 100 - height, width, height);
    } else paintElevation(brush, id, shape, color, detail);
    brush.restore();
    // Alpha difference picks out the north-west silhouette without expanding it.
    const rim = document.createElement('canvas');
    rim.width = rim.height = resolution;
    const edge = rim.getContext('2d')!;
    edge.fillStyle = '#fff4cb';
    edge.fillRect(0,0,resolution,resolution*.84);
    edge.globalCompositeOperation = 'destination-out';
    edge.drawImage(image,resolution*.01,resolution*.012);
    brush.globalCompositeOperation = 'source-atop';
    brush.globalAlpha = .28;
    brush.drawImage(rim,0,0,100,100);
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
  selected: boolean, tint?: string, sheetId = 'hgss'): void {
  const [shape, color, detail] = designs[id];
  stamp(ctx, id, shape, tint ?? color, detail, center, size, selected, sheetId, tint);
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

export function drawDistricts(ctx: CanvasRenderingContext2D, scene: import('./scene.js').TileScene,
  show: (id:string)=>boolean) {
  paintDistricts(ctx, scene, show, (id,center,size)=>{
    if (id==='center') return paintRoof(ctx,{kind:'center',center,size},false,undefined,'x-y');
    if (id==='gare') id='lumiose-station';
    if (designs['kalos/'+id]) return drawLandmark(ctx,'kalos/'+id,center,size,false,undefined,'x-y');
    const tint = ['#81616d','#737e88','#48847e','#9c6447','#826990'][Number(id.at(-1))] ?? '#56798d';
    stamp(ctx,'kalos/'+id,'office',tint,3,center,size,false,'x-y');
  });
}
