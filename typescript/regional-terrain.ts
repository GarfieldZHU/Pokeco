import type { Point } from './map-gestures.js';

type Tile = { size: Point; runs: readonly (readonly [number, number])[] };
type TileEntry =
  | { state: 'loading'; controller: AbortController }
  | { state: 'ready'; image: HTMLCanvasElement }
  | { state: 'failed' };

// Keep the IDs aligned with Rust's Surface discriminants.
const TILES = [
  ['ocean', [47, 92, 113]],
  ['land', [174, 189, 139]],
  ['forest', [119, 148, 110]],
  ['mountain', [164, 152, 123]],
  ['water', [75, 136, 152]],
  ['shallows', [93, 172, 163]],
  ['deep_sea', [35, 65, 105]],
  ['lake', [62, 130, 151]],
  ['lagoon', [93, 161, 176]],
  ['snow', [198, 213, 202]],
  ['volcanic', [162, 129, 104]],
  ['marsh', [145, 170, 139]],
  ['sand', [203, 187, 133]],
  ['foothill', [166, 164, 119]],
  ['cliff', [137, 119, 94]],
  ['city', [182, 181, 137]],
  ['basin', [97, 118, 102]],
  ['waterfall', [104, 203, 212]],
] as const;
export type Surface = typeof TILES[number][0];
export const SURFACE_IDS: readonly Surface[] = TILES.map(([surface]) => surface);
const SURFACE_COLORS = new Map(TILES.map(([surface, rgb]) => [surface, `rgb(${rgb.join(',')})`]));
export const surfaceColor = (surface: Surface): string => SURFACE_COLORS.get(surface)!;
const CACHE_LIMIT = 36;
const CONCURRENCY = 4;
const DETAIL_PIXELS_PER_CELL = 4;

export function visibleTerrainChunks(size: Point, chunkSize: number, origin: Point, viewport: Point, pixels: number): Point[] {
  const span = chunkSize * pixels;
  const firstX = Math.max(0, Math.floor(-origin[0] / span));
  const firstY = Math.max(0, Math.floor(-origin[1] / span));
  const endX = Math.min(Math.ceil(size[0] / chunkSize), Math.ceil((viewport[0] - origin[0]) / span));
  const endY = Math.min(Math.ceil(size[1] / chunkSize), Math.ceil((viewport[1] - origin[1]) / span));
  const found: Point[] = [];
  for (let y = firstY; y < endY; y++) {
    for (let x = firstX; x < endX; x++) found.push([x, y]);
  }
  return found;
}

export function decodeTerrain(tile: Tile, chunkSize: number, expected: Point, origin: Point): Uint8ClampedArray {
  const [width, height] = tile.size;
  if (![width, height].every(dimension => Number.isInteger(dimension) && dimension > 0 && dimension <= chunkSize)
    || width !== expected[0] || height !== expected[1]) throw new Error('Invalid terrain tile size');

  const rgba = new Uint8ClampedArray(width * height * 4);
  let cell = 0;
  for (const [length, texture] of tile.runs) {
    const color = TILES[texture]?.[1];
    if (!Number.isInteger(length) || length < 1 || cell + length > width * height || !color) {
      throw new Error('Invalid terrain run');
    }
    const end = cell + length;
    for (; cell < end; cell++) {
      const x = (cell % width) + origin[0];
      const y = Math.floor(cell / width) + origin[1];
      const variation = (Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663)) & 7;
      const offset = cell * 4;
      rgba[offset] = color[0] - variation;
      rgba[offset + 1] = color[1] - variation;
      rgba[offset + 2] = color[2] - variation;
      rgba[offset + 3] = 255;
    }
  }
  if (cell !== width * height) throw new Error('Incomplete terrain tile');
  return rgba;
}

export class RegionalTerrain {
  private readonly cache = new Map<string, TileEntry>();
  private readonly size: Point;
  private readonly chunkSize: number;
  private readonly base: string;
  private readonly requestDraw: () => void;
  private readonly onError: ((error: unknown) => void) | undefined;

