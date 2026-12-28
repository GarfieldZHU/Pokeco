import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checkInlandWater } from '../scripts/inland-water.ts';

const lake = { layers: [{ terrain: 'lake', polygon: [[4,4],[12,4],[12,12],[4,12]] }] } as const;
for (const scale of [1, 8]) {
  test('closed lake with an island at scale ' + scale, () => {
    const basin = (x: number, y: number) => x >= 4 * scale && x < 12 * scale &&
      y >= 4 * scale && y < 12 * scale && Math.hypot(x - 8 * scale, y - 8 * scale) > scale;
    checkInlandWater(lake, scale, (x, y) => basin(x, y) || x === 2 * scale);
    assert.throws(() => checkInlandWater(lake, scale,
      (x, y) => basin(x, y) || (x <= 4 * scale && y === 7 * scale)), /Open lake shore/);
    assert.throws(() => checkInlandWater(lake, scale, () => false), /Dry lake/);
  });
}
