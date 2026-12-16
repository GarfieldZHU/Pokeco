import type { Point } from './map-gestures.js';

export const OCEAN_BASE = '#22588a';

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
  ctx.strokeStyle = '#b8efe018';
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
    light.addColorStop(0, '#247da1');
    light.addColorStop(0.47, '#215f94');
    light.addColorStop(1, '#1c4779');
    ctx.fillStyle = light;
    ctx.fillRect(0, 0, width, height);

    const pools = [
      [0.22, 0.49, 0.38, '#14356994'],
      [0.53, 0.74, 0.36, '#103b6ca1'],
      [0.81, 0.31, 0.25, '#39bfb975'],
      [0.71, 0.57, 0.21, '#28aeb674'],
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

    ctx.save();
    ctx.filter = 'blur(6px)';
    ctx.lineJoin = 'round';
    for (const [line, color] of [
      [106, '#47b9cd1d'], [74, '#2dbacc28'], [48, '#38b7ca35'],
      [29, '#4dcac441'], [16, '#6adfc94c'],
    ] as const) {
      ctx.lineWidth = line;
      ctx.strokeStyle = color;
      ctx.stroke(coast);
    }
    ctx.restore();
    swellMarks(ctx, width, height);
  }
  grid(ctx, width, height);
  // Reach a uniform open-sea colour before the camera extends beyond the atlas.
  for (const [x, y] of [[width, 0], [0, height]]) {
    const fade = ctx.createLinearGradient(0, 0, x, y);
    const stop = 58 / (x + y);
    fade.addColorStop(0, OCEAN_BASE);
    fade.addColorStop(stop, OCEAN_BASE + '00');
    fade.addColorStop(1 - stop, OCEAN_BASE + '00');
    fade.addColorStop(1, OCEAN_BASE);
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, height);
  }
}

// Periodic noise on a torus. Both the broad swells and the small glints wrap across edges.
let water: HTMLCanvasElement | undefined;
const patterns = new WeakMap<CanvasRenderingContext2D, CanvasPattern>();
function waterTile() {
  const tile = document.createElement('canvas');
  const n = tile.width = tile.height = 512;
  const ctx = tile.getContext('2d')!;
  const image = ctx.createImageData(n, n);
  const sample = random(73551);
  const field = Float32Array.from({ length: n * n }, () => sample() - .5);
  function noise(x: number, y: number, sx: number, sy: number) {
    const u = Math.floor(x / sx), v = Math.floor(y / sy);
    const dx = x / sx - u, dy = y / sy - v;
    const next = (u + 1) % (n / sx);
    const a = v * n, b = ((v + 1) % (n / sy)) * n;
    return (field[a + u] * (1 - dx) + field[a + next] * dx) * (1 - dy)
      + (field[b + u] * (1 - dx) + field[b + next] * dx) * dy;
  }
  for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const p = 4 * (y * n + x);
    const wash = noise(x, y, 128, 64) * 26 + noise(x, y, 32, 8) * 17;
    const swell = noise(x, y, 16, 2) * 23 + wash + field[p / 4] * 8;
    const glint = noise(x, y, 8, 2) > .425 && wash > -2;
    const light = swell > 0 || glint;
    image.data[p] = light ? 190 : 7;
    image.data[p + 1] = light ? 255 : 42;
    image.data[p + 2] = light ? 239 : 86;
    image.data[p + 3] = glint ? 86 : Math.abs(swell) * 1.6;
  }
  ctx.putImageData(image, 0, 0);
  return tile;
}

export function fillRipples(ctx: CanvasRenderingContext2D, scale: number, x: number, y: number,
  width: number, height: number, opacity: number, path?: Path2D) {
  let pattern = patterns.get(ctx);
  if (!pattern) {
    pattern = ctx.createPattern(water ??= waterTile(), 'repeat') ?? undefined;
    if (!pattern) return;
    patterns.set(ctx, pattern);
  }
  pattern.setTransform({ a: scale, d: scale, e: x, f: y });
  ctx.save();
  ctx.globalAlpha *= opacity;
  ctx.fillStyle = pattern;
  if (path) ctx.fill(path);
  else ctx.fillRect(0, 0, width, height);
  ctx.restore();
}
