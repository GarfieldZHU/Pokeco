import assert from 'node:assert/strict';
import test from 'node:test';
import { SheetTexture } from '../typescript/sheet-texture.ts';

function fakeContext(width: number, height: number, a: number, e: number, f: number) {
  const draws: unknown[][] = [];
  const ctx = {
    canvas: { width, height },
    getTransform: () => ({ a, d: a, e, f }),
    save() {},
    restore() {},
    resetTransform() {},
    drawImage(...args: unknown[]) { draws.push(args); },
  } as unknown as CanvasRenderingContext2D;
  return { ctx, draws };
}

test('SheetTexture prioritizes viewport-center tiles and skips intermediate L16 until L32 fails', async t => {
  const requested: string[] = [];
  let fail32 = false;
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  t.after(() => { globalThis.createImageBitmap = originalCreateImageBitmap; });

  globalThis.createImageBitmap = (async (source: unknown) => {
    const text = await (source as Blob).text();
    const [w, h] = text.split('x').map(Number);
    return { width: w, height: h, close() {} };
  }) as unknown as typeof globalThis.createImageBitmap;

  t.mock.method(globalThis, 'fetch', async (input: URL | string) => {
    const url = new URL(String(input));
    const key = url.pathname.split('/hgss/')[1];
    requested.push(key);
    if (key === 'closeup/manifest.json') {
      return new Response(JSON.stringify({
        version: 1, hash: 'h1', tile: 512, pad: 16, levels: [16, 32],
        patches: [{ x: 288, y: 288, size: 64 }],
      }), { status: 200 });
    }
    if (fail32 && key.startsWith('closeup/32/')) return new Response(null, { status: 404 });
    const dims = key === 'preview.webp' ? '240x160' : key === '1/0-0.webp' ? '768x512' : '544x544';
    return new Response(dims, { status: 200 });
  });

  const tex = new SheetTexture(
    new URL('https://example.test/terrain/hgss/'),
    [768, 512],
    { version: 1, tile: 512, pad: 16, levels: [1, 2, 4, 8], closeup: { hash: 'h1', patches: [{ x: 288, y: 288, size: 64 }] } },
    () => {},
    true,
  );
  t.after(() => tex.close());

  // Warm preview + L1 + manifest + L8 + L32 directly at density = 24 around (316, 334)
  const a = 24 / 16;
  const e = 200 - 316 * 24;
  const f = 200 - 334 * 24;
  for (let i = 0; i < 6; i++) {
    tex.paint(fakeContext(400, 400, a, e, f).ctx, 16, true);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.ok(requested.some(k => k.startsWith('closeup/32/')), 'should request L32 directly');
  assert.ok(!requested.some(k => k.startsWith('closeup/16/')), 'should skip L16 when L32 succeeds');

  // Now simulate L32 failure on a fresh patch camera -> must automatically fall back to requesting L16
  fail32 = true;
  requested.length = 0;
  const e2 = 200 - 296 * 24;
  const f2 = 200 - 296 * 24;
  for (let i = 0; i < 6; i++) {
    tex.paint(fakeContext(400, 400, a, e2, f2).ctx, 16, true);
    await new Promise(resolve => setTimeout(resolve, 10));
  }
  assert.ok(requested.some(k => k.startsWith('closeup/32/')), 'should attempt L32 first');
  assert.ok(requested.some(k => k.startsWith('closeup/16/')), 'should fall back to L16 when L32 fails');
});

test('SheetTexture enforces a shared 40 MiB decoded bitmap budget across multiple regional sheets', async t => {
  let closedCount = 0;
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  t.after(() => { globalThis.createImageBitmap = originalCreateImageBitmap; });

  globalThis.createImageBitmap = (async (source: unknown) => {
    const text = await (source as Blob).text();
    const [w, h] = text.split('x').map(Number);
    return { width: w, height: h, close() { closedCount++; } };
  }) as unknown as typeof globalThis.createImageBitmap;

  t.mock.method(globalThis, 'fetch', async (input: URL | string) => {
    const key = new URL(String(input)).pathname.split('/').slice(-2).join('/');
    if (key.endsWith('preview.webp')) return new Response('240x160', { status: 200 });
    if (key === '1/0-0.webp') return new Response('768x512', { status: 200 });
    return new Response('544x544', { status: 200 });
  });

  const spec = { version: 1, tile: 512, pad: 16, levels: [1, 2, 4, 8] };
  const sheets = [
    new SheetTexture(new URL('https://example.test/terrain/s1/'), [768, 512], spec, () => {}),
    new SheetTexture(new URL('https://example.test/terrain/s2/'), [768, 512], spec, () => {}),
  ];
  t.after(() => { for (const s of sheets) s.close(); });

  // Fill both sheets with many 544x544 tiles (~1.13 MiB each)
  for (const sheet of sheets) {
    for (let step = 0; step < 30; step++) {
      const col = step % 6, row = Math.floor(step / 6);
      sheet.paint(fakeContext(1200, 900, 8 / 16, -col * 512, -row * 512).ctx, 16, true);
      await new Promise(resolve => setTimeout(resolve, 4));
    }
  }
  const totalUsed = sheets.reduce((sum, s) => sum + (s as unknown as { used: number }).used, 0);
  assert.ok(totalUsed <= 40 * 1024 * 1024, `shared totalUsed ${totalUsed} exceeded 40 MiB`);
  assert.ok(closedCount > 0, 'should evict and close oldest bitmaps across sheets');
});
