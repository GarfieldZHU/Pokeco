import test from 'node:test';
import assert from 'node:assert/strict';
import { rasterMaterials, waterField, semanticField } from '../scripts/build-terrain-fields.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
const profile = { coast: 0, contour: 0, route: 0, grain: 1 };
const sheet: RegionalSheet = { size: [32, 32], chunk_size: 16, regions: ['test'], edition: 'test', places: [], segments: [], dive_points: [], layers: [
        { terrain: 'land', polygon: [[8, 0], [32, 0], [32, 32], [8, 32]] },
        { terrain: 'water', polygon: [[12, 4], [22, 4], [22, 28], [12, 28]] },
        { terrain: 'waterfall', polygon: [[14, 10], [20, 10], [20, 18], [14, 18]] },
        { terrain: 'forest', polygon: [[25, 3], [30, 3], [30, 12], [25, 12]] },
    ] };
test('field uses authored painter order, lossless material IDs and eroded wet/fall coverage', () => {
    const ids = rasterMaterials(sheet, profile, { width: 32, height: 32, x: 0, y: 0, density: 1 });
    assert.deepEqual([[2, 2], [10, 2], [13, 8], [17, 13], [27, 8]].map(([x, y]) => ids[y * 32 + x]), [0, 7, 2, 6, 8]);
    const mask = waterField(sheet, profile);
    const sample = (x: number, y: number) => [...mask.subarray((y * 32 + x) * 3, (y * 32 + x) * 3 + 3)];
    assert.deepEqual(sample(10, 8), [0, 0, 0]);
    assert.deepEqual(sample(12, 8), [0, 0, 0]); // shore eroded
    assert.deepEqual(sample(17, 13), [255, 255, 255]);
    assert.deepEqual(sample(13, 20), [170, 0, 170]);
});
test('semantic field is deterministic and overlapping chunks share categorical and continuous channels', () => {
    const a = semanticField(sheet, profile, { x: 0, y: 0, size: 16, density: 4 });
    const b = semanticField(sheet, profile, { x: 8, y: 0, size: 16, density: 4 });
    assert.deepEqual(a, semanticField(sheet, profile, { x: 0, y: 0, size: 16, density: 4 }));
    for (let y = 0; y < 64; y++)
        for (let x = 32; x < 64; x++) {
            assert.deepEqual(a.subarray((y * 64 + x) * 4, (y * 64 + x) * 4 + 4), b.subarray((y * 64 + x - 32) * 4, (y * 64 + x - 32) * 4 + 4));
        }
});
