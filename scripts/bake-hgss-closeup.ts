import assert from 'node:assert/strict';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { sheetInput, terrainRoot } from './sheet-input.ts';
import type { makeArt } from './hgss-art.ts';

declare global {
  interface Window {
    makeArt: typeof makeArt;
  }
}

const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');
const { assets } = JSON.parse(await read('dist/release.json'));
const data = JSON.parse(await read('dist/' + assets + '/renderer.json'));
const sheetId = process.argv.includes('--platinum') ? 'platinum' : 'hgss';
const source = sheetInput(data.worldSheets, data.terrainStyle, data.townBuildings, sheetId);
const base = new URL(sheetId + '/', terrainRoot);
const baseline = JSON.parse(await readFile(new URL('manifest.json', base), 'utf8'));
assert.equal(source.hash, baseline.hash, 'Build and bake the same sheet source before comparing');
const publish = process.argv[2] === '--publish';
const output = pathToFileURL(resolve(publish ? fileURLToPath(new URL('closeup/', base)) :
  process.argv[2] ?? 'target/terrain-closeup') + sep);
const pilots = sheetId === 'platinum' ? [
  { name: 'Spear Pillar and south pass', x: 384, y: 288, size: 96, crops: [[446, 307], [420, 357]] },
  { name: 'North pass', x: 384, y: 192, size: 96, crops: [[414, 234], [456, 225]] },
  { name: 'Routes 216 and 217', x: 320, y: 96, size: 96, crops: [[347, 158], [403, 174]] },
  { name: 'Eastern snow line', x: 416, y: 96, size: 96, crops: [[424, 148], [443, 169]] },
] : [
  { name: 'New Bark Town', x: 288, y: 288, size: 64, crops: [[300, 296], [320, 330]] },
  { name: 'Cinnabar Island', x: 448, y: 384, size: 64, crops: [[478, 411], [468, 425]] },
  { name: 'Seafoam Islands', x: 512, y: 384, size: 64, crops: [[533, 410], [522, 421]] },
  { name: 'Mt. Moon', x: 480, y: 128, size: 96, crops: [[536, 156], [548, 162]] },
  { name: 'Cherrygrove City', x: 224, y: 320, size: 64, crops: [[250, 327], [244, 344]] },
];
const tile = 512;
const pad = 16;
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });
try {
  const page = await browser.newPage({ viewport: { width: 1560, height: 850 } });
  for (const file of ['typescript/map-lines.ts', 'typescript/icirrus.ts', 'scripts/hoenn-terrain.ts', 'scripts/inland-water.ts', 'scripts/hgss-art.ts']) {
    const content = stripTypeScriptTypes(await read(file)).replace(/^import .*$/gm, '').replace(/^export /gm, '');
    await page.addScriptTag({ content });
  }
  for (const pilot of publish ? pilots : pilots.slice(0, 1)) {
    const { x, y, size } = pilot;
    const patch = { x, y, size };
    const baseTiles = [];
    for (let y = Math.floor(patch.y / 64) * tile; y < (patch.y + patch.size) * 8; y += tile) {
      for (let x = Math.floor(patch.x / 64) * tile; x < (patch.x + patch.size) * 8; x += tile) {
        const bytes = await readFile(new URL(`8/${x}-${y}.webp`, base));
        baseTiles.push({ x, y, image: bytes.toString('base64') });
      }
    }
    await mkdir(output, { recursive: true });
    const results = [];
    for (const density of [8, 16, 32] as const) {
      const result = await page.evaluate(async ({ density, patch, source, baseTiles, tile, pad, cameras }) => {
        const { x, y, size } = patch;
        const dim = size * density;
        const side = tile + pad * 2;
        const start = performance.now();
        const art = density === 8 ? document.createElement('canvas')
          : window.makeArt(source.sheet, source.profile, source.towns, { ...patch, density, gutter: pad });
        const bakeMs = performance.now() - start;
        let originMae: number | undefined;
        if (density === 32) {
          // Render the shared shore at a second origin, including the tile gutters.
          const size = tile / density;
          const shift = 2 * size;
          const check = window.makeArt(source.sheet, source.profile, source.towns,
            { x: x + shift, y: y + shift, size, density, gutter: pad });
          const original = art.getContext('2d')!.getImageData(shift * density, shift * density, side, side).data;
          const repeated = check.getContext('2d')!.getImageData(0, 0, side, side).data;
          originMae = original.reduce((sum, value, i) => sum + Math.abs(value - repeated[i]), 0) / original.length;
          if (originMae > .1) throw new Error('Art changes with patch origin: ' + originMae);
          check.width = 0;
        }
        const decode = async (image: string) => createImageBitmap(await (await fetch('data:image/webp;base64,' + image)).blob());
        const stitched = document.createElement('canvas');
        stitched.width = stitched.height = dim;
        const ctx = stitched.getContext('2d')!;
        const tiles: { x: number; y: number; image: string; pixels: Uint8ClampedArray }[] = [];
        if (density === 8) {
          for (const item of baseTiles) {
            const bitmap = await decode(item.image);
            ctx.drawImage(bitmap, pad, pad, tile, tile, item.x - x * density, item.y - y * density, tile, tile);
            bitmap.close();
          }
        } else {
          const scratch = document.createElement('canvas');
          scratch.width = scratch.height = side;
          const scratchCtx = scratch.getContext('2d', { willReadFrequently: true })!;
          for (let row = 0; row < dim; row += tile) for (let col = 0; col < dim; col += tile) {
            scratchCtx.clearRect(0, 0, side, side);
            scratchCtx.drawImage(art, col, row, side, side, 0, 0, side, side);
            const image = scratch.toDataURL('image/webp', .83).split(',')[1];
            const bitmap = await decode(image);
            if (bitmap.width !== side || bitmap.height !== side) throw new Error('Invalid tile gutters');
            ctx.drawImage(bitmap, pad, pad, tile, tile, col, row, tile, tile);
            scratchCtx.clearRect(0, 0, side, side);
            scratchCtx.drawImage(bitmap, 0, 0);
            bitmap.close();
            tiles.push({ x: x * density + col, y: y * density + row, image,
              pixels: scratchCtx.getImageData(0, 0, side, side).data });
          }
        }
        art.width = 0;
        let edgeMae = 0, cornerMae = 0;
        const columns = dim / tile;
        for (let index = 0; index < tiles.length; index++) {
          for (const [dx, dy] of [[1, 0], [0, 1], [1, 1]]) {
            if (index % columns + dx >= columns || index + dy * columns >= tiles.length) continue;
            const a = tiles[index].pixels, b = tiles[index + dx + dy * columns].pixels;
            let sum = 0;
            const width = dx ? 2 * pad : tile;
            const height = dy ? 2 * pad : tile;
            for (let row = 0; row < height; row++) for (let col = 0; col < width; col++) {
              const j = ((row + (dy ? 0 : pad)) * side + col + (dx ? 0 : pad)) * 4;
              const i = j + 4 * tile * (dx + dy * side);
              for (let c = 0; c < 3; c++) sum += Math.abs(a[i+c] * a[i+3] - b[j+c] * b[j+3]) / 255;
            }
            const mae = sum / (width * height * 3);
            if (dx && dy) cornerMae = Math.max(cornerMae, mae);
            else edgeMae = Math.max(edgeMae, mae);
          }
        }
        const crops = cameras.map(([cx, cy]) => {
          const crop = document.createElement('canvas');
          crop.width = 480;
          crop.height = 320;
          const target = crop.getContext('2d')!;
          target.fillStyle = '#236b9e';
          target.fillRect(0, 0, 480, 320);
          target.drawImage(stitched, (cx - x) * density, (cy - y) * density, 12 * density, 8 * density, 0, 0, 480, 320);
          return crop.toDataURL('image/png');
        });
        return { crops, edgeMae, cornerMae, originMae, bakeMs: Math.round(bakeMs),
          tiles: tiles.map(({ x, y, image }) => ({ x, y, image })) };
      }, { density, patch, source, baseTiles, tile, pad, cameras: pilot.crops });
      assert.ok(result.edgeMae < 6 && result.cornerMae < 7, JSON.stringify([density, result.edgeMae, result.cornerMae]));
      const folder = new URL(density + '/', output);
      let bytes = 0;
      if (result.tiles.length) await mkdir(folder, { recursive: true });
      for (const { x, y, image } of result.tiles) {
        const webp = Buffer.from(image, 'base64');
        await writeFile(new URL(`${x}-${y}.webp`, folder), webp);
        bytes += webp.length;
      }
      results.push({ density, bytes, tiles: result.tiles.map(({ x, y }) => [x, y]),
        bakeMs: result.bakeMs, edgeMae: result.edgeMae, cornerMae: result.cornerMae, originMae: result.originMae, crops: result.crops });
    }
    if (!publish) {
      await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
        body { margin: 32px; background: #111e29; color: #e4eff3; font: 16px system-ui; }
        h1 { margin: 0 0 6px; font-size: 28px; } p { color: #b7ccd8; }
        .grid { display: grid; grid-template-columns: repeat(3, 480px); gap: 16px; }
        h2 { font-size: 17px; margin: 16px 0 6px; } img { display: block; border-radius: 6px; }
      </style></head><body>
        <h1>${pilot.name} · Terrain resolution pilot</h1>
        <p>Fixed cameras at 40 output pixels per cell · forest edge above, eastern shore below</p>
        <div class="grid">${results.map(r => `<section><h2>${r.density} px/cell${r.density === 8 ? ' · published baseline' : ' · native render'}</h2>
          <img src="${r.crops[0]}" width="480" height="320" alt="Forest edge"><br>
          <img src="${r.crops[1]}" width="480" height="320" alt="Eastern shore"></section>`).join('')}</div>
      </body></html>`);
      await page.locator('img').evaluateAll(images => Promise.all(images.map(image => (image as HTMLImageElement).decode())));
      await page.screenshot({ path: fileURLToPath(new URL('comparison.png', output)), fullPage: true });
    }
    const levels = results.filter(r => r.density > 8).map(({ crops, ...level }) => level);
    const report = { hash: source.hash, patch, tile, pad, levels };
    if (!publish) await writeFile(new URL('closeup.json', output), JSON.stringify(report, null, 2) + '\n');
    console.log(JSON.stringify(report, null, 2));
  }
  if (publish) await writeFile(new URL('manifest.json', output), JSON.stringify({
    version: 1, hash: source.hash, tile, pad,
    patches: pilots.map(({ x, y, size }) => ({ x, y, size })),
    levels: [16, 32],
  }, null, 2) + '\n');
} finally {
  await browser.close();
}
