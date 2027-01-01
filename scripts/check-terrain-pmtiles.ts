import { chromium } from 'playwright';
import { TerrainRangeSource } from '../typescript/terrain-range-source.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { pack } from './build-terrain-archives.ts';
import { resolve } from 'node:path';
import { PMTiles } from 'pmtiles';
import type { WorldSheetData } from '../typescript/world-sheets.ts';
// PMTiles v3 planar prototype: use only the existing immutable padded WebPs.
// https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
const dist = new URL('../dist/', import.meta.url);
const release = JSON.parse(await readFile(new URL('release.json', dist), 'utf8'));
const assets = new URL(release.assets + '/', dist);
const sheets = JSON.parse(await readFile(new URL('world-sheets.json', assets), 'utf8')) as WorldSheetData[];
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const output = process.argv[2];
for (const sheet of sheets.filter(s => s.pyramid)) {
    const { tiles, archive, original } = await pack(sheet, assets);
    const deployed = await readFile(new URL('terrain/' + sheet.id + '/tiles.pmtiles', assets));
    assert.ok(archive.equals(deployed), 'Published archive differs from the loose tiles for ' + sheet.id);
    if (output) {
        await mkdir(output, { recursive: true });
        await writeFile(resolve(output, `${sheet.id}.pmtiles`), archive);
    }
    const loose = new Map(tiles.map(t => [t.path, t.bytes]));
    let requests = 0, transferred = 0;
    const origin = createServer((_, response) => response.end('<!doctype html>'));
    origin.listen(0, '127.0.0.1');
    await once(origin, 'listening');
    const pageAddress = origin.address();
    assert.ok(pageAddress && typeof pageAddress === 'object');
    const allowed = 'http://127.0.0.1:' + pageAddress.port;
    const server = createServer((req, res) => {
        const path = req.url ?? '';
        if (req.headers.origin === allowed) {
            res.setHeader('Access-Control-Allow-Origin', allowed);
            res.setHeader('Access-Control-Expose-Headers', 'ETag, Content-Range');
        }
        if (path === '/atlas.pmtiles') {
            const range = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range ?? '');
            if (!range) {
                res.writeHead(400).end();
                return;
            }
            const start = Number(range[1]), end = Math.min(Number(range[2]), archive.length - 1);
            if (start > end) {
                res.writeHead(416, { 'Content-Range': `bytes */${archive.length}` }).end();
                return;
            }
            requests++;
            transferred += end - start + 1;
            res.writeHead(206, { 'Content-Type': 'application/vnd.pmtiles', 'Accept-Ranges': 'bytes', 'Content-Range': `bytes ${start}-${end}/${archive.length}`, 'Content-Length': end - start + 1, ETag: `"${sheet.id}-pilot"` });
            res.end(archive.subarray(start, end + 1));
        }
        else {
            const bytes = loose.get(path.slice(1));
            if (!bytes) {
                res.writeHead(404).end();
                return;
            }
            requests++;
            transferred += bytes.length;
            res.writeHead(200, { 'Content-Type': 'image/webp', 'Content-Length': bytes.length });
            res.end(bytes);
        }
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');
    const address = server.address();
    assert.ok(address && typeof address === 'object');
    const url = `http://127.0.0.1:${address.port}/`;
    try {
        const pm = new PMTiles(url + 'atlas.pmtiles');
        const header = await pm.getHeader();
        assert.equal(header.numAddressedTiles, tiles.length);
        const meta = await pm.getMetadata() as {
            pokeco: {
                coordinates: string;
                sheet: string;
            };
        };
        assert.equal(meta.pokeco.sheet, sheet.id);
        assert.equal(meta.pokeco.coordinates, 'planar-cell');
        for (const tile of tiles) {
            const restored = await pm.getZxy(tile.z, tile.x, tile.y);
            assert.ok(restored);
            assert.equal(hash(new Uint8Array(restored.data)), tile.sha, tile.path);
        }
        const high = tiles.filter(t => t.z === tiles.at(-1)!.z).slice(0, 16);
        assert.equal(await pm.getZxy(header.maxZoom, 2 ** header.maxZoom - 1, 2 ** header.maxZoom - 1), undefined);
        requests = transferred = 0;
        const cold = new PMTiles(url + 'atlas.pmtiles');
        let start = performance.now();
        await Promise.all(high.map(t => cold.getZxy(t.z, t.x, t.y)));
        const archived = { requests, bytes: transferred, ms: Number((performance.now() - start).toFixed(2)) };
        requests = transferred = 0;
        start = performance.now();
        await Promise.all(high.map(t => cold.getZxy(t.z, t.x, t.y)));
        const warm = { requests, bytes: transferred, ms: Number((performance.now() - start).toFixed(2)) };
        requests = transferred = 0;
        start = performance.now();
        await Promise.all(high.map(t => fetch(url + t.path).then(r => r.arrayBuffer())));
        const individual = { requests, bytes: transferred, ms: Number((performance.now() - start).toFixed(2)) };
        const browser = await chromium.launch();
        let batched;
        try {
            const page = await browser.newPage();
            await page.goto(allowed);
            await page.addScriptTag({path: resolve('node_modules/pmtiles/dist/pmtiles.js')});
            await page.addScriptTag({content: 'window.TerrainRangeSource = ' + TerrainRangeSource.toString()});
            requests = transferred = 0;
            const digests = await page.evaluate(async ({base, coords}) => {
                const api = window as unknown as {pmtiles: {PMTiles: typeof PMTiles}; TerrainRangeSource: typeof TerrainRangeSource};
                const source = new api.TerrainRangeSource(base + 'atlas.pmtiles');
                const reader = new api.pmtiles.PMTiles(source);
                await reader.getHeader();
                return Promise.all(coords.map(async ({x,y,z}) => {
                    const tile = await reader.getZxy(z,x,y);
                    if (!tile) throw Error('Missing archive tile');
                    const digest = await crypto.subtle.digest('SHA-256', tile.data);
                    return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2,'0')).join('');
                }));
            }, {base: url, coords: high.map(({x,y,z}) => ({x,y,z}))});
            assert.deepEqual(digests, high.map(tile => tile.sha));
            batched = {requests, bytes: transferred};
            assert.ok(requests < archived.requests && transferred <= archived.bytes);
            const source = new TerrainRangeSource(url + 'atlas.pmtiles');
            await assert.rejects(source.getBytes(0, 10, undefined, 'stale'), /archive changed/);
            await assert.rejects(new TerrainRangeSource(url + high[0].path).getBytes(0, 10), /Invalid terrain range/);
        } finally { await browser.close(); }
        console.log(JSON.stringify({ batched, sheet: sheet.id, tiles: tiles.length, original, archive: archive.length, sha256: hash(archive), cold: archived, warm, individual }));
    }
    finally {
        server.close();
        origin.close();
    }
}
