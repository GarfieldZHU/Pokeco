import type { Point } from './map-gestures.js';

export interface Pyramid {
  version: number;
  tile: number;
  pad: number;
  levels: number[];
  closeup?: CloseupCoverage;
}

export interface CloseupPatch { x: number; y: number; size: number }
export interface CloseupCoverage { hash: string; patches: CloseupPatch[] }

// Shared by the release builder and the optional runtime manifest reader.
export function closeupCoverage(value: unknown, size: Point, hash: string): CloseupCoverage | undefined {
  if (!value || typeof value !== 'object') return;
  const manifest = value as { version?: number; hash?: string; tile?: number; pad?: number; levels?: number[]; patches?: CloseupPatch[] };
  if (manifest.version !== 1 || manifest.hash !== hash || manifest.tile !== 512 || manifest.pad !== 16 ||
      JSON.stringify(manifest.levels) !== '[16,32]' || !Array.isArray(manifest.patches) || !manifest.patches.length) return;
  const patches: CloseupPatch[] = [];
  for (const patch of manifest.patches) {
    if (!patch || ![patch.x, patch.y, patch.size].every(n => Number.isSafeInteger(n) && n % 32 === 0) ||
        patch.x < 0 || patch.y < 0 || patch.size <= 0 || patch.x + patch.size > size[0] ||
        patch.y + patch.size > size[1] || patches.some(p => p.x < patch.x + patch.size &&
          patch.x < p.x + p.size && p.y < patch.y + patch.size && patch.y < p.y + p.size)) return;
    patches.push({ x: patch.x, y: patch.y, size: patch.size });
  }
  return { hash, patches };
}

type Tile = { level: number; col: number; row: number };
const manifestKey = 'closeup/manifest.json';
const closeupTimeout = 8_000;
const tileKey = ({ level, col, row }: Tile, tile: number) =>
  (level > 8 ? 'closeup/' : '') + level + '/' + col * tile + '-' + row * tile + '.webp';

const limit = 40 * 1024 * 1024;
const bytes = (image: ImageBitmap) => image.width * image.height * 4;

type PoolEntry = { owner: SheetTexture; key: string; bytes: number };
// Shared decoded-bitmap LRU budget across all regional sheets so multi-region maps stay bounded.
const sharedPool = new Map<string, PoolEntry>();
let sharedUsed = 0;
let nextPoolId = 1;

function touchPool(poolKey: string): void {
  const entry = sharedPool.get(poolKey);
  if (!entry) return;
  sharedPool.delete(poolKey);
  sharedPool.set(poolKey, entry);
}

function removeFromPool(poolKey: string): void {
  const entry = sharedPool.get(poolKey);
  if (!entry) return;
  sharedPool.delete(poolKey);
  sharedUsed -= entry.bytes;
}

// One cache per release and sheet, shared by world, regional and registered detail views.
export class SheetTexture {
  private readonly poolId = nextPoolId++;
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
  private readonly closeup?: CloseupCoverage;
  private closeupReady = false;
  private closeupLevel = 8;

  constructor(base: URL, size: Point, spec: Pyramid, redraw: (overview: boolean) => void, enableCloseup = false) {
    this.base = base;
    this.size = size;
    this.redraw = redraw;
    this.tile = spec.tile;
    this.pad = spec.pad;
    this.levels = spec.levels;
    this.closeup = enableCloseup ? spec.closeup : undefined;
  }

  private poolKey(key: string): string {
    return `${this.poolId}:${key}`;
  }

  private evictKey(key: string): void {
    const bitmap = this.cache.get(key);
    if (!bitmap) return;
    this.used -= bytes(bitmap);
    this.cache.delete(key);
    removeFromPool(this.poolKey(key));
    bitmap.close();
  }

  private async load(key: string, width: number, height: number, controller: AbortController) {
    const { signal } = controller;
    try {
      const requestSignal = key.startsWith('closeup/')
        ? AbortSignal.any([signal, AbortSignal.timeout(closeupTimeout)]) : signal;
      const response = await fetch(new URL(key, this.base), { signal: requestSignal });
      if (!response.ok) throw new Error('Missing terrain');
      const image = await createImageBitmap(await response.blob());
      if (requestSignal.aborted || image.width !== width || image.height !== height) {
        image.close();
        throw new Error('Invalid terrain');
      }
      const size = bytes(image);
      while (sharedUsed + size > limit && sharedPool.size) {
        const oldest = sharedPool.values().next().value!;
        oldest.owner.evictKey(oldest.key);
      }
      this.evictKey(key);
      this.cache.set(key, image);
      this.used += size;
      sharedPool.set(this.poolKey(key), { owner: this, key, bytes: size });
      sharedUsed += size;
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
      touchPool(this.poolKey(key));
    } else if (request && this.pending.size < 4 && !this.failed.has(key) && !this.pending.has(key)) {
      const controller = new AbortController();
      this.pending.set(key, controller);
      void this.load(key, w, h, controller);
    }
    return image;
  }

