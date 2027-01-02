import { moorDepth } from './icirrus.js';
import { paintCaveExterior, townBuildingOpacity } from './town-buildings.js';
import type { SheetTexture, TileSink } from './sheet-texture.js';
import { ferryLandings, landingDecks, sinnohEntrances, caveFace, type CaveFace, riverBridges, streetCurve, contourCorners, traceLine } from './map-lines.js';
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
  contours?: readonly { layer: number; regional: number[]; world: number[] }[];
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
    return { ...segment, points: streetCurve(segment.feature, points, radius, anchors) };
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

// Compile deck geometry once per sheet. Rail posts follow the same rounded
// centerline as the boards, including bends on Route 32 and Route 205.
function prepareBridge(bridge: typeof riverBridges[number], points: readonly Point[]) {
  const path = new Path2D();
  traceLine(path, points);
  const port = bridge.feature === 'sinnoh/canalave-port' && !landingDecks.includes(bridge);
  const gold = bridge.feature === 'kanto/route-24';
  const steel = bridge.solar || port;
  const wood = bridge.feature.startsWith('hoenn/');
  const berth = bridge.feature === 'johto/ss-aqua';
  const span = berth || landingDecks.includes(bridge) ? 1.08 : gold || steel ? 1.58 : 1.34;
  const rail = steel ? '#465965' : wood ? '#654c39' : '#674735';
  const top = bridge.solar ? '#4887a3' : port ? '#a6b1b4' : gold ? '#e6b267' : wood ? '#b98e61' : '#cba373';
  const edge = steel ? '#c3dae1' : gold ? '#ffe5a0' : '#f0ce98';
  return (ctx: CanvasRenderingContext2D, zoom: number) => {
    const pixels = CELL_PIXELS * zoom;
    const width = Math.max(3 / zoom, CELL_PIXELS * span);
    ctx.save();
    ctx.lineCap = 'butt';
    function band(color: string, scale: number, dash = 0, gap = 0) {
      ctx.lineWidth = width * scale;
      ctx.strokeStyle = color;
      ctx.setLineDash(dash ? [CELL_PIXELS * dash, CELL_PIXELS * gap] : []);
      ctx.stroke(path);
    }
    if (pixels >= 5) {
      ctx.save();
      ctx.translate(.08 * CELL_PIXELS, .22 * CELL_PIXELS);
      band('#17374459', 1.08);
      ctx.restore();
    }
    band(rail, 1);
    if (pixels >= 5) {
      band(edge, .89);
      band(rail, .8);
      band(rail, 1.11, .18, 1.52);
      band(edge, 1.02, .1, 1.6);
    }
    band(top, .72);
    if (pixels >= 5) {
      band(bridge.solar ? '#bdedf7' : steel ? '#596d799e' : '#62422a82', .72, .065, steel ? .86 : .37);
      if (pixels >= 12) band('#fff6d354', .66, .04, steel ? .885 : .395);
      if (bridge.solar) band('#c6edf2', .045);
    }
    if (berth && pixels >= 5) {
      // A mooring ring marks the sea end without extending the sailing line inland.
      ctx.translate(...points.at(-1)!);
      ctx.scale(CELL_PIXELS, CELL_PIXELS);
      ctx.setLineDash([]);
      ctx.beginPath();
      const [x,y] = points[0], [u,v] = points.at(-1)!;
      ctx.rotate(Math.atan2(v-y,u-x) - Math.PI/2);
      ctx.fillStyle = rail;
      ctx.fillRect(-.94,-.56,1.88,.95);
      ctx.fillStyle = top;
      ctx.fillRect(-.86,-.48,1.72,.77);
      ctx.fillStyle = edge;
      ctx.fillRect(-.86,.18,1.72,.08);
      for (const side of [-.71,.71]) {
        ctx.fillStyle = '#493e34';
        ctx.fillRect(side-.1,-.31,.2,.36);
        ctx.fillStyle = '#fff3c6';
        ctx.fillRect(side-.1,-.31,.2,.1);
      }
      ctx.arc(0, 0, .44, 0, 2 * Math.PI);
      ctx.fillStyle = '#205671';
      ctx.fill();
      ctx.strokeStyle = '#fff4cf';
      ctx.lineWidth = .13;
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, .16, 0, 2 * Math.PI);
      ctx.fillStyle = '#b1ebea';
      ctx.fill();
    }
    ctx.restore();
  };
}

