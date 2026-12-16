import type { TileScene } from './scene.js';

// A single detail owns this cache. The largest pilot has 15 padded tiles (<18 MiB decoded).
export function sceneTexture(base: URL, { version, tile, pad }: NonNullable<TileScene['texture']>,
  width: number, height: number, redraw: () => void) {
  if (version !== 1 || tile !== 512 || pad !== 16) return;
  const images = new Map<string, ImageBitmap | null>();
  const pending = new Map<string, AbortController>();
  let generation = 0;

  function request(name: string, w: number, h: number) {
    if (!images.has(name) && pending.size < 4) {
      const token = generation;
      const controller = new AbortController();
      images.set(name, null);
      pending.set(name, controller);
      void (async () => {
        try {
          const response = await fetch(new URL(name + '.webp', base), { signal: controller.signal });
          if (!response.ok) return;
          const bitmap = await createImageBitmap(await response.blob());
          if (token !== generation || controller.signal.aborted || bitmap.width !== w || bitmap.height !== h) {
            bitmap.close();
            return;
          }
          images.set(name, bitmap);
        } catch {
          /* Keep the vector base or preview on failure or abort. */
        } finally {
          if (token !== generation) return;
          pending.delete(name);
          redraw();
        }
      })();
    }
    return images.get(name);
  }

  function paint(ctx: CanvasRenderingContext2D): boolean {
    const preview = request('preview', width / 4, height / 4);
    if (!preview) return false;
    ctx.drawImage(preview, 0, 0, width, height);
    const { a, d, e, f } = ctx.getTransform();
    if (a <= 0.25 || d <= 0.25) return true;
    // Clip on shared device pixel boundaries, sampling the full gutter on either side.
    ctx.save();
    ctx.resetTransform();
    for (let y = 0; y < height; y += tile) {
      const h = Math.min(tile, height - y);
      const top = Math.round(f + d * y), bottom = Math.round(f + d * (y + h));
      if (bottom <= 0 || top >= ctx.canvas.height) continue;
      for (let x = 0; x < width; x += tile) {
        const w = Math.min(tile, width - x);
        const left = Math.round(e + a * x), right = Math.round(e + a * (x + w));
        if (right <= 0 || left >= ctx.canvas.width) continue;
        const image = request(x + '-' + y, w + 2 * pad, h + 2 * pad);
        if (!image) continue;
        ctx.save();
        ctx.beginPath();
        ctx.rect(left, top, right - left, bottom - top);
        ctx.clip();
        ctx.drawImage(image, e + a * (x - pad), f + d * (y - pad), image.width * a, image.height * d);
        ctx.restore();
      }
    }
    ctx.restore();
    return true;
  }

  return {
    paint,
    close() {
      generation++;
      for (const controller of pending.values()) controller.abort();
      pending.clear();
      for (const bitmap of images.values()) bitmap?.close();
      images.clear();
    },
  };
}
