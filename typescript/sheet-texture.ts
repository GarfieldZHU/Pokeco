import type { Point } from './map-gestures.js';

export interface Pyramid {
  version: number;
  tile: number;
  pad: number;
  levels: number[];
}

const limit = 40 * 1024 * 1024;
const bytes = (image: ImageBitmap) => image.width * image.height * 4;

// One cache per release and sheet, shared by world, regional and registered detail views.
export class SheetTexture {
  private readonly base: URL;
  private readonly size: Point;
  private readonly redraw: (overview: boolean) => void;
  private readonly pending = new Map<string, AbortController>();
  private readonly failed = new Set<string>();
  private readonly cache = new Map<string, ImageBitmap>();
  private used = 0;
  private readonly tile: number;
  private readonly pad: number;
  private readonly levels: number[];

  constructor(base: URL, size: Point, spec: Pyramid, redraw: (overview: boolean) => void) {
    this.base = base;
    this.size = size;
    this.redraw = redraw;
    this.tile = spec.tile;
    this.pad = spec.pad;
    this.levels = spec.levels;
  }

  private async load(key: string, width: number, height: number, controller: AbortController) {
    const { signal } = controller;
    try {
      const response = await fetch(new URL(key, this.base), { signal });
      if (!response.ok) throw new Error('Missing terrain');
      const image = await createImageBitmap(await response.blob());
      if (signal.aborted || image.width !== width || image.height !== height) {
        image.close();
        throw new Error('Invalid terrain');
      }
      while (this.used + bytes(image) > limit && this.cache.size) {
        const [old, bitmap] = this.cache.entries().next().value!;
        this.used -= bytes(bitmap);
        this.cache.delete(old);
        bitmap.close();
      }
      this.cache.set(key, image);
      this.used += bytes(image);
    } catch {
      if (!signal.aborted) this.failed.add(key);
    } finally {
      if (!signal.aborted) {
        this.pending.delete(key);
        this.redraw(key === 'preview.webp');
      }
    }
  }

  private get(key: string, w: number, h: number, request = true) {
    const image = this.cache.get(key);
    if (image) {
      this.cache.delete(key);
      this.cache.set(key, image);
    } else if (request && this.pending.size < 4 && !this.failed.has(key) && !this.pending.has(key)) {
      const controller = new AbortController();
      this.pending.set(key, controller);
      void this.load(key, w, h, controller);
    }
    return image;
  }

  pause(visible = new Set<string>()) {
    for (const [key, controller] of this.pending) if (!visible.has(key)) {
      controller.abort();
      this.pending.delete(key);
    }
  }

  close() {
    this.pause();
    for (const bitmap of this.cache.values()) bitmap.close();
    this.cache.clear();
    this.failed.clear();
    this.used = 0;
  }

  // The regional painter has already applied the camera, device scale and 16 px cell transform.
  paint(ctx: CanvasRenderingContext2D, cell: number, detail: boolean): boolean {
    const [w, h] = this.size;
    const { a, d, e, f } = ctx.getTransform();
    const width = w * cell, height = h * cell;
    const preview = this.get('preview.webp', w * 5 / 16, h * 5 / 16);
    if (!preview) return false;
    const base = '1/0-0.webp';
    const density = a * cell;
    const low = detail && density > .29 ? this.get(base, w, h) : undefined;
    if (!low || density <= 1.05) {
      ctx.drawImage(low ?? preview, 0, 0, width, height);
      if (detail) this.pause(new Set([base]));
      return true;
    }
    const { tile, pad } = this;
    const keys = new Set<string>();
    const bounds = (level: number) => {
      const step = tile * density / level;
      const left = Math.max(0, Math.floor(-e / step)), top = Math.max(0, Math.floor(-f / step));
      const right = Math.min(w * level / tile, Math.ceil((ctx.canvas.width - e) / step));
      const bottom = Math.min(h * level / tile, Math.ceil((ctx.canvas.height - f) / step));
      return { left, top, right, bottom, count: (right - left) * (bottom - top) };
    };
    let level = this.levels.find(n => n >= density * .94 && n >= 2) ?? this.levels.at(-1)!;
    // A single viewport must always fit, even on large high-density displays.
    while (level > 1 && bounds(level).count > 30) level /= 2;
    if (level === 1) {
      this.pause();
      ctx.drawImage(low, 0, 0, width, height);
      return true;
    }
    const { left, top, right, bottom } = bounds(level);
    const scale = density / level;
    ctx.save();
    ctx.resetTransform();
    for (let row = top; row < bottom; row++) for (let col = left; col < right; col++) {
      const x = col * tile, y = row * tile;
      const key = level + '/' + x + '-' + y + '.webp';
      keys.add(key);
      let image = this.get(key, tile + 2 * pad, tile + 2 * pad);
      let sourceScale = scale, sx = x, sy = y;
      // Zooming in can reuse a resident parent without queuing off-screen work.
      for (let parent = level / 2; !image && parent >= 2; parent /= 2) {
        sourceScale *= 2;
        sx = Math.floor(sx / (tile * 2)) * tile;
        sy = Math.floor(sy / (tile * 2)) * tile;
        image = this.get(parent + '/' + sx + '-' + sy + '.webp', tile + 2 * pad, tile + 2 * pad, false);
      }
      const l = Math.round(e + x * scale), t = Math.round(f + y * scale);
      ctx.save();
      ctx.beginPath();
      ctx.rect(l, t, Math.round(e + (x + tile) * scale) - l, Math.round(f + (y + tile) * scale) - t);
      ctx.clip();
      // Draw each translucent coastal pixel exactly once, including during partial loads.
      if (image) ctx.drawImage(image, e + (sx - pad) * sourceScale, f + (sy - pad) * sourceScale,
        image.width * sourceScale, image.height * sourceScale);
      else ctx.drawImage(low, e, f, width * a, height * d);
      ctx.restore();
    }
    ctx.restore();
    const count = this.pending.size;
    this.pause(keys);
    if (count !== this.pending.size) this.redraw(false);
    return true;
  }
}
