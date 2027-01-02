// Diagnostic for #216. Keep the full-frame gate independent of masks.
import assert from 'node:assert/strict';
import type { Page } from 'playwright';
import { newBarkField } from './build-terrain-fields.ts';
import { terrainFrame } from './terrain-frame.ts';

export async function compactTerrainAudit(reference: Page, compact: Page, mask: Buffer,
  snap: (page: Page, name: string) => Promise<Buffer>) {
  const geometry = await Promise.all([reference, compact].map(async page => {
    await page.evaluate(async () => {
      const map = window.pokecoTestMap!()!;
      map.setLayerVisibility('places', false);
      map.setLayerVisibility('buildings', true);
      map.setLayerVisibility('routes', true);
      await map.setRoadStyle({mode:'surface'});
    });
    await terrainFrame(page);
    return page.evaluate(({x, y}) => {
      const map = window.pokecoTestMap!()!;
      const sheet = map.renderer.diagnostics().worldSheets.find(s => s.id === 'hgss')!;
      const [left, top] = map.project(sheet.project([x, y]));
      const cell = map.project(sheet.project([x + 1, y]))[0] - left;
      const {width, height} = document.querySelector('#atlas-canvas')!.getBoundingClientRect();
      return {left, top, cell, width, height};
    }, newBarkField);
  }));
  assert.deepEqual(geometry[0], geometry[1], 'Mismatched compact camera');
  const images = [await snap(reference, 'audit-reference'), await snap(compact, 'audit-compact')];
  try {
    for (const layer of ['buildings', 'routes'] as const) {
      await reference.evaluate(layer => window.pokecoTestMap!()!.setLayerVisibility(layer, false), layer);
      await terrainFrame(reference);
      images.push(await snap(reference, 'audit-without-' + layer));
    }
  } finally {
    for (const page of [reference, compact]) {
      await page.evaluate(() => {
        const map = window.pokecoTestMap!()!;
        for (const layer of ['routes','buildings','places']) map.setLayerVisibility(layer, true);
      });
    }
  }
  const groups = await reference.evaluate(async ({images, field, patch, frame}) => {
    const decoded = await Promise.all(images.map(async str => {
      const bmp = await createImageBitmap(await (await fetch('data:image/png;base64,' + str)).blob());
      const ctx = new OffscreenCanvas(bmp.width, bmp.height).getContext('2d')!;
      ctx.drawImage(bmp, 0, 0);
      bmp.close();
      return ctx.getImageData(0, 0, ctx.canvas.width, ctx.canvas.height);
    }));
    const {width, height} = decoded[0];
    if (decoded.some(im => im.width !== width || im.height !== height)) throw Error('Mismatched screenshot sizes');
    const [hd, reduced, ground, terrain] = decoded.map(im => im.data);
    const mask = atob(field), side = patch.size * patch.density;
    if (mask.length !== side * side * 4) throw Error('Unexpected semantic field size');
    const groups: Record<string, {count:number; mean:number; strong:number}> = {};
    const difference = (a: Uint8ClampedArray, b: Uint8ClampedArray, i: number) =>
      Math.max(Math.abs(a[i]-b[i]), Math.abs(a[i+1]-b[i+1]), Math.abs(a[i+2]-b[i+2]));
    // One sample per CSS pixel at DPR2. The order of the masks keeps them disjoint.
    const neighbors = [-1, 1, -width, width], adjacent = [-1, 1, -side, side];
    for (let y = 1; y < height - 1; y += 2) for (let x = 1; x < width - 1; x += 2) {
      const col = Math.floor((x * frame.width / width - frame.left) * patch.density / frame.cell);
      const row = Math.floor((y * frame.height / height - frame.top) * patch.density / frame.cell);
      if (col < 1 || row < 1 || col >= side - 1 || row >= side - 1) continue;
      const i = (y * width + x) * 4, j = row * side + col;
      const material = mask.charCodeAt(j * 4);
      let key: string;
      if (difference(hd, ground, i) > 10)
        key = neighbors.some(d => difference(hd, ground, i + d * 4) <= 10) ? 'buildingEdge' : 'building';
      else if (difference(ground, terrain, i) > 10) key = 'road';
      else if (adjacent.some(d => (mask.charCodeAt((j + d) * 4) <= 6) !== (material <= 6))) key = 'bank';
      else key = material === 7 ? 'land' : material <= 6 ? 'water' : 'other';
      const result = groups[key] ??= { count:0, mean:0, strong:0 };
      const error = difference(hd, reduced, i);
      result.count++;
      result.mean += error;
      if (error > 20) result.strong++;
    }
    for (const group of Object.values(groups)) {
      group.mean /= group.count;
      group.strong /= group.count;
    }
    return groups;
  }, {images:images.map(image => image.toString('base64')), field:mask.toString('base64'), patch:newBarkField, frame:geometry[0]});
  for (const key of ['bank','land','road','buildingEdge']) assert.ok(groups[key]?.count, 'No samples for ' + key);
  console.log(JSON.stringify({compactGroups:groups}));
}
