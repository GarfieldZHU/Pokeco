import type { RegionalSheet } from '../typescript/regional.ts';

// Only closed basins use this check. Rivers, estuaries and ocean layers are
// deliberately allowed to reach the sea. Two cells of slack absorbs rounding.
export function checkInlandWater(sheet: Pick<RegionalSheet, 'layers'>, scale: number,
  wet: (x: number, y: number) => boolean) {
  for (const { terrain, polygon } of sheet.layers) {
    if (terrain !== 'lake') continue;
    const xs = polygon.map(p => p[0]), ys = polygon.map(p => p[1]);
    const left = (Math.min(...xs) - 2) * scale, top = (Math.min(...ys) - 2) * scale;
    const w = (Math.max(...xs) + 2) * scale - left, h = (Math.max(...ys) + 2) * scale - top;
    const mask = new Uint8Array(w * h);
    let seeds = 0;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      if (!wet(left + x, top + y)) continue;
      mask[y * w + x] = 1;
    }
    // Flood from every wet boundary pixel so separate bays cannot hide a leak.
    const stack: number[] = [];
    for (let x = 0; x < w; x++) stack.push(x, (h - 1) * w + x);
    for (let y = 1; y < h - 1; y++) stack.push(y * w, y * w + w - 1);
    while (stack.length) {
      const i = stack.pop()!;
      if (mask[i] !== 1) continue;
      mask[i] = 2;
      if (i % w) stack.push(i - 1);
      if (i % w < w - 1) stack.push(i + 1);
      if (i >= w) stack.push(i - w);
      if (i < w * (h - 1)) stack.push(i + w);
    }
    // Sample actual water inside the polygon, excluding dry central islands.
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const value = mask[y * w + x];
      if (!value) continue;
      const u = (left + x + .5) / scale, v = (top + y + .5) / scale;
      let inside = false;
      for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
        const [a, b] = polygon[j], [c, d] = polygon[i];
        if ((b > v) !== (d > v) && u < a + (c - a) * (v - b) / (d - b)) inside = !inside;
      }
      if (!inside) continue;
      if (value === 2) throw Error('Open lake shore near ' + [u, v]);
      seeds++;
    }
    if (!seeds) throw Error('Dry lake near ' + polygon[0]);
  }
}
