import { distanceToLineSquared, roundRoute as jsRoundRoute } from './map-lines.js';
import type { RegionalSheet } from './regional.js';
import type { Point } from './map-gestures.js';

export type ScreenBox = { x: number; y: number; width: number; height: number };
export type QueryBounds = readonly [number, number, number, number];
export type LabelAnchor = readonly [x: number, y: number, width: number];
export type RouteLines = ReturnType<typeof encodeRouteLines>;
export type RenderGeometry = {
  layout(anchors: readonly LabelAnchor[], reserved: readonly ScreenBox[], viewport: Point, height: number): (ScreenBox | undefined)[];
  hitRoutes(routes: RouteLines, tolerances: readonly number[], point: Point, hits: Set<string>): void;
  queryBounds(data: Float64Array, bounds: QueryBounds): readonly number[];
  nearestPoint(points: readonly Point[], target: Point, maxDistSq: number): number;
  pointInPolygon(polygon: readonly Point[], target: Point): boolean;
  roundRoute(points: readonly Point[], radius: number, anchors?: ReadonlySet<string>): readonly Point[];
};

export function encodeRouteLines(segments: RegionalSheet['segments']) {
  const modes = [...new Set(segments.map(({ mode }) => mode))];
  const features = segments.map(({ feature }) => feature);
  const data = new Float64Array(6 * segments.reduce((count, { points }) => count + points.length - 1, 0));
  let at = 0;
  for (const [id, { mode, points }] of segments.entries()) {
    const modeId = modes.indexOf(mode);
    for (let i = 1; i < points.length; i++) {
      const [ax, ay] = points[i - 1];
      const [bx, by] = points[i];
      data.set([ax, ay, bx, by, modeId, id], at);
      at += 6;
    }
  }
  return { modes, features, data };
}

export const jsRenderGeometry: RenderGeometry = {
  layout(anchors, reserved, [width, height], labelHeight) {
    const occupied = [...reserved, ...anchors.map(([x, y]) => ({ x: x - 6, y: y - 6, width: 12, height: 12 }))];
    return anchors.map(([x, y, widthOfLabel]) => {
      const positions = [
        [x + 7, y - labelHeight / 2], [x - widthOfLabel - 7, y - labelHeight / 2],
        [x - widthOfLabel / 2, y - labelHeight - 7], [x - widthOfLabel / 2, y + 7],
      ];
      for (const [left, top] of positions) {
        if (left < 3 || top < 3 || left + widthOfLabel > width - 3 || top + labelHeight > height - 3
          || occupied.some(box => left < box.x + box.width && left + widthOfLabel > box.x
            && top < box.y + box.height && top + labelHeight > box.y)) continue;
        const box = { x: left, y: top, width: widthOfLabel, height: labelHeight };
        occupied.push(box);
        return box;
      }
    });
  },
  hitRoutes({ data, features }, tolerances, point, hits) {
    let last = -1;
    for (let at = 0; at < data.length; at += 6) {
      const id = data[at + 5];
      const tolerance = tolerances[data[at + 4]];
      if (id !== last && tolerance > 0
        && distanceToLineSquared(point, [data[at], data[at + 1]], [data[at + 2], data[at + 3]]) <= tolerance ** 2) {
        last = id;
        hits.add(features[id]);
      }
    }
  },
  queryBounds(data, [left, top, right, bottom]) {
    const hits: number[] = [];
    for (let i = 0; i < data.length; i += 4) if (data[i] <= right && data[i + 1] <= bottom && data[i + 2] >= left && data[i + 3] >= top) hits.push(i / 4);
    return hits;
  },
  nearestPoint(points, [x, y], maxDistSq) {
    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(maxDistSq) || maxDistSq <= 0) return -1;
    let best = maxDistSq;
    let found = -1;
    for (let i = 0; i < points.length; i++) {
      const dx = points[i][0] - x;
      const dy = points[i][1] - y;
      const distSq = dx * dx + dy * dy;
      if (distSq < best) {
        best = distSq;
        found = i;
      }
    }
    return found;
  },
  pointInPolygon(polygon, [x, y]) {
    if (polygon.length < 3 || !Number.isFinite(x) || !Number.isFinite(y)) return false;
    let inside = false;
    let prev = polygon[polygon.length - 1];
    for (const curr of polygon) {
      if ((prev[1] > y) !== (curr[1] > y)
        && x < prev[0] + (curr[0] - prev[0]) * (y - prev[1]) / (curr[1] - prev[1])) inside = !inside;
      prev = curr;
    }
    return inside;
  },
  roundRoute(points, radius, anchors) {
    return jsRoundRoute(points, radius, anchors);
  },
};

