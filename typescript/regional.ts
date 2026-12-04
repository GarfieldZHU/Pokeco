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

function terrainPatterns(context: CanvasRenderingContext2D): ReadonlyMap<Surface, CanvasPattern> {
  const patterns = new Map<Surface, CanvasPattern>();
  const marks = [
    { surface: 'forest', color: '#385b42a6', rows: [[-1, 1], [-2, 2], [-3, 3], [0, 0]] },
    { surface: 'mountain', color: '#655c4494', rows: [[-1, 1], [-3, 3], [-5, 5]] },
    { surface: 'lake', color: '#b9e1d580', rows: [[-4, 4]] },
    { surface: 'lagoon', color: '#d3e7d480', rows: [[-4, 4]] },
  ] as const;
  for (const { surface, color, rows } of marks) {
    const tile = document.createElement('canvas');
    tile.width = tile.height = CELL_PIXELS * 6;
    const ctx = tile.getContext('2d');
    if (!ctx) continue;
    ctx.fillStyle = color;
    for (const [x, y] of [[24, 20], [69, 34], [41, 67], [83, 83]]) {
      rows.forEach(([left, right], index) => ctx.fillRect(x + left, y + 2 * index, right - left + 2, 2));
    }
    const pattern = context.createPattern(tile, 'repeat');
    if (pattern) patterns.set(surface, pattern);
  }
  return patterns;
}

export function createRegionalPainter(sheet: RegionalSheet, tiles: RegionalTerrain | undefined, show: (layer: string) => boolean = () => true):
  (ctx: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point, options?: { ocean: boolean; routes: number }) => void {
  const terrain = sheet.layers.map(({ terrain, polygon }) => {
    const path = new Path2D();
    trace(path, polygon, 'vertex');
    path.closePath();
    const xs = polygon.map(([x]) => x);
    const ys = polygon.map(([, y]) => y);
    return { path, surface: terrain, color: surfaceColor(terrain), minX: Math.min(...xs), minY: Math.min(...ys),
      maxX: Math.max(...xs), maxY: Math.max(...ys) };
  });
  const routes = new Map<Mode, Path2D>();
  for (const segment of sheet.segments) {
    const path = routes.get(segment.mode) ?? new Path2D();
    trace(path, segment.points, 'center');
    routes.set(segment.mode, path);
  }
  const divePoints = (sheet.dive_points ?? []).map(sheetPoint);
  let patterns: ReadonlyMap<Surface, CanvasPattern> | undefined;

  return (ctx, origin, zoom, viewport, { ocean, routes: opacity } = { ocean: true, routes: 1 }) => {
    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    if (ocean) {
      ctx.fillStyle = surfaceColor('ocean');
      ctx.fillRect(0, 0, sheet.size[0] * CELL_PIXELS, sheet.size[1] * CELL_PIXELS);
    }
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.6 / zoom;
    ctx.strokeStyle = '#203d4b55';
    if (show('terrain')) {
      const cell = CELL_PIXELS * zoom;
      const textureOpacity = ocean ? 0 : Math.min(1, Math.max(0, (cell - 0.95) / 2));
      if (textureOpacity > 0) patterns ??= terrainPatterns(ctx);
      const [x, y] = origin;
      const [width, height] = viewport;
      for (const { path, surface, color, minX, minY, maxX, maxY } of terrain) {
        if (x + maxX * cell < -2 || y + maxY * cell < -2 || x + minX * cell > width + 2 || y + minY * cell > height + 2) continue;
        ctx.fillStyle = color;
        ctx.fill(path);
        const pattern = textureOpacity > 0 && patterns?.get(surface);
        if (pattern) {
          ctx.globalAlpha = textureOpacity;
          ctx.fillStyle = pattern;
          ctx.fill(path);
          ctx.globalAlpha = 1;
        }
        ctx.stroke(path);
      }
    }

    if (show('terrain')) tiles?.paint(ctx, origin, viewport, zoom, CELL_PIXELS);
    else tiles?.close();
    if (opacity <= 0 || !show('routes')) {
      ctx.restore();
      return;
    }
    ctx.globalAlpha = opacity;
    ctx.lineCap = 'round';
    for (const [mode, path] of routes) {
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
    if (show('route:dive')) for (const [x, y] of divePoints) {
      ctx.beginPath();
      ctx.arc(x, y, 5.5 / zoom, 0, 2 * Math.PI);
      ctx.fill();
      ctx.stroke();
    }
    ctx.restore();
  };
}
