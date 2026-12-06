import { CELL_PIXELS, createScenePainter, type TileScene } from './scene.js';
import type { Point } from './atlas-types.js';
import type { SurfacePatch } from './surface-detail.js';
import type { TerrainStyle } from './terrain-appearance.js';

const RASTER_EDGE = 1152;
const CACHE_SIZE = 5;

function maskEdges(ctx: CanvasRenderingContext2D, [x, y, width, height]: readonly [number, number, number, number], [paintWidth, paintHeight]: Point): void {
  ctx.globalCompositeOperation = 'destination-in';
  for (const [endX, endY] of [[width, 0], [0, height]]) {
    const fade = ctx.createLinearGradient(x, y, x + endX, y + endY);
    fade.addColorStop(0, 'transparent');
    fade.addColorStop(0.07, '#0008');
    fade.addColorStop(0.17, '#000');
    fade.addColorStop(0.83, '#000');
    fade.addColorStop(0.93, '#0008');
    fade.addColorStop(1, 'transparent');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, paintWidth, paintHeight);
  }
  ctx.globalCompositeOperation = 'source-over';
}

export class SurfacePatchImages {
  private readonly canvases = new Map<string, HTMLCanvasElement>();
  private readonly raw = document.createElement('canvas');
  private readonly sharp = document.createElement('canvas');
  private readonly painters = new WeakMap<TileScene, ReturnType<typeof createScenePainter>>();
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
    this.sharp.width = this.sharp.height = 0;
  }

  private painter(patch: SurfacePatch, scene: TileScene) {
    let painter = this.painters.get(scene);
    if (!painter) {
      painter = createScenePainter(scene, id => this.show(id === 'route:land' ? 'route:walk' : id), this.style, patch.kind === 'surface');
      this.painters.set(scene, painter);
    }
    return painter;
  }

  draw(ctx: CanvasRenderingContext2D, patch: SurfacePatch, scene: TileScene,
    rect: readonly [number, number, number, number], viewport: Point, dpr: number): boolean {
    const [x, y, width, height] = rect;
    if (Math.max(width, height) * dpr <= RASTER_EDGE * 1.42) {
      const asset = this.image(patch, scene);
      if (!asset) return false;
      ctx.drawImage(asset, ...rect);
      return true;
    }

    // At high magnification rasterize just today's visible crop at device resolution.
    // Each registration interval is affine, so the original paths stay smooth through the same guide points.
    const [viewWidth, viewHeight] = viewport;
    const density = Math.min(dpr, Math.sqrt(2_400_000 / (viewWidth * viewHeight)));
    const bufferWidth = Math.ceil(viewWidth * density);
    const bufferHeight = Math.ceil(viewHeight * density);
    if (this.sharp.width !== bufferWidth) this.sharp.width = bufferWidth;
    if (this.sharp.height !== bufferHeight) this.sharp.height = bufferHeight;
    const ink = this.sharp.getContext('2d');
    if (!ink) return false;
    ink.setTransform(density, 0, 0, density, 0, 0);
    ink.clearRect(0, 0, viewWidth, viewHeight);
    const painter = this.painter(patch, scene);
    const axis = (knots: SurfacePatch['x'], start: number, span: number, size: number, limit: number) =>
      knots.slice(1).flatMap(([to, end], index) => {
        const [from, begin] = knots[index];
        const offset = start + begin * span;
        const length = (end - begin) * span;
        if (offset >= limit || offset + length <= 0) return [];
        const scale = length / ((to - from) * size);
        return [{ offset, length, scale, shift: offset - from * size * scale }];
      });
    const horizontal = axis(patch.x, x, width, scene.size[0] * CELL_PIXELS, viewWidth);
    const vertical = axis(patch.y, y, height, scene.size[1] * CELL_PIXELS, viewHeight);
    for (const u of horizontal) for (const v of vertical) {
      ink.save();
      ink.beginPath();
      ink.rect(u.offset, v.offset, u.length, v.length);
      ink.clip();
      ink.transform(u.scale, 0, 0, v.scale, u.shift, v.shift);
      painter(ink, [0, 0], 1, viewport, Math.sqrt(u.scale * v.scale));
      ink.restore();
    }
    if (patch.kind === 'surface') maskEdges(ink, rect, viewport);
    ctx.drawImage(this.sharp, 0, 0, viewWidth * density, viewHeight * density, 0, 0, viewWidth, viewHeight);
    return true;
  }

  image(patch: SurfacePatch, scene: TileScene): HTMLCanvasElement | undefined {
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
    this.painter(patch, scene)(source, [0, 0], localScale);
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
    if (patch.kind === 'surface') maskEdges(context, [0, 0, image.width, image.height], [image.width, image.height]);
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
