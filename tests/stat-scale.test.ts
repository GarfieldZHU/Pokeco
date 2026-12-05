import assert from 'node:assert/strict';
import test from 'node:test';
import { STAT_BANDS, statRadius } from '../typescript/stat-scale.ts';

test('radar rings linearly interpolate within shared stat bands', () => {
  assert.deepEqual(STAT_BANDS.map(statRadius), STAT_BANDS.map((_, index) => index / (STAT_BANDS.length - 1)));
  assert.equal(statRadius(255), 1);
  assert.ok(Math.abs(statRadius(67.5) - (statRadius(55) + statRadius(80)) / 2) < 1e-12);
  assert.ok(statRadius(90) > 90 / 255);
  assert.ok(statRadius(250) > statRadius(180));
});
