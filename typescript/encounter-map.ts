import type { MapController } from './atlas-controller.js';
import type { OverlayFeature, Point } from './atlas-types.js';
import { regionalRoutes } from './regional.js';
import { terrainProfile } from './terrain-appearance.js';
import { worldSheetTransform } from './world-projection.js';

export const ENCOUNTER_MINT = '#65f0b5';
export const ENCOUNTER_AREA = '#bff8ff';
const INK = '#153630';

export function drawEncounterPoint(ctx: CanvasRenderingContext2D, feature: OverlayFeature, [x, y]: Point, selected: boolean): void {
  const { count, area } = feature.properties ?? {};
  const radius = (feature.style?.markerSize ?? 7) + (selected ? 2 : 0);
  ctx.save();
  ctx.beginPath();
  if (area) {
    ctx.moveTo(x, y - radius);
    ctx.lineTo(x + radius, y);
    ctx.lineTo(x, y + radius);
    ctx.lineTo(x - radius, y);
    ctx.closePath();
  } else ctx.arc(x, y, radius, 0, Math.PI * 2);
  ctx.lineJoin = 'round';
  ctx.fillStyle = INK;
  ctx.fill();
  ctx.strokeStyle = INK;
  ctx.lineWidth = selected ? 6 : 4;
  ctx.stroke();
  ctx.strokeStyle = selected ? '#ffe397' : area ? ENCOUNTER_AREA : ENCOUNTER_MINT;
  ctx.lineWidth = 2;
  ctx.stroke();
  ctx.fillStyle = ctx.strokeStyle;
  if (typeof count === 'number') {
    ctx.font = '700 11px system-ui';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(String(count), x, y + .5);
  } else {
    ctx.beginPath();
    ctx.arc(x, y, selected ? 3 : 2.25, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

export function encounterGrid(map: MapController, region?: string | null) {
  const data = map.currentData();
  if (data.kind === 'region') {
    return { cell: 1, sheet: data.sheet, id: data.id, project: (point: Point) => point };
  }
  if (data.kind === 'world') {
    const source = map.data.worldSheets.find(item => region && item.sheet.regions.includes(region));
    if (source) return { ...source, ...worldSheetTransform(source.sheet, map.data.atlas.regions) };
  }
}

export function encounterRoute(map: MapController, grid: NonNullable<ReturnType<typeof encounterGrid>>,
  id: string): OverlayFeature[] {
  const radius = terrainProfile(map.data.terrainStyle, 'sheet:' + grid.id).route;
  const paths = regionalRoutes(grid.sheet, radius).filter(segment => segment.feature === id);
  return paths.flatMap(({ points }, index) => {
    const geometry = { type: 'LineString' as const, coordinates: points.map(([x, y]) => grid.project([x + .5, y + .5])) };
    return [
      { id: 'route-halo-' + index, geometry, style: { color: INK, strokeWidth: 8, alpha: .74 } },
      { id: 'route-' + index, geometry, style: { color: ENCOUNTER_MINT, strokeWidth: 3 } },
    ];
  });
}

// Spread the wave across distinct screen positions and keep the compositor workload bounded.
export function wavePoints(points: readonly Point[], [width, height]: Point): Point[] {
  const buckets = new Set<string>();
  const visible = points.filter(([x, y]) => {
    if (x < 18 || x > width - 18 || y < 18 || y > height - 18) return false;
    const bucket = Math.floor(x / 48) + ':' + Math.floor(y / 48);
    if (buckets.has(bucket)) return false;
    buckets.add(bucket);
    return true;
  }).sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const count = Math.min(9, visible.length);
  return Array.from({ length: count }, (_, index) => visible[Math.round(index * (visible.length - 1) / Math.max(1, count - 1))]);
}
