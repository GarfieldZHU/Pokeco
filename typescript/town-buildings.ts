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

function paintCaveExterior(ctx: CanvasRenderingContext2D, center: Point, size: Point, selected: boolean): void {
  ctx.save();
  ctx.translate(...center);
  ctx.scale(size[0] / 2.7, size[1] / 1.6);
  ctx.translate(0, .65);
  ctx.fillStyle = '#49392e62';
  ctx.beginPath();
  ctx.ellipse(0, .05, 1.35, .2, 0, 0, Math.PI * 2);
  ctx.fill();
  const arch = new Path2D('M-1.3 .08L-1.23 -.67L-.85 -1.22L-.35 -1.42L.38 -1.38L1 -1.03L1.26 -.48L1.3 .08Z');
  const rock = ctx.createLinearGradient(-.7, -1.4, .7, .1);
  rock.addColorStop(0, '#c5ad82');
  rock.addColorStop(.4, '#846a51');
  rock.addColorStop(1, '#443d39');
  ctx.fillStyle = rock;
  ctx.fill(arch);
  ctx.fillStyle = '#241f23';
  ctx.beginPath();
  ctx.ellipse(0, .03, 1.04, 1.12, 0, Math.PI, 2 * Math.PI);
  ctx.fill();
  ctx.fillStyle = '#a48962';
  ctx.beginPath();
  ctx.ellipse(0, .06, 1.05, .11, 0, 0, Math.PI * 2);
  ctx.fill();
  if (selected) {
    ctx.strokeStyle = '#ffe596';
    ctx.lineWidth = .12;
    ctx.stroke(arch);
  }
  ctx.restore();
}

export function paintRoof(ctx: CanvasRenderingContext2D, building: Pick<Building, 'kind' | 'center' | 'size'> & { roofColor?: string }, selected: boolean): void {
  const { kind, center, size: [width, height], roofColor } = building;
  if (kind === 'cave-entrance') {
    paintCaveExterior(ctx, center, [width, height], selected);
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

export function paintTownExterior(ctx: CanvasRenderingContext2D, town: TownExterior, origin: Point,
  cell: number, opacity: number, selection?: string, exteriors?: readonly Exterior[]): void {
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(...origin);
  ctx.scale(cell, cell);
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
  if (exteriors) {
    for (const item of exteriors) {
      const kind = (item.style?.assetId as RoofKind | undefined) ?? 'house';
      paintRoof(ctx, {
        kind,
        center: [item.center[0] - town.center[0], item.center[1] - town.center[1]],
        size: item.size,
        roofColor: item.style?.roofColor,
      }, item.ref.id === selection);
    }
  } else {
    for (const building of town.buildings) paintRoof(ctx, building, building.id === selection);
  }
  ctx.restore();
}
