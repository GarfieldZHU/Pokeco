import type { TerrainBrush } from './terrain-appearance.js';
import type { AtlasNames, Point } from './atlas-types.js';

export type RoofKind = 'lab' | 'house' | 'center' | 'shop' | 'gym';
export type Building = { id: string; kind: RoofKind; center: Point; size: Point; source: string; names: AtlasNames };
export type TownExterior = { sheetId: string; townId: string; center: Point; world: Point; cell: number;
  land?: readonly Point[]; paths: readonly (readonly Point[])[]; buildings: readonly Building[] };

const ROOFS: Record<RoofKind, readonly [roof: string, shadow: string, light: string]> = {
  lab: ['#327673', '#245856', '#7cb3a8'], house: ['#aa634c', '#784536', '#d28e6a'],
  center: ['#bd5e64', '#8f3e51', '#e38f90'], shop: ['#496d97', '#355374', '#7cabc1'],
  gym: ['#96775c', '#6e543c', '#cfab80'],
};

export function townBuildingOpacity(cellPixels: number): number {
  const t = Math.min(1, Math.max(0, (cellPixels - 6) / 4));
  return t * t * (3 - 2 * t);
}

const parcels = new WeakMap<TownExterior, Path2D>();
const streetPaths = new WeakMap<TownExterior, Path2D>();

function polygon(ctx: CanvasRenderingContext2D, fill: string, points: readonly Point[]): void {
  ctx.beginPath();
  ctx.moveTo(...points[0]);
  for (const point of points.slice(1)) ctx.lineTo(...point);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
}

function paintRoof(ctx: CanvasRenderingContext2D, building: Building, selected: boolean): void {
  const { kind, center, size: [width, height] } = building;
  const [roof, shadow, light] = ROOFS[kind];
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
  cell: number, opacity: number, selection?: string, terrain?: { brush: TerrainBrush; texture: boolean }): void {
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.translate(...origin);
  ctx.scale(cell, cell);
  if (terrain && town.land) {
    let land = parcels.get(town);
    if (!land) {
      const path = new Path2D();
      const mid = ([x, y]: Point, [otherX, otherY]: Point): Point => [(x + otherX) / 2, (y + otherY) / 2];
      path.moveTo(...mid(town.land.at(-1)!, town.land[0]));
      for (const [index, vertex] of town.land.entries()) {
        path.quadraticCurveTo(...vertex, ...mid(vertex, town.land[(index + 1) % town.land.length]));
      }
      path.closePath();
      parcels.set(town, path);
      land = path;
    }
    terrain.brush.fill(ctx, land, 'grass', '#a5b87b', { zoom: cell, size: .065, edge: 0, texture: terrain.texture });
  }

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
  ctx.lineWidth = .82;
  ctx.stroke(streets);
  ctx.strokeStyle = '#e6d2a7';
  ctx.lineWidth = .59;
  ctx.stroke(streets);
  for (const building of town.buildings) paintRoof(ctx, building, building.id === selection);
  ctx.restore();
}