  private requestManifest() {
    if (this.closeupReady || !this.closeup || this.pending.has(manifestKey) ||
        this.failed.has(manifestKey) || this.pending.size >= 4) return;
    const controller = new AbortController();
    this.pending.set(manifestKey, controller);
    void (async () => {
      try {
        const signal = AbortSignal.any([controller.signal, AbortSignal.timeout(closeupTimeout)]);
        const response = await fetch(new URL(manifestKey, this.base), { signal });
        if (!response.ok) throw new Error('Missing close-up coverage');
        const coverage = closeupCoverage(await response.json(), this.size, this.closeup!.hash);
        if (signal.aborted || !coverage || JSON.stringify(coverage.patches) !== JSON.stringify(this.closeup!.patches)) {
          throw new Error('Invalid close-up coverage');
        }
        if (!controller.signal.aborted) this.closeupReady = true;
      } catch {
        if (!controller.signal.aborted) this.failed.add(manifestKey);
      } finally {
        if (!controller.signal.aborted) {
          this.pending.delete(manifestKey);
          this.redraw(false);
        }
      }
    })();
  }

  pause(visible = new Set<string>()) {
    for (const [key, controller] of this.pending) if (!visible.has(key)) {
      controller.abort();
      this.pending.delete(key);
    }
  }

  close() {
    this.pause();
    for (const key of [...this.cache.keys()]) this.evictKey(key);
    this.failed.clear();
    this.used = 0;
    this.closeupReady = false;
    this.closeupLevel = 8;
  }

