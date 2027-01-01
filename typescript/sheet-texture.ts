import type { TerrainEffectSheet } from './terrain-effects.js';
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

export function isSupportedPyramid(spec: Pyramid | undefined): spec is Pyramid {
  return Boolean(
    spec
    && spec.version === 1
    && Number.isInteger(spec.tile) && spec.tile > 0
    && Number.isInteger(spec.pad) && spec.pad >= 0
    && Array.isArray(spec.levels) && spec.levels.length >= 2
    && spec.levels[0] === 1
    && spec.levels.every((n, i) => Number.isInteger(n) && n > 0 && (i === 0 || n === spec.levels[i - 1] * 2)),
  );
}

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
const maxConcurrent = 4;
const bytes = (image: ImageBitmap) => image.width * image.height * 4;

type PoolEntry = { owner: SheetTexture; key: string; bytes: number };
// Shared decoded-bitmap LRU budget and global request concurrency across all regional sheets.
const sharedPool = new Map<string, PoolEntry>();
const waitingSheets = new Set<SheetTexture>();
let sharedUsed = 0;
let globalPending = 0;
let wakeScheduled = false;
let nextPoolId = 1;

function wakeWaitingSheets(): void {
  if (wakeScheduled || globalPending >= maxConcurrent || !waitingSheets.size) return;
  wakeScheduled = true;
  queueMicrotask(() => {
    wakeScheduled = false;
    if (globalPending >= maxConcurrent || !waitingSheets.size) return;
    const queued = [...waitingSheets];
    waitingSheets.clear();
    for (const sheet of queued) sheet.wake();
  });
}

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

function pinnedBytesOutside(owner: SheetTexture): number {
  let total = 0;
  for (const entry of sharedPool.values()) {
    if (entry.owner !== owner && entry.owner.isPinned(entry.key)) total += entry.bytes;
  }
  return total;
}

function evictColdFor(size: number): boolean {
  while (sharedUsed + size > limit) {
    let candidate: PoolEntry | undefined;
    for (const entry of sharedPool.values()) {
      if (!entry.owner.isPinned(entry.key)) {
        candidate = entry;
        break;
      }
    }
    if (!candidate) return false;
    candidate.owner.evictKey(candidate.key);
  }
  return true;
}

export interface TileSink {
  setSheet?(sheet: TerrainEffectSheet): void;
  draw(image: ImageBitmap, sx: number, sy: number, sw: number, sh: number,
    dx: number, dy: number, dw: number, dh: number): void;
}