export function wasmRenderGeometry(exports: WebAssembly.Exports): RenderGeometry | undefined {
  const {
    memory,
    atlas_render_scratch: reserve,
    atlas_layout_labels: layout,
    atlas_route_hits: hit,
    atlas_route_index_build: buildRoutes,
    atlas_route_index_hits: indexedRoutes,
    atlas_bounds_index_build: buildBounds,
    atlas_bounds_index_query: indexedBounds,
    atlas_nearest_point: nearest,
    atlas_point_in_polygon: inPolygon,
    atlas_round_route: round,
  } = exports;
  if (!(memory instanceof WebAssembly.Memory) || typeof reserve !== 'function' || typeof layout !== 'function' || typeof hit !== 'function') return;
  const heap = memory, alloc = reserve;
  const routeIndexes = new WeakMap<Float64Array, number>();
  const boundsIndexes = new WeakMap<Float64Array, number>();
  function build(data: Float64Array, stride: number, operation: Function, indexes: WeakMap<Float64Array, number>): number {
    const ptr = alloc(data.length);
    new Float64Array(heap.buffer, ptr, data.length).set(data);
    const id = operation(data.length / stride) as number;
    if (id) indexes.set(data, id);
    return id;
  }
  return {
    layout(anchors, reserved, [width, height], labelHeight) {
      const count = anchors.length;
      const length = 4 * (3 * count + reserved.length);
      const ptr = reserve(length);
      let data = new Float64Array(memory.buffer, ptr, length);
      for (let i = 0; i < count; i++) {
        const offset = i * 4;
        data.set(anchors[i], offset);
        data[offset + 3] = 0;
      }
      for (const [i, box] of reserved.entries()) {
        const offset = 4 * (count + i);
        data[offset] = box.x;
        data[offset + 1] = box.y;
        data[offset + 2] = box.width;
        data[offset + 3] = box.height;
      }
      layout(count, reserved.length, width, height, labelHeight);
      // Re-acquire the view in case internal allocations grew WebAssembly memory.
      data = new Float64Array(memory.buffer, ptr, length);
      return anchors.map((_, i) => {
        const offset = i * 4;
        return data[offset + 3] ? { x: data[offset], y: data[offset + 1], width: data[offset + 2], height: labelHeight } : undefined;
      });
    },
    hitRoutes({ data, features }, tolerances, [x, y], hits) {
      const lines = data.length / 6;
      if (lines && typeof buildRoutes === 'function' && typeof indexedRoutes === 'function') {
        let handle = routeIndexes.get(data) ?? build(data, 6, buildRoutes, routeIndexes);
        for (let attempt = 0; handle && attempt < 2; attempt++) {
          const size = tolerances.length + lines;
          const ptr = reserve(size);
          new Float64Array(memory.buffer, ptr, size).set(tolerances);
          const count = indexedRoutes(handle, tolerances.length, x, y);
          if (count >= 0) {
            const buffer = new Float64Array(memory.buffer, ptr, size);
            for (let i = 0; i < count; i++) hits.add(features[buffer[tolerances.length + i]]);
            return;
          }
          handle = build(data, 6, buildRoutes, routeIndexes);
        }
      }
      const resultStart = data.length + tolerances.length;
      const length = resultStart + lines;
      const ptr = reserve(length);
      let buffer = new Float64Array(memory.buffer, ptr, length);
      buffer.set(data);
      buffer.set(tolerances, data.length);
      const count = hit(lines, tolerances.length, x, y);
      buffer = new Float64Array(memory.buffer, ptr, length);
      for (let i = 0; i < count; i++) hits.add(features[buffer[resultStart + i]]);
    },
    queryBounds(data, bounds) {
      if (!data.length || typeof buildBounds !== 'function' || typeof indexedBounds !== 'function') return jsRenderGeometry.queryBounds(data, bounds);
      let handle = boundsIndexes.get(data) ?? build(data, 4, buildBounds, boundsIndexes);
      for (let attempt = 0; handle && attempt < 2; attempt++) {
        const size = data.length / 4;
        const ptr = reserve(size);
        const count = indexedBounds(handle, ...bounds);
        if (count >= 0) return Array.from(new Float64Array(memory.buffer, ptr, count));
        handle = build(data, 4, buildBounds, boundsIndexes);
      }
      return jsRenderGeometry.queryBounds(data, bounds);
    },
    nearestPoint(points, [x, y], maxDistSq) {
      if (typeof nearest !== 'function') return jsRenderGeometry.nearestPoint(points, [x, y], maxDistSq);
      const count = points.length;
      if (!count) return -1;
      const ptr = reserve(count * 2);
      const buffer = new Float64Array(memory.buffer, ptr, count * 2);
      for (let i = 0; i < count; i++) {
        buffer[i * 2] = points[i][0];
        buffer[i * 2 + 1] = points[i][1];
      }
      return nearest(count, x, y, maxDistSq);
    },
    pointInPolygon(polygon, [x, y]) {
      if (typeof inPolygon !== 'function') return jsRenderGeometry.pointInPolygon(polygon, [x, y]);
      const count = polygon.length;
      if (count < 3) return false;
      const ptr = reserve(count * 2);
      const buffer = new Float64Array(memory.buffer, ptr, count * 2);
      for (let i = 0; i < count; i++) {
        buffer[i * 2] = polygon[i][0];
        buffer[i * 2 + 1] = polygon[i][1];
      }
      return inPolygon(count, x, y) !== 0;
    },
    roundRoute(points, radius, anchors) {
      if (typeof round !== 'function' || points.length < 3 || radius <= 0) {
        return jsRenderGeometry.roundRoute(points, radius, anchors);
      }
      const count = points.length;
      const inputLen = count * 3;
      const maxOut = (count - 2) * 7 + 2;
      const total = inputLen + maxOut * 2;
      const ptr = reserve(total);
      let buffer = new Float64Array(memory.buffer, ptr, total);
      for (let i = 0; i < count; i++) {
        const p = points[i];
        buffer[i * 3] = p[0];
        buffer[i * 3 + 1] = p[1];
        buffer[i * 3 + 2] = anchors?.has(`${p[0]},${p[1]}`) ? 1 : 0;
      }
      const written: number = round(count, radius);
      buffer = new Float64Array(memory.buffer, ptr, total);
      const out: Point[] = new Array(written);
      for (let i = 0; i < written; i++) {
        out[i] = [buffer[inputLen + i * 2], buffer[inputLen + i * 2 + 1]];
      }
      return out;
    },
  };
}
