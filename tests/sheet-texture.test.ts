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

  // Both rendering sinks must use exactly the same padded close-up source and
  // device-pixel destination rectangles. No second LOD/crop implementation.
  const cpu = fakeContext(401, 399, a, e + .35, f - .45);
  const gpu = fakeContext(401, 399, a, e + .35, f - .45);
  const quads: unknown[][] = [];
  assert.ok(tex.paint(cpu.ctx, 16, true));
  assert.ok(tex.paint(gpu.ctx, 16, true, false, { draw: (...args) => quads.push(args) }));
  assert.ok(cpu.draws.length > 0);
  assert.deepEqual(quads, cpu.draws);
  assert.deepEqual(gpu.draws, []);

  const lowCpu = fakeContext(400, 400, .04, 12.3, 17.7);
  const lowGpu = fakeContext(400, 400, .04, 12.3, 17.7);
  const lowQuads: unknown[][] = [];
  assert.ok(tex.paint(lowCpu.ctx, 16, true));
  assert.ok(tex.paint(lowGpu.ctx, 16, true, false, { draw: (...args) => lowQuads.push(args) }));
  const image = lowCpu.draws[0][0] as ImageBitmap;
  assert.deepEqual(lowQuads, [[image, 0, 0, image.width, image.height, 12.3, 17.7, 768 * 16 * .04, 512 * 16 * .04]]);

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

test('two simultaneously visible sheets cap global concurrency at 4 and do not thrash when stationary', async t => {
  let inFlight = 0;
  let maxInFlight = 0;
  let requests = 0;
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  t.after(() => { globalThis.createImageBitmap = originalCreateImageBitmap; });

  globalThis.createImageBitmap = (async (source: unknown) => {
    const text = await (source as Blob).text();
    const [w, h] = text.split('x').map(Number);
    return { width: w, height: h, close() {} };
  }) as unknown as typeof globalThis.createImageBitmap;

  t.mock.method(globalThis, 'fetch', async (input: URL | string) => {
    requests++;
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise(resolve => setTimeout(resolve, 2));
    inFlight--;
    const key = new URL(String(input)).pathname.split('/').slice(-2).join('/');
    if (key.endsWith('preview.webp')) return new Response('240x160', { status: 200 });
    if (key === '1/0-0.webp') return new Response('768x512', { status: 200 });
    return new Response('544x544', { status: 200 });
  });

  const spec = { version: 1, tile: 512, pad: 16, levels: [1, 2, 4, 8] };
  const s1 = new SheetTexture(new URL('https://example.test/terrain/a/'), [768, 512], spec, () => {});
  const s2 = new SheetTexture(new URL('https://example.test/terrain/b/'), [768, 512], spec, () => {});
  t.after(() => { s1.close(); s2.close(); });

  // Both sheets simultaneously render large viewports that together would exceed 40 MiB at L8.
  for (let frame = 0; frame < 40; frame++) {
    s1.paint(fakeContext(2400, 2000, 8 / 16, 0, 0).ctx, 16, true);
    s2.paint(fakeContext(2400, 2000, 8 / 16, 0, 0).ctx, 16, true);
    await new Promise(resolve => setTimeout(resolve, 6));
  }
  assert.ok(maxInFlight <= 4, `expected global concurrency <= 4, got ${maxInFlight}`);

  // Once settled, stationary repaints must trigger zero extra tile requests (no thrashing).
  const settledRequests = requests;
  for (let frame = 0; frame < 10; frame++) {
    s1.paint(fakeContext(2400, 2000, 8 / 16, 0, 0).ctx, 16, true);
    s2.paint(fakeContext(2400, 2000, 8 / 16, 0, 0).ctx, 16, true);
    await new Promise(resolve => setTimeout(resolve, 4));
  }
  assert.equal(requests, settledRequests, 'stationary sheets must not evict each other and re-fetch');
  const totalUsed = (s1 as unknown as { used: number }).used + (s2 as unknown as { used: number }).used;
  assert.ok(totalUsed <= 40 * 1024 * 1024, `shared totalUsed ${totalUsed} exceeded 40 MiB`);
});

