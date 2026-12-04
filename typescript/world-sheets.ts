import type { Region } from './map.js';
import type { Point } from './map-gestures.js';
import { createRegionalPainter, type RegionalSheet } from './regional.js';
import { CELL_PIXELS } from './scene.js';
import { worldSheetTransform } from './world-projection.js';

export interface WorldSheetData {
  id: string;
  cuts: readonly number[];
  sheet: RegionalSheet;
}

export function prepareWorldSheet(data: WorldSheetData, regions: readonly Region[], show: (layer: string) => boolean) {
  const { sheet, cuts } = data;
  const { project, cell } = worldSheetTransform(sheet, regions);
  const origin = project([0, 0]);
  const end = project(sheet.size);
  const coast = new Path2D();
  for (const { terrain, polygon } of sheet.layers) {
    if (terrain !== 'land' && terrain !== 'shallows') continue;
    const [first, ...rest] = polygon;
    coast.moveTo(...project(first));
    for (const point of rest) coast.lineTo(...project(point));
    coast.closePath();
  }
  const painter = createRegionalPainter(sheet, undefined, show);
  return {
    ...data,
    cell,
    coast,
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
    paint(ctx: CanvasRenderingContext2D, screen: Point, zoom: number, viewport: Point, routes: number): void {
      painter(ctx, screen, zoom * cell / CELL_PIXELS, viewport, { ocean: false, routes });
    },
  };
}