  constructor(size: Point, chunkSize: number, base: string, requestDraw: () => void, onError?: (error: unknown) => void) {
    this.size = size;
    this.chunkSize = chunkSize;
    this.base = base;
    this.requestDraw = requestDraw;
    this.onError = onError;
  }

  close(): void {
    for (const entry of this.cache.values()) this.release(entry);
    this.cache.clear();
  }

  paint(
    ctx: CanvasRenderingContext2D, origin: Point, viewport: Point, zoom: number, cellPixels: number,
  ): void {
    const pixels = zoom * cellPixels;
    if (pixels < DETAIL_PIXELS_PER_CELL) {
      this.cancelObsolete(new Set());
      return;
    }
    const chunkSize = this.chunkSize;
    const keys = visibleTerrainChunks(this.size, chunkSize, origin, viewport, pixels);
    if (keys.length > CACHE_LIMIT) {
      const [width, height] = viewport;
      const span = chunkSize * pixels;
      const distance = ([x, y]: Point) => (
        (origin[0] + (x + 0.5) * span - width / 2) ** 2 + (origin[1] + (y + 0.5) * span - height / 2) ** 2
      );
      keys.sort((a, b) => distance(a) - distance(b));
      keys.length = CACHE_LIMIT;
    }
    const wanted = new Set(keys.map(([x, y]) => `${x}-${y}`));
    this.cancelObsolete(wanted);
    let loading = [...this.cache.values()].filter(entry => entry.state === 'loading').length;
    ctx.imageSmoothingEnabled = false;
    for (const [x, y] of keys) {
      const key = `${x}-${y}`;
      const entry = this.cache.get(key);
      if (entry?.state === 'ready') {
        ctx.drawImage(entry.image, x * chunkSize * cellPixels, y * chunkSize * cellPixels,
          entry.image.width * cellPixels, entry.image.height * cellPixels);
        this.cache.delete(key);
        this.cache.set(key, entry);
      } else if (!entry && loading < CONCURRENCY) {
        loading++;
        void this.load(key, [x * chunkSize, y * chunkSize]);
      }
    }
    for (const [key, entry] of this.cache) {
      if (this.cache.size <= CACHE_LIMIT) break;
      if (!wanted.has(key)) {
        this.release(entry);
        this.cache.delete(key);
      }
    }
  }

  private release(entry: TileEntry): void {
    if (entry.state === 'loading') entry.controller.abort();
    else if (entry.state === 'ready') entry.image.width = entry.image.height = 0;
  }

  private cancelObsolete(wanted: ReadonlySet<string>): void {
    for (const [key, entry] of this.cache) {
      if (wanted.has(key) || entry.state === 'ready') continue;
      this.release(entry);
      this.cache.delete(key);
    }
  }

  private async load(key: string, origin: Point): Promise<void> {
    const controller = new AbortController();
    const entry = { state: 'loading', controller } as const;
    this.cache.set(key, entry);
    try {
      const response = await fetch(`${this.base}${key}.json`, { signal: controller.signal });
      if (!response.ok) throw new Error(`Terrain chunk ${key} unavailable (${response.status})`);
      const tile = await response.json() as Tile;
      if (controller.signal.aborted) return;
      const expected: Point = [
        Math.min(this.chunkSize, this.size[0] - origin[0]),
        Math.min(this.chunkSize, this.size[1] - origin[1]),
      ];
      const rgba = decodeTerrain(tile, this.chunkSize, expected, origin);
      const image = document.createElement('canvas');
      [image.width, image.height] = tile.size;
      const context = image.getContext('2d');
      if (!context) throw new Error('Canvas 2D is unavailable');
      const pixels = context.createImageData(image.width, image.height);
      pixels.data.set(rgba);
      context.putImageData(pixels, 0, 0);
      this.cache.set(key, { state: 'ready', image });
    } catch (error) {
      if (!controller.signal.aborted) {
        this.cache.set(key, { state: 'failed' });
        this.onError?.(error);
      }
    } finally {
      if (!controller.signal.aborted) this.requestDraw();
    }
  }
}
