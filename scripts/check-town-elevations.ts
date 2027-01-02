import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdir } from 'node:fs/promises';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';
import type * as Art from '../typescript/town-art.ts';
import type * as Styles from '../typescript/town-elevations.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';

const published = process.argv[2];
const server = published ? undefined : previewServer();
if (server) {
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
}
const address = server?.address();
const base = published ?? 'http://127.0.0.1:' + (typeof address === 'object' && address?.port) + '/';
const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 800, height: 650 } });
  await page.goto(new URL('release.json', base).href);
  const result = await page.evaluate(async () => {
    const { assets, commit } = await (await fetch(location.href)).json();
    const url = (name: string) => new URL(assets + '/' + name, location.href).href;
    const art = (await import(url('town-art.js'))) as typeof Art;
    const styles = (await import(url('town-elevations.js'))) as typeof Styles;
    const { townBuildings } = (await (await fetch(url('renderer.json'))).json()) as {
      townBuildings: TownExterior[];
    };
    const stamp = document.createElement('canvas');
    const ctx = stamp.getContext('2d', { willReadFrequently: true })!;
    const gallery = document.createElement('canvas');
    gallery.width = 800;
    gallery.height = 650;
    const ink = gallery.getContext('2d')!;
    ink.fillStyle = '#c0d49a';
    ink.fillRect(0, 0, 800, 650);
    const examples = new Set<string>();
    let centers = 0,
      marts = 0,
      checks = 0,
      vectors = 0;
    const sheets = ['hgss', 'emerald', 'platinum', 'black-white', 'x-y'];
    const images = new Set<string>();
    for (const town of townBuildings)
      for (const b of town.buildings) {
        const id = b.assetId ?? b.kind;
        const style = styles.sharedElevation(id);
        const center = b.kind === 'center',
          mart = b.id.endsWith('-mart');
        if ((style === 'shop') !== mart || (style === 'center') !== center) throw Error('Wrong service ' + b.id);
        const bespoke = !style && id.startsWith('kalos/');
        if (!style && !bespoke) continue;
        vectors++;
        if (art.loadElevation(id)) throw Error('Unexpected image request ' + b.id);
        if (center) centers++;
        if (mart) marts++;
        const [w, h] = b.size;
        const [fw, fh] = style ? styles.elevationFit(style, w, h) : b.size;
        if (fw > w || fh > h || fw <= 0 || fh <= 0) throw Error('Invalid fit ' + b.id);
        const render = (pixels: number, tint?: string) => {
          stamp.width = Math.ceil(w * pixels) + 8;
          stamp.height = Math.ceil(h * pixels) + 8;
          ctx.setTransform(pixels, 0, 0, pixels, stamp.width / 2, stamp.height - 4 - (h * pixels) / 2);
          if (b.assetId) art.drawLandmark(ctx, b.assetId, [0, 0], b.size, false, tint, town.sheetId);
          else art.paintRoof(ctx, { ...b, center: [0, 0], roofColor: tint }, false, undefined, town.sheetId);
        };
        for (const cell of [8, 20, 64, 128]) {
          render(cell);
          const edge = ctx.getImageData(0, stamp.height - 5, stamp.width, 2).data;
          for (let x = 0; x < stamp.width; x++) {
            if (edge[(x + stamp.width) * 4 + 3] > 12) throw Error('Below door ' + b.id);
            if (Math.abs(x + 0.5 - stamp.width / 2) < 0.29 * cell && edge[x * 4 + 3] < 90)
              throw Error('Door gap ' + b.id + ' at ' + cell);
          }
          checks++;
        }
        if (!style) continue;
        const col = ['center', 'shop', 'home', 'lab', 'gym'].indexOf(style);
        const row = sheets.indexOf(town.sheetId);
        const key = row + ':' + col;
        if (col < 0 || row < 0 || examples.has(key)) continue;
        examples.add(key);
        render(42);
        if (center) images.add(stamp.toDataURL());
        const factor = Math.min(148 / stamp.width, 115 / stamp.height);
        const sw = stamp.width * factor,
          sh = stamp.height * factor;
        ink.drawImage(stamp, 160 * col + (160 - sw) / 2, 130 * row + 120 - sh, sw, sh);
        const original = stamp.toDataURL();
        render(42, '#2a996a');
        if (original === stamp.toDataURL()) throw Error('No recolor ' + b.id);
        render(42);
        if (original !== stamp.toDataURL()) throw Error('Cache contamination ' + b.id);
      }
    document.body.replaceChildren(gallery);
    document.body.style.margin = '0';
    return { commit, centers, marts, checks, vectors, editions: images.size };
  });
  if (process.argv[3]) assert.equal(result.commit, process.argv[3]);
  assert.equal(result.editions, 5);
  assert.ok(result.centers >= 60 && result.marts >= 37);
  await mkdir('target/208', { recursive: true });
  await page.locator('canvas').screenshot({ path: 'target/208/' + (published ? 'live' : 'local') + '.png' });
  console.log(result);
} finally {
  await browser.close();
  server?.close();
}
