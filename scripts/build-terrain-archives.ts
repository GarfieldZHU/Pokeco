import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readdir, readFile, writeFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { pathToFileURL } from 'node:url';
import { zxyToTileId } from 'pmtiles';
import type { WorldSheetData } from '../typescript/world-sheets.ts';

const hash = (bytes: Uint8Array) => createHash('sha256').update(bytes).digest('hex');

export async function writeTerrainArchives(directory: string) {
    const assets = pathToFileURL(directory + '/');
    const sheets: WorldSheetData[] = JSON.parse(await readFile(new URL('world-sheets.json', assets), 'utf8'));
    for (const sheet of sheets) {
        if (!sheet.pyramid) continue;
        const {archive} = await pack(sheet, assets);
        await writeFile(new URL('terrain/' + sheet.id + '/tiles.pmtiles', assets), archive);
    }
}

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
export async function pack(sheet: WorldSheetData, assets: URL) {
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
    const metadata = gzipSync(JSON.stringify({ name: `Pokéco ${sheet.id}`, format: 'webp', pokeco: { coordinates: 'planar-cell', sheet: sheet.id, size: sheet.sheet.size, tile: tileSize, pad: sheet.pyramid!.pad, offsetZoom } }));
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
