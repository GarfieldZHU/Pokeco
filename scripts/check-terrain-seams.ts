import assert from 'node:assert/strict';
import { once } from 'node:events';
import { chromium } from 'playwright';
import { previewServer } from './preview.ts';

const server = previewServer();
server.listen(0, '127.0.0.1');
await once(server, 'listening');
const address = server.address();
assert.ok(address && typeof address === 'object');
const browser = await chromium.launch({ executablePath: process.env.POKECO_CHROMIUM });
try {
  const page = await browser.newPage();
  await page.goto('http://127.0.0.1:' + address.port + '/release.json');
  const sheets = [
    { id: 'hgss', width: 768, height: 512, levels: [2, 4, 8, 16, 32] },
    { id: 'emerald', width: 896, height: 576, levels: [2, 4, 8] },
    { id: 'black-white', width: 896, height: 576, levels: [2, 4, 8] },
    { id: 'platinum', width: 896, height: 576, levels: [2, 4, 8, 16, 32] },
  ];
  if (process.env.POKECO_KALOS_PREVIEW === '1') sheets.push({ id:'x-y', width:896, height:576, levels:[2,4,8] });
  for (const { id, width, height, levels } of sheets) for (const level of levels) {
    const result = await page.evaluate(async ({ id, width, height, level }) => {
      const { assets } = await (await fetch('/release.json')).json();
      const columns = Math.ceil(width * level / 512), rows = Math.ceil(height * level / 512);
      const folder = '/' + assets + '/terrain/' + id + '/' + (level > 8 ? 'closeup/' : '');
      const patches: { x: number; y: number; size: number }[] = level > 8
        ? (await (await fetch(folder + 'manifest.json')).json()).patches : [];
      const covered = (x: number, y: number) => level <= 8 || patches.some(p =>
        x * 512 / level >= p.x && (x + 1) * 512 / level <= p.x + p.size &&
        y * 512 / level >= p.y && (y + 1) * 512 / level <= p.y + p.size);
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 544;
      const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
      let pairs = 0, corners = 0, worst = 0, maxCorner = 0;
      // Decode the actual route-free WebPs. Graph tests alone cannot detect missing foam.
      const probes = level !== 8 && level !== 4 ? [] : id === 'hgss'
        ? [[94.5,264.5], [101.5,261.5], [95.5,282.5], [105.5,283.5]]
        : id === 'emerald' ? [524, 470, 422, 403, 374].map(x =>
          [x, (x < 410 ? 439 : x < 430 ? 444 : 446) - 4.5 - .7 * Math.sin(x / 6)]) : [];
      // The two sites inside the deep-water patch must stay free of current crests.
      const foam = probes.map(() => 0);
      type Tile = { image: ImageBitmap; data: Uint8ClampedArray };
      let prev: (Tile | undefined)[] = [];
      // Compare identical source pixels across the encoded 16px gutters on both sides.
      function compare(a: Tile, b: Tile, dx: number, dy: number) {
        let delta = 0;
        const width = dx ? 32 : 512, height = dy ? 32 : 512;
        for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
          const j = ((y + (dy ? 0 : 16)) * 544 + x + (dx ? 0 : 16)) * 4;
          const i = j + 4 * (dx * 512 + dy * 544 * 512);
          for (let c = 0; c < 3; c++) delta += Math.abs(a.data[i+c] * a.data[i+3] - b.data[j+c] * b.data[j+3]) / 255;
        }
        const mae = delta / (width * height * 3);
        if (dx && dy) { corners++; maxCorner = Math.max(maxCorner, mae); }
        else { pairs++; worst = Math.max(worst, mae); }
      }
      for (let y = 0; y < rows; y++) {
        const row: (Tile | undefined)[] = [];
        for (let x = 0; x < columns; x++) {
          if (!covered(x, y)) continue;
          const res = await fetch(folder + level + '/' + x * 512 + '-' + y * 512 + '.webp');
          if (!res.ok) throw new Error('Missing tile ' + res.url);
          const image = await createImageBitmap(await res.blob());
          if (image.width !== 544 || image.height !== 544) throw new Error('Invalid gutter');
          ctx.clearRect(0, 0, 544, 544);
          ctx.drawImage(image, 0, 0);
          const tile = { image, data: ctx.getImageData(0, 0, 544, 544).data };
          probes.forEach(([cx, cy], index) => {
            const u = Math.floor(cx * level) - x * 512, v = Math.floor(cy * level) - y * 512;
            if (u < 0 || v < 0 || u >= 512 || v >= 512) return;
            const r = 2 * level;
            for (let j = v - r; j < v + r; j++) for (let i = u - r; i < u + r; i++) {
              const k = ((j + 16) * 544 + i + 16) * 4;
              if (tile.data[k] > 115 && tile.data[k+1] > 195 && tile.data[k+2] > 200) foam[index]++;
            }
          });
          row[x] = tile;
          const left = row[x-1], above = prev[x], diagonal = prev[x-1];
          if (left) compare(left, tile, 1, 0);
          if (above) compare(above, tile, 0, 1);
          if (diagonal) compare(diagonal, tile, 1, 1);
          if (left && above && diagonal) {
            // Fractional camera around the junction. Four clipped quadrants must be order independent.
            const tiles = [diagonal, above, left, tile];
            const draw = (order: number[]) => {
              ctx.fillStyle = '#236b9e';
              ctx.fillRect(0, 0, 128, 128);
              for (const index of order) {
                const u = index % 2, v = Math.floor(index / 2);
                ctx.save();
                ctx.beginPath();
                ctx.rect(u * 64, v * 64, 64, 64);
                ctx.clip();
                ctx.drawImage(tiles[index].image, 64.3 + ((u - 1) * 512 - 16) * .79,
                  63.8 + ((v - 1) * 512 - 16) * .79, 544 * .79, 544 * .79);
                ctx.restore();
              }
              return ctx.getImageData(0, 0, 128, 128).data;
            };
            const forward = draw([0, 1, 2, 3]), reverse = draw([3, 2, 1, 0]);
            if (!forward.every((v, i) => v === reverse[i])) throw new Error('Order-dependent seam');
          }
        }
        for (const tile of prev) tile?.image.close();
        prev = row;
      }
      for (const tile of prev) tile?.image.close();
      return { id, level, pairs, corners, worst, maxCorner, foam };
    }, { id, width, height, level });
    console.log(result);
    result.foam.forEach((pixels, index) => {
      const calm = id === 'emerald' && index >= 3;
      assert.ok(calm ? pixels < level * 2 : pixels >= level * 3,
        `${id} L${level} water probe ${index}: ${pixels} bright pixels`);
    });
    assert.ok(result.pairs > 0 && result.corners > 0 && result.worst < 6 && result.maxCorner < 7);
  }
} finally {
  await browser.close();
  server.close();
}
