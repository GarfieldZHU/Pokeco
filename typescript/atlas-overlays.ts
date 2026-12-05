import { AtlasError, viewKey } from './atlas-types.js';
import type { Bounds, FeatureRef, Overlay, OverlayFeature, Point } from './atlas-types.js';

const ID = /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/;
const COLOR = /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i;
const MAX_VERTICES = 8192;
const MAX_FEATURES = 512;

export function isPoint(point: unknown): point is Point {
  return Array.isArray(point) && point.length === 2 && point.every(Number.isFinite);
}

function invalid(): never {
  throw new AtlasError('INVALID_ARGUMENT', 'Invalid atlas overlay');
}

function plainJson(value: unknown, depth: number, budget: { remaining: number }): boolean {
  if (depth > 10 || --budget.remaining < 0) return false;
  if (value === null || typeof value === 'boolean' || Number.isFinite(value)) return true;
  if (typeof value === 'string') return value.length <= 4096;
  if (Array.isArray(value)) return value.every(item => plainJson(item, depth + 1, budget));
  if (typeof value !== 'object' || (Object.getPrototypeOf(value) !== Object.prototype && Object.getPrototypeOf(value) !== null)) return false;
  return Object.entries(value).every(([key, item]) => key.length <= 128 && plainJson(item, depth + 1, budget));
}

export function validateOverlay(overlay: Overlay, bounds: Bounds): Overlay {
  if (!overlay || typeof overlay.id !== 'string' || !ID.test(overlay.id) || overlay.id === 'pokeco'
    || (overlay.order !== undefined && (!Number.isInteger(overlay.order) || Math.abs(overlay.order) > 1000))
    || !Array.isArray(overlay.features) || overlay.features.length > MAX_FEATURES) invalid();
  const ids = new Set<string>();
  let vertices = 0;
  const budget = { remaining: 8192 };
  for (const feature of overlay.features as readonly OverlayFeature[]) {
    if (!feature || typeof feature.id !== 'string' || !ID.test(feature.id) || ids.has(feature.id)
      || (feature.label !== undefined && (typeof feature.label !== 'string' || feature.label.length > 160))
      || (feature.interactive !== undefined && typeof feature.interactive !== 'boolean')
      || (feature.labels !== undefined && (!feature.labels || Object.values(feature.labels)
        .some(label => typeof label !== 'string' || !label.trim() || label.length > 160)
        || !feature.labels.zh || !feature.labels.en))
      || (feature.interactive && !feature.label?.trim() && !feature.labels)) invalid();
    ids.add(feature.id);
    if (!feature.geometry) invalid();
    const { type, coordinates } = feature.geometry;
    const points = type === 'Point' ? [coordinates] : coordinates;
    if (!['Point', 'LineString', 'Polygon'].includes(type) || !Array.isArray(points)
      || points.length < (type === 'Polygon' ? 3 : type === 'LineString' ? 2 : 1)
      || (vertices += points.length) > MAX_VERTICES
      || points.some(point => !isPoint(point) || point[0] < bounds[0] || point[0] > bounds[2]
        || point[1] < bounds[1] || point[1] > bounds[3])) invalid();
    if (feature.style) {
      const { color, strokeWidth, markerSize, alpha } = feature.style;
      if ((color !== undefined && (typeof color !== 'string' || !COLOR.test(color)))
        || (strokeWidth !== undefined && (!Number.isFinite(strokeWidth) || strokeWidth < 1 || strokeWidth > 20))
        || (markerSize !== undefined && (!Number.isFinite(markerSize) || markerSize < 2 || markerSize > 32))
        || (alpha !== undefined && (!Number.isFinite(alpha) || alpha < 0 || alpha > 1))) invalid();
    }
    if (feature.properties !== undefined && (typeof feature.properties !== 'object'
      || feature.properties === null || Array.isArray(feature.properties) || !plainJson(feature.properties, 0, budget))) invalid();
  }
  return structuredClone(overlay);
}

export function overlayAnchor(feature: OverlayFeature): Point {
  const { type, coordinates } = feature.geometry;
  return type === 'Point' ? coordinates : coordinates[Math.floor(coordinates.length / 2)];
}

export function drawOverlay(ctx: CanvasRenderingContext2D, feature: OverlayFeature, project: (point: Point) => Point, selected: boolean): void {
  const { geometry, style } = feature;
  ctx.save();
  ctx.beginPath();
  ctx.strokeStyle = style?.color ?? '#214760';
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.lineWidth = (style?.strokeWidth ?? 3) + (selected ? 2 : 0);
  const alpha = style?.alpha ?? 1;
  ctx.globalAlpha = alpha;
  if (geometry.type === 'Point') {
    const [x, y] = project(geometry.coordinates);
    ctx.arc(x, y, (style?.markerSize ?? 7) + (selected ? 3 : 0), 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#fff';
    ctx.lineWidth = 2;
  } else {
    for (const [index, point] of geometry.coordinates.entries()) {
      if (index === 0) ctx.moveTo(...project(point));
      else ctx.lineTo(...project(point));
    }
    if (geometry.type === 'Polygon') {
      ctx.closePath();
      ctx.globalAlpha = alpha * 0.22;
      ctx.fill('evenodd');
      ctx.globalAlpha = alpha;
    }
  }
  ctx.stroke();
  ctx.restore();
}

function distanceToSegment([x, y]: Point, [ax, ay]: Point, [bx, by]: Point): number {
  const dx = bx - ax;
  const dy = by - ay;
  const length = dx ** 2 + dy ** 2;
  const t = length ? Math.max(0, Math.min(1, ((x - ax) * dx + (y - ay) * dy) / length)) : 0;
  return Math.hypot(x - ax - t * dx, y - ay - t * dy);
}

export function hitOverlay(feature: OverlayFeature, [x, y]: Point, project: (point: Point) => Point): boolean {
  if (!feature.interactive || feature.style?.alpha === 0) return false;
  const { geometry, style } = feature;
  if (geometry.type === 'Point') return distanceToSegment([x, y], project(geometry.coordinates), project(geometry.coordinates)) <= (style?.markerSize ?? 7) + 4;
  const points = geometry.coordinates.map(project);
  const polygon = geometry.type === 'Polygon';
  let inside = false;
  for (let index = polygon ? 0 : 1; index < points.length; index++) {
    const a = points.at(index - 1)!;
    const b = points[index];
    if (distanceToSegment([x, y], a, b) <= (style?.strokeWidth ?? 3) / 2 + 4) return true;
    if (polygon && (a[1] > y) !== (b[1] > y)
      && x < a[0] + (b[0] - a[0]) * (y - a[1]) / (b[1] - a[1])) inside = !inside;
  }
  return inside;
}

export function orderedOverlays(groups: Iterable<Overlay>, view: string): Overlay[] {
  return [...groups].filter(group => viewKey(group.view) === view)
    .sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || a.id.localeCompare(b.id, 'en'));
}

export function sameFeature(a: FeatureRef | null, b: FeatureRef | null): boolean {
  return a === b || (a !== null && b !== null && a.namespace === b.namespace && a.id === b.id);
}