test('minimap detail=false draws do not unpin primary-canvas tiles and cause thrashing', async t => {
  let requests = 0;
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  t.after(() => { globalThis.createImageBitmap = originalCreateImageBitmap; });

  globalThis.createImageBitmap = (async (source: unknown) => {
    const text = await (source as Blob).text();
    const [w, h] = text.split('x').map(Number);
    return { width: w, height: h, close() {} };
  }) as unknown as typeof globalThis.createImageBitmap;

  t.mock.method(globalThis, 'fetch', async (input: URL | string) => {
    requests++;
    const key = new URL(String(input)).pathname.split('/').slice(-2).join('/');
    if (key.endsWith('preview.webp')) return new Response('240x160', { status: 200 });
    if (key === '1/0-0.webp') return new Response('768x512', { status: 200 });
    return new Response('544x544', { status: 200 });
  });

  const spec = { version: 1, tile: 512, pad: 16, levels: [1, 2, 4, 8] };
  const primary = new SheetTexture(new URL('https://example.test/terrain/main/'), [768, 512], spec, () => {});
  const peer = new SheetTexture(new URL('https://example.test/terrain/peer/'), [768, 512], spec, () => {});
  t.after(() => { primary.close(); peer.close(); });

  for (let frame = 0; frame < 35; frame++) {
    // Primary canvas paints at L8, immediately followed by minimap (detail = false), then a peer sheet paints.
    primary.paint(fakeContext(2400, 2000, 8 / 16, 0, 0).ctx, 16, true);
    primary.paint(fakeContext(248, 156, 0.2 / 16, 0, 0).ctx, 16, false);
    peer.paint(fakeContext(2400, 2000, 8 / 16, 0, 0).ctx, 16, true);
    await new Promise(resolve => setTimeout(resolve, 4));
  }

  const settled = requests;
  for (let frame = 0; frame < 15; frame++) {
    primary.paint(fakeContext(2400, 2000, 8 / 16, 0, 0).ctx, 16, true);
    primary.paint(fakeContext(248, 156, 0.2 / 16, 0, 0).ctx, 16, false);
    peer.paint(fakeContext(2400, 2000, 8 / 16, 0, 0).ctx, 16, true);
    await new Promise(resolve => setTimeout(resolve, 4));
  }
  assert.equal(requests, settled, 'minimap draws must not unpin primary tiles and trigger extra requests');
});

test('independent map instances wake up after global concurrency slots free up (no starvation)', async t => {
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  t.after(() => { globalThis.createImageBitmap = originalCreateImageBitmap; });

  globalThis.createImageBitmap = (async (source: unknown) => {
    const text = await (source as Blob).text();
    const [w, h] = text.split('x').map(Number);
    return { width: w, height: h, close() {} };
  }) as unknown as typeof globalThis.createImageBitmap;

  const gates: Array<() => void> = [];
  t.mock.method(globalThis, 'fetch', async (input: URL | string) => {
    const key = new URL(String(input)).pathname.split('/').slice(-2).join('/');
    if (String(input).includes('/map-a/')) {
      await new Promise<void>(resolve => gates.push(resolve));
    }
    if (key.endsWith('preview.webp')) return new Response('240x160', { status: 200 });
    if (key === '1/0-0.webp') return new Response('768x512', { status: 200 });
    return new Response('544x544', { status: 200 });
  });

  const spec = { version: 1, tile: 512, pad: 16, levels: [1, 2, 4, 8] };
  let wakesForB = 0;
  const mapA = new SheetTexture(new URL('https://example.test/terrain/map-a/'), [768, 512], spec, () => {});
  const mapB = new SheetTexture(new URL('https://example.test/terrain/map-b/'), [768, 512], spec, () => {
    wakesForB++;
    mapB.paint(fakeContext(800, 600, 0.2 / 16, 0, 0).ctx, 16, true);
  });
  t.after(() => { mapA.close(); mapB.close(); });

  // Warm mapA so it fills all 4 global concurrency slots with L8 tiles.
  mapA.paint(fakeContext(1200, 900, 8 / 16, 0, 0).ctx, 16, true);
  await new Promise(resolve => setTimeout(resolve, 5));
  while (gates.length) gates.shift()!(); // resolve preview
  await new Promise(resolve => setTimeout(resolve, 5));
  mapA.paint(fakeContext(1200, 900, 8 / 16, 0, 0).ctx, 16, true);
  await new Promise(resolve => setTimeout(resolve, 5));
  while (gates.length) gates.shift()!(); // resolve 1/0-0
  await new Promise(resolve => setTimeout(resolve, 5));
  mapA.paint(fakeContext(1200, 900, 8 / 16, 0, 0).ctx, 16, true);
  await new Promise(resolve => setTimeout(resolve, 5));
  assert.equal(gates.length, 4, 'mapA should occupy all 4 global concurrency slots');

  // Independent mapB attempts to paint while slots are full -> gets queued instead of starving.
  assert.equal(mapB.paint(fakeContext(800, 600, 0.2 / 16, 0, 0).ctx, 16, true), false);
  assert.equal(wakesForB, 0);

  // Release one slot from mapA -> mapB must be woken automatically and load its preview.
  gates.shift()!();
  await new Promise(resolve => setTimeout(resolve, 25));
  assert.ok(wakesForB >= 1, 'mapB must be woken automatically when a global slot frees up');
  assert.equal(mapB.paint(fakeContext(800, 600, 0.2 / 16, 0, 0).ctx, 16, true), true);

  while (gates.length) gates.shift()!();
});

