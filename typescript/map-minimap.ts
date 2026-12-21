import type { Point, Bounds } from './atlas-types.js';
import { OCEAN_BASE } from './world-ocean.js';

type Area = readonly [x: number, y: number, width: number, height: number];
type PaintBase = (canvas: CanvasRenderingContext2D, origin: Point, zoom: number, viewport: Point, area: Area) => void;

/** Owns the minimap base cache and viewport overlay. Map-specific geometry is provided by the caller. */
export class MinimapRenderer {
  private base?: { canvas: HTMLCanvasElement; detail?: object; area: string };

  invalidate(): void { this.base = undefined; }

  destroy(): void {
    if (this.base) this.base.canvas.width = this.base.canvas.height = 0;
    this.invalidate();
  }

  draw(canvas: HTMLCanvasElement, detail: object | undefined, scale: number, getArea: () => Area,
    getViewportBounds: () => Bounds, paint: PaintBase): void {
    canvas.hidden = !detail && scale < 1.6;
    if (canvas.hidden) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const viewport: Point = [canvas.width, canvas.height];
    const [x, y, width, height] = getArea();
    const zoom = Math.min((canvas.width - 14) / width, (canvas.height - 14) / height);
    const origin: Point = [(canvas.width - width * zoom) / 2 - x * zoom, (canvas.height - height * zoom) / 2 - y * zoom];
    const area = [x, y, width, height].join(',');
    if (!this.base || this.base.area !== area || this.base.detail !== detail) {
      const image = this.base?.canvas ?? document.createElement('canvas');
      [image.width, image.height] = viewport;
      const base = image.getContext('2d');
      if (!base) return;
      base.fillStyle = OCEAN_BASE;
      base.fillRect(0, 0, ...viewport);
      paint(base, origin, zoom, viewport, [x, y, width, height]);
      this.base = { canvas: image, detail, area };
    }
    ctx.drawImage(this.base.canvas, 0, 0);
    const [left, top, right, bottom] = getViewportBounds();
    const x0 = Math.max(2, origin[0] + left * zoom);
    const y0 = Math.max(2, origin[1] + top * zoom);
    const x1 = Math.min(canvas.width - 2, origin[0] + right * zoom);
    const y1 = Math.min(canvas.height - 2, origin[1] + bottom * zoom);
    if (x1 <= x0 || y1 <= y0) return;
    ctx.strokeStyle = '#173636';
    ctx.lineWidth = 4;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
    ctx.strokeStyle = '#fff0b8';
    ctx.lineWidth = 2;
    ctx.strokeRect(x0, y0, x1 - x0, y1 - y0);
  }
}