// Keep the original Bézier handles at retained vertices. The convex hull
// of each omitted curve bounds its distance to the replacement chord.
function contourPaths(polygon: readonly Point[], radius: number,
  lod?: NonNullable<RegionalSheet['contours']>[number]) {
  const corners = contourCorners(polygon, radius);
  const omitted = new Set<number>();
  function build() {
    const path = new Path2D();
    let error = 0;
    let previous = 0;
    for (let i = 0; i <= corners.length; i++) {
      if (omitted.has(i)) continue;
      const [enter, vertex, exit] = corners[i % corners.length];
      if (i > previous + 1) {
        const [x, y] = corners[previous][2];
        const dx = enter[0] - x, dy = enter[1] - y;
        const lengthSquared = dx * dx + dy * dy;
        for (let j = previous + 1; j < i; j++) {
          for (const [u, v] of corners[j]) {
            const t = lengthSquared ? Math.max(0, Math.min(1, ((u-x)*dx + (v-y)*dy) / lengthSquared)) : 0;
            error = Math.max(error, Math.hypot(u-x-t*dx, v-y-t*dy));
          }
        }
      }
      if (i === corners.length) break;
      if (i === 0) path.moveTo(enter[0] * CELL_PIXELS, enter[1] * CELL_PIXELS);
      else path.lineTo(enter[0] * CELL_PIXELS, enter[1] * CELL_PIXELS);
      path.quadraticCurveTo(vertex[0] * CELL_PIXELS, vertex[1] * CELL_PIXELS, exit[0] * CELL_PIXELS, exit[1] * CELL_PIXELS);
      previous = i;
    }
    path.closePath();
    return { path, error };
  }
  const full = build();
  if (!lod) return () => full.path;
  for (const index of lod.regional) omitted.add(index);
  const regional = omitted.size ? build() : full;
  for (const index of lod.world) omitted.add(index);
  const world = lod.world.length ? build() : regional;
  return (pixels: number) => {
    if (pixels <= .5 && pixels * world.error <= .5) return world.path;
    if (pixels <= 2 && pixels * regional.error <= .5) return regional.path;
    return full.path;
  };
}

// Cache only this 288 × 216 patch, on first use. Rendering never reads back
// the map canvas and does not invalidate the base pyramid or route graph.
function frozenMoor() {
  const image = document.createElement('canvas');
  image.width = 72*4;
  image.height = 54*4;
  const brush = image.getContext('2d')!;
  const pixels = brush.createImageData(image.width,image.height);
  for (let j=0;j<image.height;j++) for (let i=0;i<image.width;i++) {
    const x = 273+(i+.5)/4, y = 69+(j+.5)/4;
    const d = moorDepth(x,y);
    if (d < -.7) continue;
    const edge = Math.max(0,1-Math.abs(d)*5);
    const light = 45*edge + 6*Math.sin(i*.9+j*1.2) + 5*Math.cos(i*.4-j*.7);
    const k = (j*image.width+i)*4;
    pixels.data[k] = 147 + light;
    pixels.data[k+1] = 210 + light;
    pixels.data[k+2] = 232 + light;
    pixels.data[k+3] = Math.min(220,(d+.7)*330);
  }
  brush.putImageData(pixels,0,0);
  return (ctx: CanvasRenderingContext2D, boundary: Path2D) => {
    ctx.save();
    ctx.clip(boundary);
    ctx.scale(CELL_PIXELS,CELL_PIXELS);
    ctx.drawImage(image,273,69,72,54);
    ctx.restore();
  };
}

let vegetation: typeof import('./vegetation.js').paintVegetation | undefined;

