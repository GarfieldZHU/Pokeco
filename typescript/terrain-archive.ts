import { PMTiles } from 'pmtiles';
import { TerrainRangeSource } from './terrain-range-source.js';
import type { Point } from './map-gestures.js';

// One reader per immutable sheet. The normal LRU owns all decoded pixels.
export class TileArchive {
  private readonly reader: PMTiles;
  private readonly offset: number;
  private readonly tile: number;
  constructor(base: URL, size: Point, tile: number) {
    this.reader = new PMTiles(new TerrainRangeSource(new URL('tiles.pmtiles',base).href));
    this.offset = Math.ceil(Math.log2(Math.max(...size)/tile));
    this.tile = tile;
  }

  async decode(key: string, signal: AbortSignal, width: number, height: number) {
    signal.throwIfAborted();
    const match = /^(?:closeup\/)?(2|4|8|16|32)\/(\d+)-(\d+)\.webp$/.exec(key);
    if (!match) return;
    const result = await this.reader.getZxy(this.offset+Math.log2(Number(match[1])),
      Number(match[2])/this.tile, Number(match[3])/this.tile, signal);
    signal.throwIfAborted();
    if (!result) return;
    const bitmap = await createImageBitmap(new Blob([result.data],{type:'image/webp'}),{premultiplyAlpha:'premultiply'});
    if (bitmap.width === width && bitmap.height === height) return bitmap;
    bitmap.close();
    throw Error('Incorrect archived tile dimensions');
  }
}
