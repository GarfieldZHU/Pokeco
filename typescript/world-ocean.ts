import { MOTIF_TILE, paintTerrainMotif, terrainTextureResolution } from './terrain-motifs.js';
import type { Point } from './map-gestures.js';

export const OCEAN_BASE = '#1a3d4c';

function random(seed: number): () => number {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function grid(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const path = new Path2D();
  for (let x = 32.5; x < width; x += 96) {
    path.moveTo(x, 18);
    path.lineTo(x, height - 18);
  }
  for (let y = 32.5; y < height; y += 96) {
    path.moveTo(18, y);
    path.lineTo(width - 18, y);
  }
  ctx.strokeStyle = '#8bb3ad26';
  ctx.lineWidth = 1;
  ctx.stroke(path);
}

function swellMarks(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  const sample = random(4687);
  const broad = new Path2D();
  const shadows = new Path2D();
  const fine = new Path2D();
  for (let row = 24; row < height; row += 23) {
    for (let col = 16; col < width; col += 25) {
      const x = col + sample() * 17;
      const y = row + sample() * 16;
      const length = 4 + sample() * 14;
      const rise = 1 + sample() * 1.8;
      if (sample() < 0.27) continue;
      const path = sample() < 0.72 ? fine : broad;
      path.moveTo(x, y);
      path.bezierCurveTo(x + length * .32, y + .4, x + length * .53, y - rise * 1.6, x + length, y - .42);
      if (length > 12) {
        shadows.moveTo(x + 1, y + 1.2);
        shadows.quadraticCurveTo(x + length * .6, y - rise * .33, x + length - .4, y + .6);
      }
      if (length > 13) {
        path.moveTo(x + 4, y + 3.5);
        path.quadraticCurveTo(x + length * 0.6, y + 2, x + length + 2, y + 3.5);
      }
    }
  }
  ctx.lineCap = 'round';
  ctx.strokeStyle = '#102e474b';
  ctx.lineWidth = .8;
  ctx.stroke(shadows);
  ctx.strokeStyle = '#b9dfd322';
  ctx.lineWidth = 0.75;
  ctx.stroke(fine);
  ctx.strokeStyle = '#a2d1c42c';
  ctx.lineWidth = 0.95;
  ctx.stroke(broad);
}

// All bathymetry is decorative and anchored to the existing schematic coast.
export function paintOcean(ctx: CanvasRenderingContext2D, [width, height]: Point, coast: Path2D, textured: boolean): void {
  ctx.fillStyle = OCEAN_BASE;
  ctx.fillRect(0, 0, width, height);
  if (textured) {
    const light = ctx.createLinearGradient(0, 0, width * 0.68, height);
    light.addColorStop(0, '#365e68');
    light.addColorStop(0.47, '#234c5b');
    light.addColorStop(1, '#173b4d');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, width, height);

    const pools = [
      [0.22, 0.49, 0.38, '#122d48b3'],
      [0.53, 0.74, 0.36, '#0e2e43ac'],
      [0.81, 0.31, 0.25, '#32677467'],
      [0.71, 0.57, 0.21, '#265b6c53'],
    ] as const;
    for (const [u, v, radius, color] of pools) {
      const x = width * u;
      const y = height * v;
      const outer = width * radius;
      const shade = ctx.createRadialGradient(x, y, 0, x, y, outer);
      shade.addColorStop(0, color);
      shade.addColorStop(1, '#17384a00');
      ctx.fillStyle = shade;
      ctx.fillRect(x - outer, y - outer, outer * 2, outer * 2);
    }

    ctx.lineJoin = 'round';
    for (const [line, color] of [
      [106, '#63a5a113'], [74, '#66b0ae17'], [48, '#76b9b522'],
      [29, '#8acbc52c'], [16, '#b0e1cd27'],
    ] as const) {
      ctx.lineWidth = line;
      ctx.strokeStyle = color;
      ctx.stroke(coast);
    }
    swellMarks(ctx, width, height);
  }
  grid(ctx, width, height);
}

export function createOceanSwell():
  (ctx: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point, strength: number) => void {
  const tiles = new Map<number, HTMLCanvasElement>();
  const patterns = new WeakMap<CanvasRenderingContext2D, Map<number, CanvasPattern>>();
  return (ctx, [x, y], zoom, [width, height], strength) => {
    if (strength === 0) return;
    const scale = Math.sqrt(zoom / 4) * .95;
    const resolution = terrainTextureResolution(scale * (window.devicePixelRatio || 1));
    let contextPatterns = patterns.get(ctx);
    if (!contextPatterns) patterns.set(ctx, contextPatterns = new Map());
    let pattern = contextPatterns.get(resolution);
    if (!pattern) {
      let tile = tiles.get(resolution);
      if (!tile) {
        tile = document.createElement('canvas');
        tile.width = tile.height = MOTIF_TILE * resolution;
        const style = tile.getContext('2d');
        if (!style) return;
        style.scale(resolution, resolution);
        paintTerrainMotif(style, 'deep', '#82bbb84b');
        tiles.set(resolution, tile);
      }
      pattern = ctx.createPattern(tile, 'repeat') ?? undefined;
      if (!pattern) return;
      contextPatterns.set(resolution, pattern);
    }
    ctx.save();
    const units = scale / resolution;
    pattern.setTransform({ a: units, d: units, e: x, f: y });
    ctx.globalAlpha = Math.min(0.78, (zoom - 2.6) / 2.2) * strength;
    ctx.fillStyle = pattern;
    ctx.fillRect(0, 0, width, height);
    ctx.restore();
  };
}
