import assert from 'node:assert/strict';
import test from 'node:test';
import { sheetInput } from '../scripts/sheet-input.ts';
import type { WorldSheetData } from '../typescript/world-sheets.ts';

test('Emerald hashes paint inputs including water route clearance but excluding route labels', () => {
  const style = { defaults: { coast: 4, contour: 3, route: 3, grain: 1 }, maps: {}, materials: {} };
  function hash(surf = 1, walk = 2, town = 3, coast = 4, label = 1) {
    const sheet = {
      edition: 'emerald', size: [10, 10], layers: [{ terrain: 'land', polygon: [[0, 0], [0, coast], [5, 5]] }],
      segments: [{ mode: 'surf', points: [[surf, 0], [9, 0]] }, { mode: 'walk', points: [[walk, 1], [4, 1]] }],
      places: [{ kind: 'route', cell: [label, 0] }, { kind: 'settlement', cell: [town, 1] }],
    };
    return sheetInput([{ id: 'emerald', sheet } as unknown as WorldSheetData], style, [], 'emerald').hash;
  }
  assert.notEqual(hash(), hash(7));
  assert.equal(hash(), hash(1, 2, 3, 4, 7));
  assert.notEqual(hash(), hash(1, 5));
  assert.notEqual(hash(), hash(1, 2, 6));
  assert.notEqual(hash(), hash(1, 2, 3, 8));
});
