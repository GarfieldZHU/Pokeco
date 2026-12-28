import type { Pyramid, SheetTexture, TileSink } from './sheet-texture.js';
import type { Region } from './map.js';
import type { Point } from './map-gestures.js';
import { createRegionalPainter, isShore, regionalRoutes, type RegionalSheet } from './regional.js';
import { traceContour } from './map-lines.js';
import { terrainProfile, type TerrainStyle } from './terrain-appearance.js';
import { CELL_PIXELS } from './scene.js';
import { worldSheetTransform } from './world-projection.js';

export interface WorldSheetData {
  id: string;
  pyramid?: Pyramid;
  cuts: readonly number[];
  sheet: RegionalSheet;
}

export function prepareWorldSheet(data: WorldSheetData, regions: readonly Region[], show: (layer: string) => boolean, style?: TerrainStyle,
  texture?: SheetTexture, canvas?: HTMLCanvasElement, roads?: () => import('./roads.js').RoadRenderer | undefined) {
  const { sheet, cuts } = data;
  const { project, cell } = worldSheetTransform(sheet, regions);
  const origin = project([0, 0]);
  const end = project(sheet.size);
  const profile = terrainProfile(style, 'sheet:' + data.id);
  const coast = new Path2D();
  const land = new Path2D();
  for (const { terrain, polygon } of sheet.layers) {
    if (!isShore(terrain)) continue;
    const points = polygon.map(project);
    traceContour(coast, points, profile.coast * cell);
    if (terrain === 'land') traceContour(land, points, profile.coast * cell);
  }
  let segments: RegionalSheet['segments'] | undefined;
  const getSegments = () => segments ??= regionalRoutes(sheet, profile.route);
  const painter = createRegionalPainter(sheet, getSegments, undefined, show, style, data.id, texture, canvas, roads);
  const borders = new Map(sheet.regions.map((id, index) => {
    const west = cuts[index - 1];
    const east = cuts[index];
    const clip = cuts.length ? new Path2D() : undefined;
    clip?.rect(project([west ?? 0, 0])[0], origin[1], ((east ?? sheet.size[0]) - (west ?? 0)) * cell, end[1] - origin[1]);
    const seam = new Path2D();
    for (const cut of [west, east]) if (cut !== undefined) {
      seam.moveTo(...project([cut, 0]));
      seam.lineTo(...project([cut, sheet.size[1]]));
    }
    return [id, { land, clip, seam }] as const;
  }));
  return {
    ...data,
    texture,
    getSegments,
    cell,
    coast,
    borders,
    project,
    origin,
    end,
    regionAt(x: number): string {
      const index = cuts.findIndex(cut => x < origin[0] + cut * cell);
      return sheet.regions[index < 0 ? cuts.length : index];
    },
    routeOpacity(worldScale: number): number {
      return Math.min(1, Math.max(0, (worldScale - 2.1) / 2.1));
    },
    paint(ctx: CanvasRenderingContext2D, screen: Point, zoom: number, viewport: Point, routes: number, terrain = true, overview = false, sink?: TileSink, foreground?: CanvasRenderingContext2D): void {
      if (sink?.setSheet) {
        const { a, d, e, f } = ctx.getTransform();
        sink.setSheet({ id: data.id, size: sheet.size, textured: !!texture, rect: [e + screen[0] * a, f + screen[1] * d,
          sheet.size[0] * cell * zoom * a, sheet.size[1] * cell * zoom * d] });
      }
      painter(ctx, screen, zoom * cell / CELL_PIXELS, viewport, { ocean: false, routes, terrain, overview, sink, foreground });
    },
  };
}
