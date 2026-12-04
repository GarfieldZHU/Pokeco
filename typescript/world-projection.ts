import type { Region } from './map.js';
import type { Point } from './map-gestures.js';
import type { RegionalSheet } from './regional.js';

export function worldSheetTransform(sheet: RegionalSheet, regions: readonly Region[]) {
  const positions = sheet.regions.map(id => {
    const placement = regions.find(region => region.id === id)?.placement;
    if (!placement) throw new Error('Missing world placement for ' + id);
    return placement;
  });
  const x = Math.min(...positions.map(position => position[0]));
  const y = Math.min(...positions.map(position => position[1]));
  const width = Math.max(...positions.map(([x, , w]) => x + w)) - x;
  const height = Math.max(...positions.map(([, y, , h]) => y + h)) - y;
  // Center on the existing world layout and use the same scale for both axes.
  const cell = width / sheet.size[0];
  const top = y + (height - cell * sheet.size[1]) / 2;
  const project = ([u, v]: Point): Point => [x + u * cell, top + v * cell];
  return { project, cell };
}
