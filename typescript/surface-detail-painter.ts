import { CELL_PIXELS, createScenePainter, type TileScene } from './scene.js';
import type { Point } from './atlas-types.js';
import type { SurfacePatch } from './surface-detail.js';
import type { TerrainStyle } from './terrain-appearance.js';

const RASTER_EDGE = 1152;
const CACHE_SIZE = 5;

function maskEdges(ctx: CanvasRenderingContext2D, width: number, height: number): void {
  ctx.globalCompositeOperation = 'destination-in';
  for (const [endX, endY] of [[width, 0], [0, height]]) {
    const fade = ctx.createLinearGradient(0, 0, endX, endY);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(0.07, '#0008');
    fade.addColorStop(0.17, '#000');
    fade.addColorStop(0.83, '#000');
    fade.addColorStop(0.93, '#0008');
    fade.addColorStop(1, 'transparent');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, width, height);
  }
  ctx.globalCompositeOperation = 'source-over';
}

export class SurfacePatchImages {
  private readonly canvases = new Map<string, HTMLCanvasElement>();
  private readonly raw = document.createElement('canvas');
  private layerKey = '';

  constructor(show: (id: string) => boolean, style?: TerrainStyle) {
    this.show = show;
    this.style = style;
  }
  private readonly show: (id: string) => boolean;
  private readonly style?: TerrainStyle;

  clear(): void {
    for (const canvas of this.canvases.values()) canvas.width = 0;
    this.canvases.clear();
    this.raw.width = 0;
    this.raw.height = 0;
  }

  image(patch: SurfacePatch, scene: TileScene): HTMLCanvasElement | undefined {
    const showScene = (id: string) => this.show(id === 'route:land' ? 'route:walk' : id);
    const state = ['terrain', 'terrain:textures', 'routes', 'route:walk', 'route:trail', 'route:bike', 'route:surf', 'route:cave']
      .map(id => Number(this.show(id))).join('');
    if (state !== this.layerKey) {
      this.clear();
      this.layerKey = state;
    }
    const cached = this.canvases.get(patch.sceneId);
    if (cached) {
      this.canvases.delete(patch.sceneId);
      this.canvases.set(patch.sceneId, cached);
      return cached;
    }
    const localScale = Math.min(1, RASTER_EDGE / (Math.max(...scene.size) * CELL_PIXELS));
    const [sourceWidth, sourceHeight] = scene.size.map(cells => Math.ceil(cells * CELL_PIXELS * localScale));
    this.raw.width = sourceWidth;
    this.raw.height = sourceHeight;
    const source = this.raw.getContext('2d');
    const image = document.createElement('canvas');
    const [left, top, right, bottom] = patch.bounds;
    const factor = RASTER_EDGE / Math.max(right - left, bottom - top);
    image.width = Math.ceil((right - left) * factor);
    image.height = Math.ceil((bottom - top) * factor);
    const context = image.getContext('2d');
    if (!source || !context) return;
    createScenePainter(scene, showScene, this.style, patch.kind === 'surface')(source, [0, 0], localScale);
    const cuts = (values: SurfacePatch['x'], input: number, output: number) =>
      values.map(([from, to]) => [Math.round(from * input), Math.round(to * output)] as Point);
    const x = cuts(patch.x, sourceWidth, image.width);
    const y = cuts(patch.y, sourceHeight, image.height);
    for (let row = 1; row < y.length; row++) for (let column = 1; column < x.length; column++) {
      const [sx, dx] = x[column - 1];
      const [sy, dy] = y[row - 1];
      const sw = x[column][0] - sx;
      const sh = y[row][0] - sy;
      const dw = x[column][1] - dx;
      const dh = y[row][1] - dy;
      if (sw && sh && dw && dh) context.drawImage(this.raw, sx, sy, sw, sh, dx, dy, dw, dh);
    }
    if (patch.kind === 'surface') maskEdges(context, image.width, image.height);
    this.raw.width = 0;
    this.raw.height = 0;
    if (this.canvases.size === CACHE_SIZE) {
      const [id, oldest] = this.canvases.entries().next().value!;
      oldest.width = 0;
      this.canvases.delete(id);
    }
    this.canvases.set(patch.sceneId, image);
    return image;
  }
}
