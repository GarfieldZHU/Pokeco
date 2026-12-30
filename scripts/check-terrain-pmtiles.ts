import { chromium } from 'playwright';
import { TerrainRangeSource } from './terrain-range-source.ts';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { once } from 'node:events';
import { readdir, readFile, mkdir, writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { gzipSync } from 'node:zlib';
import { resolve } from 'node:path';
import { PMTiles, zxyToTileId } from 'pmtiles';
import type { WorldSheetData } from '../typescript/world-sheets.ts';
// PMTiles v3 planar prototype: use only the existing immutable padded WebPs.
// https://github.com/protomaps/PMTiles/blob/main/spec/v3/spec.md
const dist = new URL('../dist/', import.meta.url);
const release = JSON.parse(await readFile(new URL('release.json', dist), 'utf8'));
const assets = new URL(release.assets + '/', dist);
const sheets = JSON.parse(await readFile(new URL('world-sheets.json', assets), 'utf8')) as WorldSheetData[];
const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');
const output = process.argv[2];
const varint = (value: number, out: number[]) => {
    while (value >= 128) {
        out.push(value % 128 + 128);
        value = Math.floor(value / 128);
    }
    out.push(value);
};
type Tile = {
    path: string;
    z: number;
    x: number;
    y: number;
    id: number;
    bytes: Buffer;
    sha: string;
    offset: number;
};
async function pack(sheet: WorldSheetData) {
    const tileSize = sheet.pyramid!.tile;
    const root = new URL(`terrain/${sheet.id}/`, assets);
    const offsetZoom = Math.ceil(Math.log2(Math.max(...sheet.sheet.size) / tileSize));
    const tiles: Tile[] = [];
    for (const path of await readdir(root, { recursive: true })) {
        const match = /^(?:closeup\/)?(2|4|8|16|32)\/(\d+)-(\d+)\.webp$/.exec(path);
        if (!match)
            continue;
        const level = Number(match[1]), x = Number(match[2]) / tileSize, y = Number(match[3]) / tileSize, z = offsetZoom + Math.log2(level);
        assert.ok(Number.isInteger(x) && Number.isInteger(y) && x < 2 ** z && y < 2 ** z);
        const bytes = await readFile(new URL(path, root));
        tiles.push({ path, z, x, y, id: zxyToTileId(z, x, y), bytes, sha: hash(bytes), offset: 0 });
    }
    tiles.sort((a, b) => a.id - b.id);
    assert.equal(new Set(tiles.map(t => t.id)).size, tiles.length);
    const content: Buffer[] = [];
    const offsets = new Map<string, number>();
    let total = 0;
    for (const tile of tiles) {
        const found = offsets.get(tile.sha);
        if (found !== undefined)
            tile.offset = found;
        else {
            tile.offset = total;
            offsets.set(tile.sha, total);
            content.push(tile.bytes);
            total += tile.bytes.length;
        }
    }
    const dir: number[] = [];
    varint(tiles.length, dir);
    let previousId = 0;
    for (const tile of tiles) {
        varint(tile.id - previousId, dir);
        previousId = tile.id;
    }
    for (const tile of tiles)
        varint(1, dir);
    for (const tile of tiles)
        varint(tile.bytes.length, dir);
    for (const [i, tile] of tiles.entries())
        varint(i && tile.offset === tiles[i - 1].offset + tiles[i - 1].bytes.length ? 0 : tile.offset + 1, dir);
    const rootDirectory = gzipSync(Uint8Array.from(dir));
    assert.ok(rootDirectory.length + 127 <= 16384);
    const metadata = gzipSync(JSON.stringify({ name: `Pokéco ${sheet.id}`, format: 'webp', pokeco: { coordinates: 'planar-cell', sheet: sheet.id, size: sheet.sheet.size, tile: tileSize, pad: sheet.pyramid!.pad, offsetZoom, release: release.assets } }));
    const header = Buffer.alloc(127);
    header.write('PMTiles');
    header[7] = 3;
    const values = [127, rootDirectory.length, 127 + rootDirectory.length, metadata.length, 127 + rootDirectory.length + metadata.length, 0, 127 + rootDirectory.length + metadata.length, total, tiles.length, tiles.length, content.length];
    for (const [i, n] of values.entries())
        header.writeBigUInt64LE(BigInt(n), 8 + i * 8);
    // Geographic positions are deliberately zero: this archive uses planar fictional coordinates.
    header[96] = 1;
    header[97] = 2;
    header[98] = 1;
    header[99] = 4;
    header[100] = tiles[0].z;
    header[101] = tiles.at(-1)!.z;
    header[118] = header[100];
    return { tiles, archive: Buffer.concat([header, rootDirectory, metadata, ...content]), original: tiles.reduce((sum, t) => sum + t.bytes.length, 0) };
}
for (const sheet of sheets.filter(s => s.pyramid)) {
    const { tiles, archive, original } = await pack(sheet);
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
