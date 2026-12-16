import { distanceToLineSquared } from './map-lines.js';
import type { RegionalSheet } from './regional.js';
import type { Point } from './map-gestures.js';

export type ScreenBox = { x: number; y: number; width: number; height: number };
export type LabelAnchor = readonly [x: number, y: number, width: number];
export type RouteLines = ReturnType<typeof encodeRouteLines>;
export type RenderGeometry = {
  layout(anchors: readonly LabelAnchor[], reserved: readonly ScreenBox[], viewport: Point, height: number): (ScreenBox | undefined)[];
  hitRoutes(routes: RouteLines, tolerances: readonly number[], point: Point, hits: Set<string>): void;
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
};

export function wasmRenderGeometry(exports: WebAssembly.Exports): RenderGeometry | undefined {
  const { memory, atlas_render_scratch: reserve, atlas_layout_labels: layout, atlas_route_hits: hit } = exports;
  if (!(memory instanceof WebAssembly.Memory) || typeof reserve !== 'function' || typeof layout !== 'function' || typeof hit !== 'function') return;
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
  };
}