function drawClamped(
  ctx: CanvasRenderingContext2D,
  img: ImageBitmap,
  sx: number, sy: number, sw: number, sh: number,
  dx: number, dy: number, dw: number, dh: number, sink?: TileSink,
): void {
  const iw = img.width, ih = img.height;
  let s0x = sx, s0y = sy, s1x = sx + sw, s1y = sy + sh;
  let d0x = dx, d0y = dy, d1x = dx + dw, d1y = dy + dh;
  if (s1x <= 0 || s1y <= 0 || s0x >= iw || s0y >= ih || sw <= 0 || sh <= 0) return;
  if (s0x < 0) { d0x += (-s0x / sw) * dw; s0x = 0; }
  if (s0y < 0) { d0y += (-s0y / sh) * dh; s0y = 0; }
  if (s1x > iw) { d1x -= ((s1x - iw) / sw) * dw; s1x = iw; }
  if (s1y > ih) { d1y -= ((s1y - ih) / sh) * dh; s1y = ih; }
  const nw = s1x - s0x, nh = s1y - s0y, ndw = d1x - d0x, ndh = d1y - d0y;
  if (nw <= 0 || nh <= 0 || ndw <= 0 || ndh <= 0) return;
  if (sink) sink.draw(img, s0x, s0y, nw, nh, d0x, d0y, ndw, ndh);
  else ctx.drawImage(img, s0x, s0y, nw, nh, d0x, d0y, ndw, ndh);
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
  private readonly pinned = new Set<string>();
  private used = 0;
  private archive?: Promise<import('./terrain-archive.js').TileArchive>;
  private useArchive: boolean;
  private readonly tile: number;
  private readonly pad: number;
  private readonly levels: number[];
  private readonly closeup?: CloseupCoverage;
  private closeupReady = false;
  private closeupLevel = 8;

  get pendingCount(): number { return this.pending.size; }

  diagnostics() {
    const texture = this;
    return {
      get cache(): ReadonlyMap<string, ImageBitmap> { return new Map(texture.cache); },
      get used(): number { return texture.used; },
      get failed(): ReadonlySet<string> { return new Set(texture.failed); },
      get pending(): ReadonlyMap<string, AbortSignal> {
        return new Map([...texture.pending].map(([key, request]) => [key, request.signal]));
      },
    };
  }

  constructor(base: URL, size: Point, spec: Pyramid, redraw: (overview: boolean) => void, enableCloseup = false, useArchive = false) {
    this.useArchive = useArchive;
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

  isPinned(key: string): boolean {
    return this.pinned.has(key);
  }

  evictKey(key: string): void {
    const bitmap = this.cache.get(key);
    if (!bitmap) return;
    this.used -= bytes(bitmap);
    this.cache.delete(key);
    removeFromPool(this.poolKey(key));
    bitmap.close();
  }

  private startPending(key: string, controller: AbortController): void {
    this.pending.set(key, controller);
    globalPending++;
  }

  private finishPending(key: string): void {
    if (this.pending.delete(key)) {
      globalPending = Math.max(0, globalPending - 1);
      wakeWaitingSheets();
    }
  }

  wake(): void {
    this.redraw(false);
  }

  private async load(key: string, width: number, height: number, controller: AbortController) {
    const { signal } = controller;
    try {
      const requestSignal = key.startsWith('closeup/')
        ? AbortSignal.any([signal, AbortSignal.timeout(closeupTimeout)]) : signal;
      let image: ImageBitmap | undefined;
      if (this.useArchive && key !== 'preview.webp' && !key.startsWith('1/')) {
        try {
          this.archive ??= import('./terrain-archive.js').then(m => new m.TileArchive(this.base,this.size,this.tile));
          image = await (await this.archive).decode(key,requestSignal,width,height);
        } catch {
          if (requestSignal.aborted) throw requestSignal.reason;
          // A host may ignore Range, omit ETag, or serve a stale archive.
          // Disable only this sheet and retry the original tile immediately.
          this.useArchive = false;
          this.archive = undefined;
        }
      }
      if (!image) {
        requestSignal.throwIfAborted();
        const response = await fetch(new URL(key, this.base), { signal: requestSignal });
        if (!response.ok) throw new Error('Missing terrain');
        image = await createImageBitmap(await response.blob(), { premultiplyAlpha: 'premultiply' });
      }
      if (requestSignal.aborted || image.width !== width || image.height !== height) {
        image.close();
        throw new Error('Invalid terrain');
      }
      const size = bytes(image);
      this.evictKey(key);
      if (!evictColdFor(size)) {
        // Protect active tiles of other visible sheets from thrashing; stay on parent fallback.
        image.close();
        return;
      }
      this.cache.set(key, image);
      this.used += size;
      sharedPool.set(this.poolKey(key), { owner: this, key, bytes: size });
      sharedUsed += size;
    } catch {
      if (!signal.aborted) this.failed.add(key);
    } finally {
      if (!signal.aborted) {
        this.finishPending(key);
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
    } else if (request && !this.failed.has(key) && !this.pending.has(key)) {
      if (globalPending < maxConcurrent) {
        const controller = new AbortController();
        this.startPending(key, controller);
        void this.load(key, w, h, controller);
      } else {
        waitingSheets.add(this);
      }
    }
    return image;
  }

  private requestManifest() {
    if (this.closeupReady || !this.closeup || this.pending.has(manifestKey) || this.failed.has(manifestKey)) return;
    if (globalPending >= maxConcurrent) {
      waitingSheets.add(this);
      return;
    }
    const controller = new AbortController();
    this.startPending(manifestKey, controller);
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
          this.finishPending(manifestKey);
          this.redraw(false);
        }
      }
    })();
  }

  pause(visible = new Set<string>()) {
    for (const [key, controller] of this.pending) if (!visible.has(key)) {
      controller.abort();
      this.finishPending(key);
    }
    if (!visible.size) this.pinned.clear();
  }

  close() {
    waitingSheets.delete(this);
    this.pause();
    this.pinned.clear();
    for (const key of [...this.cache.keys()]) this.evictKey(key);
    this.failed.clear();
    this.used = 0;
    this.closeupReady = false;
    this.closeupLevel = 8;
  }

  // The regional painter has already applied the camera, device scale and 16 px cell transform.
  paint(ctx: CanvasRenderingContext2D, cell: number, detail: boolean, overview = false, sink?: TileSink): boolean {
    const [w, h] = this.size;
    const { a, d, e, f } = ctx.getTransform();
    const width = w * cell, height = h * cell;
    const drawBase = (image: ImageBitmap) => {
      if (sink) sink.draw(image, 0, 0, image.width, image.height, e, f, width * a, height * d);
      else ctx.drawImage(image, 0, 0, width, height);
    };
    // Only the primary canvas (detail = true) owns active-tile pinning; minimap/overview passes must not unpin it.
    if (detail) this.pinned.clear();
    this.pinned.add('preview.webp');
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
    if (needsBase) this.pinned.add(base);
    const low = detail ? this.get(base, w, h, needsBase) : undefined;
    if (!low || density <= 1.05) {
      drawBase(low ?? preview);
      if (detail) { this.closeupLevel = 8; this.pause(new Set(needsBase ? ['preview.webp', base] : ['preview.webp'])); }
      return true;
    }
    const { tile, pad } = this;
    const tileBytes = (tile + 2 * pad) * (tile + 2 * pad) * 4;
    const baseBytes = w * h * 4 + (w * 5 / 16) * (h * 5 / 16) * 4;
    // Respect active tiles pinned by other simultaneously visible sheets before choosing LOD.
    const availableTiles = Math.max(
      0,
      Math.min(30, Math.floor((limit - pinnedBytesOutside(this) - baseBytes) / tileBytes)),
    );
    const keys = new Set<string>(['preview.webp', base]);
    const bounds = (level: number) => {
      const step = tile * density / level;
      const left = Math.max(0, Math.floor(-e / step)), top = Math.max(0, Math.floor(-f / step));
      // Partial edge tiles still decode into full padded bitmaps.
      const right = Math.min(Math.ceil(w * level / tile), Math.ceil((ctx.canvas.width - e) / step));
      const bottom = Math.min(Math.ceil(h * level / tile), Math.ceil((ctx.canvas.height - f) / step));
      return { left, top, right, bottom, count: (right - left) * (bottom - top) };
    };
    let level = this.levels.find(n => n >= density * .94 && n >= 2) ?? this.levels.at(-1)!;
    if (overview) level = Math.min(level, 2);
    // A single viewport must fit within both the working-set cap and the shared global budget.
    while (level > 1 && bounds(level).count > availableTiles) level /= 2;
    if (level === 1) {
      this.closeupLevel = 8;
      this.pause(keys);
      drawBase(low);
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
    // Parents and children share the available working-set and global memory caps.
    while (target > level && demand.size > availableTiles) {
      target /= 2;
      ({ demand, pieces } = plan(target));
    }
    for (const key of demand.keys()) {
      keys.add(key);
      this.pinned.add(key);
    }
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
          const sourceKey = tileKey(source, tile);
          image = this.get(sourceKey, tile + 2 * pad, tile + 2 * pad, false);
          if (image) {
            this.pinned.add(sourceKey);
            break;
          }
        }
        source = { level: source.level / 2, col: Math.floor(source.col / 2), row: Math.floor(source.row / 2) };
      }
      const l = Math.round(e + x * scale), t = Math.round(f + y * scale);
      const r = Math.round(e + (x + tile) * scale), b = Math.round(f + (y + tile) * scale);
      const dw = r - l, dh = b - t;
      if (dw <= 0 || dh <= 0) continue;
      // Crop directly in source coordinates and clamp to bitmap bounds so unpadded
      // fallback tiles never pass negative/overflow source rects during zoom.
      if (image) {
        const sourceScale = density / source.level;
        const sx = (l - e) / sourceScale - source.col * tile + pad;
        const sy = (t - f) / sourceScale - source.row * tile + pad;
        drawClamped(ctx, image, sx, sy, dw / sourceScale, dh / sourceScale, l, t, dw, dh, sink);
      } else {
        const sx = (l - e) / density;
        const sy = (t - f) / density;
        drawClamped(ctx, low, sx, sy, dw / density, dh / density, l, t, dw, dh, sink);
      }
    }
    ctx.restore();
    if (count > this.pending.size && [...demand.keys()].some(key => !this.cache.has(key) && !this.failed.has(key))) this.redraw(false);
    return true;
  }
}
