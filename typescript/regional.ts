import type { Point } from './map-gestures.js';
import { CELL_PIXELS } from './scene.js';
import type { RegionalTerrain } from './regional-terrain.js';

type Surface = 'land' | 'forest' | 'mountain' | 'water';
type Mode = 'walk' | 'bike' | 'surf' | 'cave' | 'rail' | 'ferry' | 'dive' | 'underwater' | 'portal';

export interface RegionalPlace {
  id: string;
  name: string;
  en: string;
  kind: 'settlement' | 'landmark' | 'facility' | 'route' | 'connector' | 'transport';
  cell: Point;
  url: string;
  overview?: string;
}

export interface RegionalSheet {
  size: Point;
  chunk_size: number;
  regions: readonly string[];
  edition: string;
  layers: ReadonlyArray<{ terrain: Surface; polygon: readonly Point[] }>;
  places: readonly RegionalPlace[];
  segments: ReadonlyArray<{ feature: string; mode: Mode; points: readonly Point[] }>;
}

const SURFACE: Record<Surface, readonly [string, string]> = {
  land: ['#aebd8b', '#607f6c'],
  forest: ['#77946e', '#58795d'],
  mountain: ['#a4987b', '#81745b'],
  water: ['#4c8588', '#3c7177'],
};

const TRAIL: Record<Mode, { ink: string; dash: number[] }> = {
  walk: { ink: '#f6deb0', dash: [] },
  bike: { ink: '#d49760', dash: [] },
  surf: { ink: '#aadfd4', dash: [4, 4] },
  cave: { ink: '#513e43', dash: [3, 3] },
  rail: { ink: '#334e6e', dash: [7, 4, 2, 4] },
  ferry: { ink: '#8accdd', dash: [9, 5] },
  dive: { ink: '#3974a0', dash: [4, 4] },
  underwater: { ink: '#547caa', dash: [3, 3] },
  portal: { ink: '#9976b4', dash: [3, 4] },
};

export function sheetPoint([x, y]: Point): Point {
  return [(x + 0.5) * CELL_PIXELS, (y + 0.5) * CELL_PIXELS];
}

function trace(path: Path2D, points: readonly Point[], mode: 'vertex' | 'center'): void {
  for (const [i, [x, y]] of points.entries()) {
    const projected: Point = mode === 'center' ? sheetPoint([x, y]) : [x * CELL_PIXELS, y * CELL_PIXELS];
    if (i === 0) path.moveTo(...projected);
    else path.lineTo(...projected);
  }
}

export function createRegionalPainter(sheet: RegionalSheet, tiles: RegionalTerrain):
  (ctx: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point) => void {
  const terrain = sheet.layers.map(({ terrain, polygon }) => {
    const path = new Path2D();
    trace(path, polygon, 'vertex');
    path.closePath();
    return { path, palette: SURFACE[terrain] };
  });
  const routes = new Map<Mode, Path2D>();
  for (const segment of sheet.segments) {
    const path = routes.get(segment.mode) ?? new Path2D();
    trace(path, segment.points, 'center');
    routes.set(segment.mode, path);
  }

  return (ctx, origin, zoom, viewport) => {
    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.6 / zoom;
    for (const { path, palette: [color, edge] } of terrain) {
      ctx.fillStyle = color;
      ctx.fill(path);
      ctx.strokeStyle = edge;
      ctx.stroke(path);
    }

    tiles.paint(ctx, origin, viewport, zoom, CELL_PIXELS);
    ctx.lineCap = 'round';
    for (const [mode, path] of routes) {
      const { ink, dash } = TRAIL[mode];
      ctx.strokeStyle = '#274849b0';
      ctx.lineWidth = 4 / zoom;
      ctx.setLineDash(dash.map(length => length / zoom));
      ctx.stroke(path);
      ctx.strokeStyle = ink;
      ctx.lineWidth = 2 / zoom;
      ctx.stroke(path);
    }
    ctx.restore();
  };
}
