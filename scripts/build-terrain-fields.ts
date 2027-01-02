import { writeFile, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';
import { contourCorners } from '../typescript/map-lines.ts';
import { terrainProfile, type TerrainStyle } from '../typescript/terrain-style.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { Point } from '../typescript/atlas-types.ts';

// IDs are a lossless, versioned categorical contract for the fragment shader.
export const materials = ['ocean', 'shallows', 'water', 'lake', 'lagoon', 'deep_sea', 'waterfall',
  'land', 'forest', 'foothill', 'cliff', 'mountain', 'snow', 'volcanic', 'sand', 'basin', 'city', 'marsh'] as const;
const wet = (id: number) => id <= 6;
export const newBarkField = { x: 288, y: 288, size: 64, density: 4 } as const;

type Raster = { width: number; height: number; x: number; y: number; density: number };
function contour(polygon: readonly Point[], radius: number): Point[] {
  return contourCorners(polygon, radius).flatMap(([a, b, c]) => {
    const points: Point[] = [a];
    const steps = Math.max(2, Math.ceil(Math.hypot(c[0] - a[0], c[1] - a[1]) * 2));
    for (let i = 1; i <= steps; i++) {
      const t = i / steps, s = 1 - t;
      points.push([s * s * a[0] + 2 * s * t * b[0] + t * t * c[0], s * s * a[1] + 2 * s * t * b[1] + t * t * c[1]]);
    }
    return points;
  });
}

/** Paint authored contours in the same order as the sheet painter, in cell coordinates. */
export function rasterMaterials(sheet: RegionalSheet, profile: ReturnType<typeof terrainProfile>, raster: Raster): Uint8Array {
  const { width, height, x, y, density } = raster;
  const result = new Uint8Array(width * height);
  for (const layer of sheet.layers) {
    const material = materials.indexOf(layer.terrain as typeof materials[number]);
    if (material < 0) throw new Error(`Unknown field material ${layer.terrain}`);
    const polygon = contour(layer.polygon, layer.terrain === 'land' || layer.terrain === 'shallows' ? profile.coast : profile.contour);
    const top = Math.max(0, Math.floor((Math.min(...polygon.map(p => p[1])) - y) * density));
    const bottom = Math.min(height, Math.ceil((Math.max(...polygon.map(p => p[1])) - y) * density));
    for (let row = top; row < bottom; row++) {
      const yy = y + (row + .5) / density;
      const cuts: number[] = [];
      for (const [i, a] of polygon.entries()) {
        const b = polygon[(i + 1) % polygon.length];
        if ((a[1] > yy) !== (b[1] > yy)) cuts.push(a[0] + (b[0] - a[0]) * (yy - a[1]) / (b[1] - a[1]));
      }
      cuts.sort((a, b) => a - b);
      for (let i = 0; i + 1 < cuts.length; i += 2) {
        const left = Math.max(0, Math.ceil((cuts[i] - x) * density - .5));
        const right = Math.min(width, Math.ceil((cuts[i + 1] - x) * density - .5));
        if (right > left) result.fill(material, row * width + left, row * width + right);
      }
    }
  }
  return result;
}

/** Two-pass chamfer distance, measured in raster samples. Outside the raster is unknown. */
function distance(mask: Uint8Array, width: number, height: number, test: (id: number) => boolean): Float32Array {
  const result = new Float32Array(mask.length).fill(4096);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const i = y * width + x, value = test(mask[i]);
    if (x && test(mask[i - 1]) !== value) result[i] = result[i - 1] = .5;
    if (y && test(mask[i - width]) !== value) result[i] = result[i - width] = .5;
  }
  for (const step of [1, -1]) for (let row = 0; row < height; row++) {
    const y = step === 1 ? row : height - 1 - row;
    for (let col = 0; col < width; col++) {
      const x = step === 1 ? col : width - 1 - col, i = y * width + x;
      if (x - step >= 0 && x - step < width) result[i] = Math.min(result[i], result[i - step] + 1);
      if (y - step >= 0 && y - step < height) {
        const previous = i - step * width;
        result[i] = Math.min(result[i], result[previous] + 1,
          x ? result[previous - 1] + Math.SQRT2 : 4096,
          x < width - 1 ? result[previous + 1] + Math.SQRT2 : 4096);
      }
    }
  }
  return result;
}

