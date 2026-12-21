import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { stripTypeScriptTypes } from 'node:module';
import { parseArgs } from 'node:util';
import { chromium } from 'playwright';
import { bakedSheetIds, sheetInput } from './sheet-input.ts';
import type { makeArt } from './hgss-art.ts';

declare global {
  interface Window {
    makeArt: typeof makeArt;
    art: HTMLCanvasElement;
    level: HTMLCanvasElement;
  }
}
const { values } = parseArgs({ options: { sheet: { type: 'string', default: 'hgss' } } });
const sheetId = bakedSheetIds.find(id => id === values.sheet);
if (!sheetId) throw new Error('Expected --sheet ' + bakedSheetIds.join('|'));
const root = new URL('../', import.meta.url);
const read = (path: string) => readFile(new URL(path, root), 'utf8');
const { assets } = JSON.parse(await read('dist/release.json'));
const data = JSON.parse(await read('dist/' + assets + '/renderer.json'));
const { sheet, profile, towns, hash } = sheetInput(data.worldSheets, data.terrainStyle, data.townBuildings, sheetId);
const output = new URL('data/terrain/' + sheetId + '/', root);
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });
try {
  const page = await browser.newPage();
  page.on('console', message => { if (message.text().startsWith('Reef guide:')) console.log(message.text()); });
  for (const file of ['typescript/map-lines.ts', 'scripts/hoenn-terrain.ts', 'scripts/hgss-art.ts']) {
    const content = stripTypeScriptTypes(await read(file)).replace(/^import .*$/gm, '').replace(/^export /gm, '');
    await page.addScriptTag({ content });
  }
  await page.evaluate(({ sheet, profile, towns }) => {
    window.art = window.makeArt(sheet, profile, towns);
  }, { sheet, profile, towns });
  const overview = await page.evaluate(([w, h]) => {
    const canvas = document.createElement('canvas');
    canvas.width = w * 5 / 16;
    canvas.height = h * 5 / 16;
    const ctx = canvas.getContext('2d')!;
    ctx.imageSmoothingQuality = 'high';
    ctx.drawImage(window.art, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/webp', .45).split(',')[1];
  }, sheet.size);
  await mkdir(output, { recursive: true });
  await writeFile(new URL('preview.webp', output), Buffer.from(overview, 'base64'));
  const tile = 512, pad = 16;
  for (const level of [1, 2, 4, 8]) {
    const folder = new URL(level + '/', output);
    await mkdir(folder, { recursive: true });
    const [w, h] = sheet.size.map(v => v * level);
    await page.evaluate(({ w, h }) => {
      const canvas = window.level = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(window.art, 0, 0, w, h);
    }, { w, h });
    const step = level === 1 ? w : tile;
    for (let y = 0; y < h; y += step) for (let x = 0; x < w; x += step) {
      const image = await page.evaluate(({ x, y, tile, pad, level }) => {
        const canvas = document.createElement('canvas');
        canvas.width = canvas.height = tile + pad * 2;
        canvas.getContext('2d')!.drawImage(window.level, pad - x, pad - y);
        const source = level === 1 ? window.level : canvas;
        return source.toDataURL('image/webp', level === 1 ? .73 : .83).split(',')[1];
      }, { x, y, tile, pad, level });
      await writeFile(new URL(x + '-' + y + '.webp', folder), Buffer.from(image, 'base64'));
    }
    console.log(sheetId.toUpperCase(), w, h);
  }
  await writeFile(new URL('manifest.json', output), JSON.stringify({ version: 1, hash, tile, pad, levels: [1, 2, 4, 8] }, null, 2) + '\n');
} finally {
  await browser.close();
}