export async function loadVegetation() {
  vegetation ??= (await import('./vegetation.js')).paintVegetation;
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
  const levels = new Map(sheet.contours?.map(record => [record.layer, record]));
  const terrain = sheet.layers.map(({ terrain, polygon }, index) => {
    const pathAt = contourPaths(polygon, isShore(terrain) ? profile.coast : profile.contour, levels.get(index));
    const xs = polygon.map(([x]) => x);
    const ys = polygon.map(([, y]) => y);
    return { pathAt, surface: terrain, minX: Math.min(...xs), minY: Math.min(...ys),
      maxX: Math.max(...xs), maxY: Math.max(...ys) };
  });
  // Batch consecutive, disjoint forests at the coarsest scale. Testing
  // at the upper scale limit keeps every component within its error budget.
  const overviewTerrain: typeof terrain = [];
  for (const layer of terrain) {
    const last = overviewTerrain.at(-1);
    if (layer.surface !== 'forest' || last?.surface !== 'forest' ||
        (last.minX <= layer.maxX && last.maxX >= layer.minX &&
         last.minY <= layer.maxY && last.maxY >= layer.minY)) {
      overviewTerrain.push(layer);
      continue;
    }
    const group = new Path2D();
    group.addPath(last.pathAt(.5));
    group.addPath(layer.pathAt(.5));
    overviewTerrain[overviewTerrain.length - 1] = {
      surface: 'forest', pathAt: () => group,
      minX: Math.min(last.minX, layer.minX), minY: Math.min(last.minY, layer.minY),
      maxX: Math.max(last.maxX, layer.maxX), maxY: Math.max(last.maxY, layer.maxY),
    };
  }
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
  if (sheet.regions.includes('johto')) {
    // Only physical passages. Route 20 also has mode=cave at Cinnabar,
    // and Mt. Moon's summit pair belongs to the editable building layer.
    const caves = new Set(['kanto/digletts-cave', 'kanto/rock-tunnel', 'kanto/victory-road',
      'johto/cliff-cave-passage', 'johto/dark-cave', 'johto/mt-mortar', 'johto/union-cave']);
    for (const segment of sheet.segments) {
      if (segment.mode === 'cave' && caves.has(segment.feature)) endpoints.push(segment.points[0], segment.points.at(-1)!);
    }
    for (const place of sheet.places) {
      if (['johto/mt-silver-cave', 'johto/dragons-den', 'kanto/cerulean-cave'].includes(place.id)) endpoints.push(place.cell);
    }
  }
  if (sheet.regions.includes('sinnoh')) endpoints.push(...sinnohEntrances(sheet));
  const mouths = [...new Map(endpoints.map(cell => [cell.join(','), cell])).values()].flatMap(cell => {
    const face = caveFace(sheet.layers, profile.contour, [cell[0] + .5, cell[1] + .5], 2.5);
    return face ? [{ cell, face }] : [];
  });
  const berths = ferryLandings(sheet).map(deck => prepareBridge(deck, deck.points.map(sheetPoint)));
  const bridgeDecks = [...riverBridges, ...landingDecks].filter(bridge => sheet.segments.some(s => s.feature === bridge.feature))
    .map(bridge => prepareBridge(bridge, streetCurve(bridge.feature, bridge.points, profile.route).map(sheetPoint)));
  let routes: Map<Mode, Path2D> | undefined;
  const moor = id === 'black-white' ? terrain.find(layer => layer.surface === 'marsh') : undefined;
  let winter: ReturnType<typeof frozenMoor> | undefined;
  const divePoints = (sheet.dive_points ?? []).map(sheetPoint);

  return (ctx, origin, zoom, viewport, { ocean, routes: opacity, terrain: showBlocks = true, overview = false, sink, foreground } = { ocean: true, routes: 1 }) => {
    const showTerrain = showBlocks && show('terrain');
    const showRoutes = opacity > 0 && show('routes');
    if (!showTerrain) tiles?.close();
    const mouthOpacity = townBuildingOpacity(zoom * CELL_PIXELS);
    const showMouths = mouths.length && opacity > 0 && mouthOpacity > 0 && show('building:cave-entrance');
    // Like roads, draw once above cached tiles on both compositors.
    const ice = moor && opacity > 0 && show('terrain') && show('terrain:unova-winter');
    const grass = vegetation && !overview && opacity > 0 && zoom * CELL_PIXELS > 2
      && show('terrain') && show('terrain:vegetation') && vegetation;
    if (!showTerrain && !showRoutes && !showMouths && !ice && !grass) return;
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
      for (const { pathAt, surface, minX, minY, maxX, maxY } of cell <= .5 ? overviewTerrain : terrain) {
        if (x + maxX * cell < -4 || y + maxY * cell < -4 || x + minX * cell > width + 4 || y + minY * cell > height + 4) continue;
        const path = pathAt(cell);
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
    if (foreground && (showRoutes || showMouths || ice || grass)) {
      ctx.restore();
      ctx = foreground;
      ctx.save();
      ctx.translate(...origin);
      ctx.scale(zoom, zoom);
    }
    if (grass) grass(ctx, id, CELL_PIXELS, zoom * CELL_PIXELS, origin, viewport, texture, opacity);
    if (ice) (winter ??= frozenMoor())(ctx, moor.pathAt(zoom*CELL_PIXELS));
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
    if (show('route:ferry')) for (const paint of berths) paint(ctx, zoom);
    if (show('route:walk')) for (const paint of bridgeDecks) paint(ctx, zoom);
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