test('SheetTexture clamps fallback drawImage source rectangles to bitmap bounds during zoom (#130)', async t => {
  const originalCreateImageBitmap = globalThis.createImageBitmap;
  t.after(() => { globalThis.createImageBitmap = originalCreateImageBitmap; });

  globalThis.createImageBitmap = (async (source: unknown) => {
    const text = await (source as Blob).text();
    const [w, h] = text.split('x').map(Number);
    return { width: w, height: h, close() {} };
  }) as unknown as typeof globalThis.createImageBitmap;

  const pendingTiles: Array<() => void> = [];
  t.mock.method(globalThis, 'fetch', async (input: URL | string) => {
    const key = new URL(String(input)).pathname.split('/').slice(-2).join('/');
    if (key.endsWith('preview.webp')) return new Response('240x160', { status: 200 });
    if (key === '1/0-0.webp') return new Response('768x512', { status: 200 });
    await new Promise<void>(resolve => pendingTiles.push(resolve));
    return new Response('544x544', { status: 200 });
  });

  const spec = { version: 1, tile: 512, pad: 16, levels: [1, 2, 4, 8] };
  const texture = new SheetTexture(new URL('https://example.test/terrain/hgss/'), [768, 512], spec, () => {});
  t.after(() => {
    texture.close();
    while (pendingTiles.length) pendingTiles.shift()!();
  });

  // Load preview and 1/0-0 base image, leaving L2+ tiles in-flight.
  texture.paint(fakeContext(1366, 800, 1.2 / 16, 100.4, 50.4).ctx, 16, true);
  await new Promise(resolve => setTimeout(resolve, 10));
  texture.paint(fakeContext(1366, 800, 1.2 / 16, 100.4, 50.4).ctx, 16, true);
  await new Promise(resolve => setTimeout(resolve, 10));

  let checkedDraws = 0;
  for (const [density, e, f] of [
    [1.2, 100.4, 50.4],
    [1.37, 100.3, 50.2],
    [1.57, 194.4, 29.4],
    [2.13, -0.4, -0.3],
    [3.1, 15.49, 25.49],
  ] as const) {
    const { ctx, draws } = fakeContext(1366, 800, density / 16, e, f);
    texture.paint(ctx, 16, true);
    for (const args of draws) {
      if (args.length !== 9) continue;
      checkedDraws++;
      const [img, sx, sy, sw, sh] = args as [{ width: number; height: number }, number, number, number, number];
      assert.ok(sx >= 0 && sy >= 0, `negative source origin: sx=${sx}, sy=${sy}`);
      assert.ok(sx + sw <= img.width + 1e-9, `source x overflow: ${sx + sw} > ${img.width}`);
      assert.ok(sy + sh <= img.height + 1e-9, `source y overflow: ${sy + sh} > ${img.height}`);
    }
  }
  assert.ok(checkedDraws >= 10, `expected fallback tile draws to be exercised, got ${checkedDraws}`);
});
