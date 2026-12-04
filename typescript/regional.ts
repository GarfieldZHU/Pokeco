import type { Point } from './map-gestures.js';
import { CELL_PIXELS } from './scene.js';
import { surfaceColor, type RegionalTerrain, type Surface } from './regional-terrain.js';

type Mode = 'walk' | 'trail' | 'bike' | 'surf' | 'cave' | 'rail' | 'cable_car' | 'ferry' | 'portal';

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
  dive_points: readonly Point[];
}

const TRAIL: Record<Mode, { ink: string; dash: number[] }> = {
  walk: { ink: '#f6deb0', dash: [] },
  trail: { ink: '#f6ad64', dash: [] },
  bike: { ink: '#f2a99a', dash: [5, 2] },
  surf: { ink: '#aadfd4', dash: [4, 4] },
  cave: { ink: '#513e43', dash: [3, 3] },
  rail: { ink: '#334e6e', dash: [7, 4, 2, 4] },
  cable_car: { ink: '#dec8f6', dash: [4, 3] },
  ferry: { ink: '#8accdd', dash: [9, 5] },
  portal: { ink: '#9976b4', dash: [3, 4] },
};

export function sheetPoint([x, y]: Point): Point {
  return [(x + 0.5) * CELL_PIXELS, (y + 0.5) * CELL_PIXELS];
}

export function regionalRouteWidth(mode: Mode, cellPixels: number): number {
  return mode === 'walk' || mode === 'trail' || mode === 'bike' ? Math.max(2, cellPixels * 0.45) : 2;
}

function trace(path: Path2D, points: readonly Point[], mode: 'vertex' | 'center'): void {
  for (const [i, [x, y]] of points.entries()) {
    const projected: Point = mode === 'center' ? sheetPoint([x, y]) : [x * CELL_PIXELS, y * CELL_PIXELS];
    if (i === 0) path.moveTo(...projected);
    else path.lineTo(...projected);
  }
}

export function createRegionalPainter(sheet: RegionalSheet, tiles: RegionalTerrain, show: (layer: string) => boolean = () => true):
  (ctx: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point) => void {
  const terrain = sheet.layers.map(({ terrain, polygon }) => {
    const path = new Path2D();
    trace(path, polygon, 'vertex');
    path.closePath();
    return { path, color: surfaceColor(terrain) };
  });
  const routes = new Map<Mode, Path2D>();
  for (const segment of sheet.segments) {
    const path = routes.get(segment.mode) ?? new Path2D();
    trace(path, segment.points, 'center');
    routes.set(segment.mode, path);
  }
  const divePoints = (sheet.dive_points ?? []).map(sheetPoint);

  return (ctx, origin, zoom, viewport) => {
    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    ctx.fillStyle = surfaceColor('ocean');
    ctx.fillRect(0, 0, sheet.size[0] * CELL_PIXELS, sheet.size[1] * CELL_PIXELS);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.6 / zoom;
    ctx.strokeStyle = '#203d4b55';
    if (show('terrain')) for (const { path, color } of terrain) {
      ctx.fillStyle = color;
      ctx.fill(path);
      ctx.stroke(path);
    }

    if (show('terrain')) tiles.paint(ctx, origin, viewport, zoom, CELL_PIXELS);
    else tiles.close();
    ctx.lineCap = 'round';
    if (show('routes')) for (const [mode, path] of routes) {
      if (!show('route:' + mode)) continue;
      const { ink, dash } = TRAIL[mode];
      const width = regionalRouteWidth(mode, CELL_PIXELS * zoom) / zoom;
      ctx.strokeStyle = '#274849b0';
      ctx.lineWidth = width + 2 / zoom;
      ctx.setLineDash(dash.map(length => length / zoom));
      ctx.stroke(path);
      ctx.strokeStyle = ink;
      ctx.lineWidth = width;
      ctx.stroke(path);
    }
    ctx.setLineDash([]);
    ctx.fillStyle = '#234169';
    ctx.strokeStyle = '#d3ecff';
    ctx.lineWidth = 1.7 / zoom;
    if (show('routes') && show('route:dive')) for (const [x, y] of divePoints) {
      ctx.beginPath();
      ctx.arc(x, y, 5.5 / zoom, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  };
}