  // The regional painter has already applied the camera, device scale and 16 px cell transform.
  paint(ctx: CanvasRenderingContext2D, cell: number, detail: boolean, overview = false): boolean {
    const [w, h] = this.size;
    const { a, d, e, f } = ctx.getTransform();
    const width = w * cell, height = h * cell;
    const preview = this.get('preview.webp', w * 5 / 16, h * 5 / 16);
    if (!preview) {
      if (overview) this.pause(new Set(['preview.webp']));
      return false;
    }
    const base = '1/0-0.webp';
    const density = a * cell;
    // A small world preview remains sufficient for ordinary mobile and non-Retina
    // entry. Upgrade wide/Retina overview views to the existing 1px/cell source.
    const needsBase = detail && density > (overview ? .40 : .29);
    const low = detail ? this.get(base, w, h, needsBase) : undefined;
    if (!low || density <= 1.05) {
      ctx.drawImage(low ?? preview, 0, 0, width, height);
      if (detail) { this.closeupLevel = 8; this.pause(new Set(needsBase ? [base] : [])); }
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
    if (overview) level = Math.min(level, 2);
    // A single viewport must always fit, even on large high-density displays.
    while (level > 1 && bounds(level).count > 30) level /= 2;
    if (level === 1) {
      this.closeupLevel = 8;
      this.pause();
      ctx.drawImage(low, 0, 0, width, height);
      return true;
    }
    const { left, top, right, bottom } = bounds(level);
    // Optional native tiles are requested only for high-density primary-canvas
    // views that intersect a declared patch. Separate thresholds avoid churn.
    const screenLeft = -e / density, screenTop = -f / density;
    const screenRight = (ctx.canvas.width - e) / density, screenBottom = (ctx.canvas.height - f) / density;
    const centerX = (screenLeft + screenRight) * 0.5, centerY = (screenTop + screenBottom) * 0.5;
    const intersects = (x: number, y: number, size: number) =>
      x < screenRight && x + size > screenLeft && y < screenBottom && y + size > screenTop;
    const near = detail && level === 8 && this.closeup?.patches.some(p => intersects(p.x, p.y, p.size));
    if (!near || density < 7.5) this.closeupLevel = 8;
    else if (density >= 18) this.closeupLevel = 32;
    else if (this.closeupLevel === 32 && density >= 15) this.closeupLevel = 32;
    else if (density >= 9 || this.closeupLevel > 8) this.closeupLevel = 16;
    const wantsCloseup = Boolean(near && this.closeupLevel > 8);
    const covered = (cell: Tile) => {
      const side = tile / cell.level, x = cell.col * side, y = cell.row * side;
      return Boolean(this.closeup?.patches.some(p => x >= p.x && y >= p.y &&
        x + side <= p.x + p.size && y + side <= p.y + p.size));
    };
    const plan = (target: number) => {
      const demand = new Map<string, Tile>();
      const pieces: Tile[] = [];
      const visit = (part: Tile) => {
        const side = tile / part.level;
        if (!intersects(part.col * side, part.row * side, side)) return;
        const partKey = tileKey(part, tile);
        if (part.level < target) {
          let needsIntermediate = part.level === level || this.cache.has(partKey);
          for (let dy = 0; dy < 2; dy++) for (let dx = 0; dx < 2; dx++) {
            const child = { level: part.level * 2, col: part.col * 2 + dx, row: part.row * 2 + dy };
            const childSide = side / 2;
            const childVisible = intersects(child.col * childSide, child.row * childSide, childSide);
            const childAvailable = covered(child);
            if (childAvailable) {
              if (childVisible && this.failed.has(tileKey(child, tile))) needsIntermediate = true;
              visit(child);
            } else if (childVisible) {
              needsIntermediate = true;
              pieces.push(child);
            }
          }
          // Skip intermediate 16px fetches when jumping directly to 32px unless needed as fallback.
          if (needsIntermediate) demand.set(partKey, part);
        } else {
          demand.set(partKey, part);
          pieces.push(part);
        }
      };
      for (let row = top; row < bottom; row++) for (let col = left; col < right; col++) visit({ level, col, row });
      return { demand, pieces };
    };
    let target = wantsCloseup && this.closeupReady ? this.closeupLevel : level;
    let { demand, pieces } = plan(target);
    // Parents and children share the original working-set and concurrency caps.
    while (target > level && demand.size > 30) {
      target /= 2;
      ({ demand, pieces } = plan(target));
    }
    for (const key of demand.keys()) keys.add(key);
    if (wantsCloseup) keys.add(manifestKey);
    const count = this.pending.size;
    this.pause(keys);
    if (wantsCloseup) this.requestManifest();
    const distanceSq = (part: Tile) => {
      const side = tile / part.level;
      const dx = (part.col + 0.5) * side - centerX;
      const dy = (part.row + 0.5) * side - centerY;
      return dx * dx + dy * dy;
    };
    // Schedule visible parents before children, prioritizing tiles closest to the viewport center.
    for (const [key] of [...demand.entries()].sort((a, b) => a[1].level - b[1].level || distanceSq(a[1]) - distanceSq(b[1]))) {
      this.get(key, tile + 2 * pad, tile + 2 * pad);
    }

    ctx.save();
    ctx.resetTransform();
    for (const part of pieces) {
      const scale = density / part.level, x = part.col * tile, y = part.row * tile;
      let source = part;
      let image: ImageBitmap | undefined;
      while (source.level >= 2) {
        if (source.level <= 8 || covered(source)) {
          image = this.get(tileKey(source, tile), tile + 2 * pad, tile + 2 * pad, false);
          if (image) break;
        }
        source = { level: source.level / 2, col: Math.floor(source.col / 2), row: Math.floor(source.row / 2) };
      }
      const l = Math.round(e + x * scale), t = Math.round(f + y * scale);
      const r = Math.round(e + (x + tile) * scale), b = Math.round(f + (y + tile) * scale);
      const dw = r - l, dh = b - t;
      if (dw <= 0 || dh <= 0) continue;
      // Crop directly in source coordinates to avoid per-tile path clipping overhead.
      if (image) {
        const sourceScale = density / source.level;
        const sx = (l - e) / sourceScale - source.col * tile + pad;
        const sy = (t - f) / sourceScale - source.row * tile + pad;
        ctx.drawImage(image, sx, sy, dw / sourceScale, dh / sourceScale, l, t, dw, dh);
      } else {
        const sx = (l - e) / density;
        const sy = (t - f) / density;
        ctx.drawImage(low, sx, sy, dw / density, dh / density, l, t, dw, dh);
      }
    }
    ctx.restore();
    if (count > this.pending.size && [...demand.keys()].some(key => !this.cache.has(key) && !this.failed.has(key))) this.redraw(false);
    return true;
  }
}
