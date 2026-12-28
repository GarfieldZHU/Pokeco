import { paintCaveExterior, townBuildingOpacity } from './town-buildings.js';
import type { SheetTexture, TileSink } from './sheet-texture.js';
import { sinnohEntrances, caveFace, type CaveFace, riverBridges, roundRoute, traceContour, traceLine } from './map-lines.js';
import { TerrainBrush, terrainProfile, type TerrainStyle } from './terrain-appearance.js';
import type { Point } from './map-gestures.js';
import { CELL_PIXELS } from './scene.js';
import { surfaceColor, type RegionalTerrain, type Surface } from './regional-terrain.js';

export type Mode = 'walk' | 'trail' | 'bike' | 'surf' | 'cave' | 'rail' | 'cable_car' | 'ferry' | 'portal';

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
  segments: ReadonlyArray<{ feature: string; mode: Mode; points: readonly Point[]; offshore_only?: boolean }>;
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

export function regionalRoutes(sheet: RegionalSheet, radius: number): RegionalSheet['segments'] {
  const anchors = new Set([
    ...sheet.places.map(({ cell }) => cell.join(',')),
    ...sheet.segments.flatMap(({ points }) => [points[0].join(','), points.at(-1)!.join(',')]),
  ]);
  return sheet.segments.map(segment => {
    // The dock nodes retain graph connectivity. The interior waypoints start and end at the waterline.
    const points = segment.offshore_only ? segment.points.slice(1, -1) : segment.points;
    return { ...segment, points: roundRoute(points, radius, anchors) };
  });
}

export function isShore(terrain: Surface): boolean {
  return terrain === 'land' || terrain === 'shallows';
}

function paintCaveMouth(ctx: CanvasRenderingContext2D, cell: Point, opacity: number, face: CaveFace) {
  ctx.save();
  ctx.translate(...sheetPoint(cell));
  ctx.scale(CELL_PIXELS, CELL_PIXELS);
  ctx.globalAlpha *= opacity;
  paintCaveExterior(ctx, [0, -.9], [2.5, 1.8], false, face);
  ctx.restore();
}

