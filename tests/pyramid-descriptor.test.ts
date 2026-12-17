import assert from 'node:assert/strict';
import test from 'node:test';
import { isSupportedPyramid } from '../typescript/sheet-texture.ts';

test('isSupportedPyramid validates data-driven pyramid descriptors independent of sheet ID', () => {
  assert.equal(isSupportedPyramid({ version: 1, tile: 512, pad: 16, levels: [1, 2, 4, 8] }), true);
  assert.equal(isSupportedPyramid({ version: 1, tile: 256, pad: 2, levels: [1, 2, 4] }), true);
  assert.equal(isSupportedPyramid(undefined), false);
  assert.equal(isSupportedPyramid({ version: 2, tile: 512, pad: 16, levels: [1, 2, 4, 8] }), false);
  assert.equal(isSupportedPyramid({ version: 1, tile: 0, pad: 16, levels: [1, 2, 4, 8] }), false);
  assert.equal(isSupportedPyramid({ version: 1, tile: 512, pad: -1, levels: [1, 2, 4, 8] }), false);
  assert.equal(isSupportedPyramid({ version: 1, tile: 512, pad: 16, levels: [2, 4, 8] }), false);
  assert.equal(isSupportedPyramid({ version: 1, tile: 512, pad: 16, levels: [1, 3, 6] }), false);
});
