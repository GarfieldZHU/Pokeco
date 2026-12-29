import type { Point } from './atlas-types.js';
import type { TimePeriod } from './time-of-day.js';

export const atmosphere = {
  morning: { multiply: '#bfd5ea', alpha: .25, wash: '#ffe1b7', horizon: .11 },
  dusk: { multiply: '#b18a9d', alpha: .46, wash: '#f8b576', horizon: .15 },
  night: { multiply: '#3f5291', alpha: .83, wash: '#718cda', horizon: .13 },
} as const;

export function paintAtmosphere(ctx: CanvasRenderingContext2D, period: TimePeriod, [width, height]: Point): void {
  if (period === 'day') return;
  const grade = atmosphere[period];
  ctx.save();
  ctx.globalCompositeOperation = 'multiply';
  ctx.globalAlpha = grade.alpha;
  ctx.fillStyle = grade.multiply;
  ctx.fillRect(0, 0, width, height);
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha = grade.horizon;
  const sky = ctx.createLinearGradient(width, 0, 0, height);
  sky.addColorStop(0, grade.wash);
  sky.addColorStop(1, 'transparent');
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, width, height);
  ctx.restore();
}

/** A static moonlit open-water reflection, clipped to the atlas coastline. */
export function paintMoonlight(ctx: CanvasRenderingContext2D, water: Path2D, [width, height]: Point,
  origin: Point, zoom: number, strength: number): void {
  ctx.save();
  ctx.translate(...origin);
  ctx.scale(zoom, zoom);
  ctx.clip(water, 'evenodd');
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha *= strength;
  const x = width * .47;
  const y = height * .29;
  const radius = width * .32;
  const light = ctx.createRadialGradient(x, y, 0, x, y, radius);
  light.addColorStop(0, '#b7d7ff45');
  light.addColorStop(.43, '#739bd725');
  light.addColorStop(1, '#739bd700');
  ctx.fillStyle = light;
  ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}

type LightKind = 'warm' | 'lighthouse' | 'portal';
const colors: Record<LightKind, string> = { warm: '255,202,119', lighthouse: '255,237,189', portal: '161,210,255' };
const sprites = new Map<LightKind, HTMLCanvasElement>();

function halo(kind: LightKind): HTMLCanvasElement {
  const cached = sprites.get(kind);
  if (cached) return cached;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 64;
  const ctx = canvas.getContext('2d')!;
  const rgb = colors[kind];
  const gradient = ctx.createRadialGradient(32, 32, 0, 32, 32, 32);
  gradient.addColorStop(0, `rgba(${rgb},.9)`);
  gradient.addColorStop(.22, `rgba(${rgb},.5)`);
  gradient.addColorStop(.52, `rgba(${rgb},.14)`);
  gradient.addColorStop(1, `rgba(${rgb},0)`);
  ctx.fillStyle = gradient;
  ctx.fillRect(0, 0, 64, 64);
  sprites.set(kind, canvas);
  return canvas;
}

export function lightStrength(period: TimePeriod): number {
  return period === 'night' ? 1 : period === 'dusk' ? .56 : 0;
}

/** Regional lights are drawn using a small procedural stamp, in screen pixels. */
export function paintBeacon(ctx: CanvasRenderingContext2D, point: Point, radius: number, opacity: number, kind: LightKind = 'warm'): void {
  if (opacity <= 0 || radius <= 0) return;
  ctx.save();
  ctx.globalCompositeOperation = 'screen';
  ctx.globalAlpha *= opacity;
  const [x, y] = point;
  const sprite = halo(kind);
  if (kind === 'lighthouse') {
    ctx.globalAlpha *= .48;
    ctx.drawImage(sprite, x - radius * .55, y - radius, radius * 1.1, radius * 3);
    ctx.globalAlpha /= .48;
  }
  ctx.drawImage(sprite, x - radius, y - radius, radius * 2, radius * 2);
  ctx.restore();
}
