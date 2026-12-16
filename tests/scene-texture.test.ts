import assert from 'node:assert/strict';
import test from 'node:test';
import { sceneTexture } from '../typescript/scene-texture.ts';

test('sceneTexture aborts in-flight fetches and closes decoded bitmaps on close', async t => {
  const signals: AbortSignal[] = [];
  let closed = 0;
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  t.after(() => { globalThis.createImageBitmap = originalCreateImageBitmap; });

  globalThis.createImageBitmap = (async () => ({
    width: 640,
    height: 384,
    close() { closed++; },
  })) as unknown as typeof globalThis.createImageBitmap;

  t.mock.method(globalThis, 'fetch', (input: URL | string, init?: RequestInit) => {
    const url = String(input);
    const signal = init?.signal;
    assert.ok(signal);
    signals.push(signal);
    if (url.endsWith('preview.webp')) {
      return Promise.resolve(new Response(new Uint8Array([1, 2, 3]), { status: 200 }));
    }
    return new Promise<Response>((_, reject) => {
      signal.addEventListener('abort', () => reject(new DOMException('Aborted', 'AbortError')), { once: true });
    });
  });

  const texture = sceneTexture(
    new URL('https://example.test/terrain/johto-kanto-border/'),
    { version: 1, tile: 512, pad: 16 },
    2560,
    1536,
    () => {},
  );
  assert.ok(texture);

  const ctx = {
    canvas: { width: 1024, height: 768 },
    drawImage() {},
    getTransform() { return { a: 1, d: 1, e: 0, f: 0 }; },
    save() {},
    restore() {},
    resetTransform() {},
    beginPath() {},
    rect() {},
    clip() {},
  } as unknown as CanvasRenderingContext2D;

  // First paint requests preview.webp
  assert.equal(texture.paint(ctx), false);
  await new Promise(resolve => setTimeout(resolve, 20));
  // Second paint draws preview and requests visible high-res tiles (which stay pending)
  assert.equal(texture.paint(ctx), true);
  assert.ok(signals.length >= 2);
  assert.equal(signals[1].aborted, false);

  texture.close();
  assert.ok(signals.slice(1).every(signal => signal.aborted));
  assert.equal(closed, 1);
});