export function waterField(sheet: RegionalSheet, profile: ReturnType<typeof terrainProfile>): Uint8Array {
  const [width, height] = sheet.size;
  const mask = rasterMaterials(sheet, profile, { width, height, x: 0, y: 0, density: 1 });
  const shore = distance(mask, width, height, wet);
  const falls = distance(mask, width, height, id => id === 6);
  // Relative optical depth at eight cells from the shore, in materials[] order.
  const depths = [92, 20, 44, 64, 36, 112, 0];
  const out = new Uint8Array(mask.length * 3);
  for (let i = 0; i < mask.length; i++) {
    const id = mask[i], offset = 3 * i;
    if (!wet(id)) {
      // B > R marks only the first dry bank cell. Exclude ice, rock and relief.
      if (shore[i] === .5 && (id === 7 || id === 8 || id === 14 || id >= 16)) out[offset + 2] = 64;
      continue;
    }
    // R erodes motion away from the baked shore. B copies R outside open sea.
    out[offset] = Math.round(255 * Math.min(1, Math.max(0, (shore[i] - .5) / 1.5)));
    if (id !== 0 && id !== 5) out[offset + 2] = out[offset];
    // The eroded waterfall lip separates the reserved G=255 core from depth.
    out[offset + 1] = id === 6 && falls[i] > .5 ? 255
      : Math.round(depths[id] * Math.min(1, Math.max(0, (shore[i] - 1.5) / 6.5)));
  }
  return out;
}

export function semanticField(sheet: RegionalSheet, profile: ReturnType<typeof terrainProfile>, patch: { x: number; y: number; size: number; density: number } = newBarkField): Uint8Array {
  const { x, y, size, density } = patch;
  // 24-cell halo supplies continuous distances up to the quantization limit.
  const halo = 24 * density, side = size * density, extent = side + halo * 2;
  const mask = rasterMaterials(sheet, profile, { width: extent, height: extent,
    x: x - halo / density, y: y - halo / density, density });
  const shore = distance(mask, extent, extent, wet);
  const woods = distance(mask, extent, extent, id => id === 8);
  const relief = distance(mask, extent, extent, id => id >= 9 && id <= 13);
  const out = new Uint8Array(side * side * 4);
  for (let row = 0; row < side; row++) for (let col = 0; col < side; col++) {
    const i = (row + halo) * extent + col + halo, p = (row * side + col) * 4, id = mask[i];
    out[p] = id;
    out[p + 1] = Math.round(255 * Math.sqrt(Math.min(1, shore[i] / (24 * density))));
    out[p + 2] = id >= 9 && id <= 13 ? Math.round(255 * Math.min(1, relief[i] / (12 * density))) : 0;
    out[p + 3] = id === 8 ? Math.round(255 * Math.min(1, woods[i] / (3 * density))) : 0;
  }
  return out;
}

export async function writeTerrainFields(assets: string): Promise<void> {
  const { worldSheets, terrainStyle } = JSON.parse(await readFile(join(assets, 'renderer.json'), 'utf8')) as {
    worldSheets: { id: string; sheet: RegionalSheet; pyramid?: unknown }[]; terrainStyle: TerrainStyle;
  };
  for (const { id, sheet } of worldSheets) {
    const profile = terrainProfile(terrainStyle, 'sheet:' + id);
    await writeFile(join(assets, `field-${id}-water.gz`), gzipSync(waterField(sheet, profile), { level: 9 }));
    if (id === 'hgss') await writeFile(join(assets, 'field-hgss-new-bark.gz'), gzipSync(semanticField(sheet, profile), { level: 9 }));
  }
}
