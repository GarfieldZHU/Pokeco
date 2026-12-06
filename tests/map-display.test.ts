import assert from 'node:assert/strict';
import test from 'node:test';
import { scaleBar, worldRegionOutlineOpacity, worldTownMarkerOpacity } from '../typescript/map-display.ts';

test('world town markers share one overview, regional, and close-up scale policy', () => {
  assert.equal(worldTownMarkerOpacity(1), 0);
  assert.ok(worldTownMarkerOpacity(1.8) > 0 && worldTownMarkerOpacity(1.8) < 1);
  assert.equal(worldTownMarkerOpacity(3), 1);
  assert.ok(worldTownMarkerOpacity(12) > 0 && worldTownMarkerOpacity(12) < 1);
  assert.equal(worldTownMarkerOpacity(15), 0);
  assert.equal(worldTownMarkerOpacity(80), 0);
});

test('the scale uses readable distances and fits its CSS width at every scale', () => {
  assert.deepEqual(scaleBar(0.5), { distance: 100, width: 50 });
  assert.deepEqual(scaleBar(3), { distance: 20, width: 60 });
  assert.deepEqual(scaleBar(14), { distance: 5, width: 70 });
  assert.deepEqual(scaleBar(120), { distance: 0.5, width: 60 });
  assert.equal(scaleBar(0), undefined);
  for (const pixels of [0.07, 0.2, 0.575, 1, 2.5, 9.5, 61, 300]) {
    const bar = scaleBar(pixels)!;
    assert.ok(bar.width > 0 && bar.width <= 86);
    assert.equal(bar.width, bar.distance * pixels);
  }
});

test('region highlights remain visible at overview scale and clear the close coastlines', () => {
  assert.equal(worldRegionOutlineOpacity(1), 1);
  assert.equal(worldRegionOutlineOpacity(4.5), 1);
  assert.equal(worldRegionOutlineOpacity(6.25), .5);
  assert.equal(worldRegionOutlineOpacity(8), 0);
});