export function createRegionalPainter(sheet: RegionalSheet, getSegments: () => RegionalSheet['segments'], tiles: RegionalTerrain | undefined,
  show: (layer: string) => boolean, style: TerrainStyle | undefined, id: string,
  pyramid?: SheetTexture, canvas?: HTMLCanvasElement, roads?: () => import('./roads.js').RoadRenderer | undefined):
  (ctx: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point,
    options?: { ocean: boolean; routes: number; terrain?: boolean; overview?: boolean; sink?: TileSink; foreground?: CanvasRenderingContext2D }) => void {
  const profile = terrainProfile(style, 'sheet:' + id);
  const brush = new TerrainBrush(style, profile.grain);
  const oceanPath = new Path2D();
  oceanPath.rect(0, 0, sheet.size[0] * CELL_PIXELS, sheet.size[1] * CELL_PIXELS);
  const terrain = sheet.layers.map(({ terrain, polygon }) => {
    const path = new Path2D();
    traceContour(path, polygon.map(([x, y]) => [x * CELL_PIXELS, y * CELL_PIXELS]),
      CELL_PIXELS * (isShore(terrain) ? profile.coast : profile.contour));
    const xs = polygon.map(([x]) => x);
    const ys = polygon.map(([, y]) => y);
    return { path, surface: terrain, minX: Math.min(...xs), minY: Math.min(...ys),
      maxX: Math.max(...xs), maxY: Math.max(...ys) };
  });
  const endpoints = sheet.segments.filter(segment =>
    ['kanto/seafoam-passage', 'kanto/tohjo-passage', 'hoenn/meteor-falls'].includes(segment.feature))
    .flatMap(segment => [segment.points[0], segment.points.at(-1)!]);
  if (sheet.segments.some(segment => segment.feature === 'kanto/mt-moon')) {
    const route3 = sheet.segments.find(segment => segment.feature === 'kanto/route-3');
    const route4 = sheet.segments.find(segment => segment.feature === 'kanto/route-4');
    if (route3 && route4) endpoints.push(route3.points.at(-1)!, route4.points[0]);
  }
  // Surface cave markers on Hoenn's island approaches use the same face
  // projection and independent cave-entrance building visibility as HGSS.
  for (const place of sheet.places) {
    if (['hoenn/island-cave', 'hoenn/shoal-cave', 'hoenn/granite-cave'].includes(place.id)) endpoints.push(place.cell);
  }
  if (sheet.regions.includes('sinnoh')) endpoints.push(...sinnohEntrances(sheet));
  const mouths = endpoints.flatMap(cell => {
    const face = caveFace(sheet.layers, profile.contour, [cell[0] + .5, cell[1] + .5], 2.5);
    return face ? [{ cell, face }] : [];
  });
  const bridgeDecks = riverBridges.filter(bridge => sheet.segments.some(s => s.feature === bridge.feature))
    .map(({ points, solar }) => ({ points: roundRoute(points, profile.route).map(sheetPoint), solar }));
  let routes: Map<Mode, Path2D> | undefined;
  const divePoints = (sheet.dive_points ?? []).map(sheetPoint);

  return (ctx, origin, zoom, viewport, { ocean, routes: opacity, terrain: showBlocks = true, overview = false, sink, foreground } = { ocean: true, routes: 1 }) => {
    const showTerrain = showBlocks && show('terrain');
    const showRoutes = opacity > 0 && show('routes');
    if (!showTerrain) tiles?.close();
    const mouthOpacity = townBuildingOpacity(zoom * CELL_PIXELS);
    const showMouths = mouths.length && opacity > 0 && mouthOpacity > 0 && show('building:cave-entrance');
    if (!showTerrain && !showRoutes && !showMouths) return;
    ctx.save();
    ctx.translate(...origin);
    ctx.scale(zoom, zoom);
    const texture = show('terrain:textures');
    if (ocean && showTerrain) {
      brush.fill(ctx, oceanPath, 'ocean', surfaceColor('ocean'), { zoom, size: 2, edge: 0, texture });
    }
    if (showTerrain && !(texture && pyramid?.paint(ctx, CELL_PIXELS, ctx.canvas === canvas || !!sink, overview, sink))) {
      const cell = CELL_PIXELS * zoom;
      const [x, y] = origin;
      const [width, height] = viewport;
      for (const { path, surface, minX, minY, maxX, maxY } of terrain) {
        if (x + maxX * cell < -4 || y + maxY * cell < -4 || x + minX * cell > width + 4 || y + minY * cell > height + 4) continue;
        if (surface === 'shallows') {
          ctx.lineJoin = 'round';
          ctx.lineWidth = 3 / zoom;
          ctx.strokeStyle = '#58a29b55';
          ctx.stroke(path);
        }
        brush.fill(ctx, path, surface === 'land' ? profile.land ?? surface : surface, surfaceColor(surface),
          { zoom, size: 1.8, edge: isShore(surface) ? 1.25 : 0.7, texture });
        if (surface === 'waterfall') {
          // Keep the lip and plunge readable even with texture patterns disabled.
          const flow = ctx.createLinearGradient(0, minY * CELL_PIXELS, 0, maxY * CELL_PIXELS);
          flow.addColorStop(0, '#f0ffffed');
          flow.addColorStop(.16, '#e8ffff22');
          flow.addColorStop(.7, '#16598469');
          flow.addColorStop(1, '#edfffffa');
          ctx.fillStyle = flow;
          ctx.fill(path);
        }
      }
    }

    if (showTerrain) tiles?.paint(ctx, origin, viewport, zoom, CELL_PIXELS);
    if (foreground && (showRoutes || showMouths)) {
      ctx.restore();
      ctx = foreground;
      ctx.save();
      ctx.translate(...origin);
      ctx.scale(zoom, zoom);
    }
    if (!showRoutes) {
      if (showMouths) for (const { cell, face } of mouths) paintCaveMouth(ctx, cell, mouthOpacity, face);
      ctx.restore();
      return;
    }
    if (!routes) {
      routes = new Map();
      for (const segment of getSegments()) {
        const path = routes.get(segment.mode) ?? new Path2D();
        traceLine(path, segment.points.map(sheetPoint));
        routes.set(segment.mode, path);
      }
    }
    ctx.globalAlpha = opacity;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    const paved = !overview && roads?.()?.draw(ctx,id,sheet,getSegments(),CELL_PIXELS*zoom,origin,viewport,show,texture);
    for (const [mode, path] of routes) {
      if (paved && (mode === 'walk' || mode === 'bike' || mode === 'trail')) continue;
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
    if (show('route:walk')) for (const { points, solar } of bridgeDecks) {
      const deck = new Path2D();
      traceLine(deck, points);
      ctx.lineCap = 'butt';
      ctx.strokeStyle = '#5d5042';
      ctx.lineWidth = Math.max(3 / zoom, CELL_PIXELS * .95);
      ctx.stroke(deck);
      ctx.strokeStyle = solar ? '#386486' : '#caa276';
      ctx.lineWidth *= .69;
      ctx.stroke(deck);
      if (CELL_PIXELS * zoom >= 3) {
        ctx.strokeStyle = solar ? '#c1f2ff' : '#75533791';
        ctx.setLineDash([CELL_PIXELS * .09, CELL_PIXELS * .44]);
        ctx.stroke(deck);
        ctx.setLineDash([]);
      }
    }
    if (showMouths) for (const { cell, face } of mouths) paintCaveMouth(ctx, cell, mouthOpacity, face);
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
