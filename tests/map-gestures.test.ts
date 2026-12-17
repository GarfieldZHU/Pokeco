import assert from 'node:assert/strict';
import test from 'node:test';
import { fieldViewScale, interpolateCamera, MapGestures, OverviewZoom, zoomCamera, type GestureCamera as Camera, type Point } from '../typescript/map-gestures.ts';

test('rapid taps open the first target after the focus animation moves it', () => {
  const gestures = new MapGestures<string>();
  gestures.start(1, [150, 100], 'mouse');
  assert.deepEqual(gestures.end(1, [150, 100], 100, () => 'johto'), { target: 'johto', double: false });
  gestures.start(1, [156, 100], 'mouse');
  assert.deepEqual(gestures.end(1, [156, 100], 300, () => 'kanto'), { target: 'johto', double: true });
});

test('blank double tap reaches the overview action, while separate taps use their own hits', () => {
  const gestures = new MapGestures<string>();
  const tap = (point: Point, time: number, target?: string) => {
    gestures.start(1, point, 'touch');
    return gestures.end(1, point, time, () => target);
  };
  assert.deepEqual(tap([10, 10], 100), { target: undefined, double: false });
  assert.deepEqual(tap([25, 17], 350, 'hoenn'), { target: undefined, double: true });
  assert.equal(tap([25, 17], 800, 'hoenn')?.double, false);
  assert.equal(tap([25, 17], 1250, 'paldea')?.double, false);
  assert.equal(tap([75, 50], 1300, 'kanto')?.double, false);
});

test('pan thresholds suppress taps, including a release beyond the last pointer move', () => {
  const gestures = new MapGestures<string>();
  gestures.start(1, [0, 0], 'mouse');
  assert.equal(gestures.move(1, [3, 0]), undefined);
  assert.deepEqual(gestures.move(1, [7, 4]), { before: [0, 0], after: [7, 4], factor: 1 });
  assert.deepEqual(gestures.move(1, [20, 5]), { before: [7, 4], after: [20, 5], factor: 1 });
  assert.equal(gestures.end(1, [20, 5], 150, assert.fail), undefined);
  gestures.start(7, [0, 0], 'touch');
  assert.equal(gestures.end(7, [12, 0], 200, assert.fail), undefined);
});

test('pinch changes midpoint and scale, then the remaining finger pans without a tap', () => {
  const gestures = new MapGestures<string>();
  gestures.start(1, [40, 80], 'touch');
  gestures.start(2, [80, 80], 'touch');
  assert.equal(gestures.start(3, [90, 80], 'touch'), false);
  assert.deepEqual(gestures.move(2, [100, 80]), { before: [60, 80], after: [70, 80], factor: 1.5 });
  assert.equal(gestures.end(2, [100, 80], 200, assert.fail), undefined);
  assert.deepEqual(gestures.move(1, [42, 84]), { before: [40, 80], after: [42, 84], factor: 1 });
  assert.equal(gestures.end(1, [42, 84], 250, assert.fail), undefined);
  assert.equal(gestures.active, false);
});

test('returning to overview during a pinch consumes remaining movement until the hands lift', () => {
  const gestures = new MapGestures<string>();
  gestures.start(1, [20, 20], 'touch');
  gestures.start(2, [50, 20], 'touch');
  gestures.suspend();
  assert.equal(gestures.move(2, [30, 20]), undefined);
  gestures.cancel(2);
  assert.equal(gestures.move(1, [10, 20]), undefined);
  assert.equal(gestures.end(1, [10, 20], 220, assert.fail), undefined);
  assert.equal(gestures.start(1, [10, 20], 'touch'), true);
  assert.equal(gestures.end(1, [10, 20], 300, () => 'johto')?.double, false);
});

test('a cancelled contact does not turn a later tap into a double tap', () => {
  const gestures = new MapGestures<string>();
  gestures.start(1, [18, 24], 'touch');
  gestures.end(1, [18, 24], 10, () => 'johto');
  gestures.start(1, [18, 24], 'touch');
  gestures.cancel(1);
  gestures.start(1, [18, 24], 'touch');
  assert.equal(gestures.end(1, [18, 24], 150, () => 'johto')?.double, false);
});

test('zoom keeps the same world point under the wheel cursor and moving pinch midpoint', () => {
  const viewport: Point = [1000, 600];
  const start: Camera = { focus: [500, 300], scale: 2 };
  const before: Point = [660, 240];
  const fit = 0.5;
  assert.deepEqual(zoomCamera(start, viewport, fit, before, before, 4), { focus: [580, 270], scale: 4 });
  assert.deepEqual(zoomCamera(start, viewport, fit, before, [700, 320], 4), { focus: [560, 230], scale: 4 });
});

test('small zooms below the floor require sustained intent and reverse cleanly', () => {
  const zoom = new OverviewZoom();
  assert.equal(zoom.update(0.9, 10), false);
  assert.equal(zoom.update(0.9, 50), false);
  assert.equal(zoom.update(0.9, 90), true);
  assert.equal(zoom.update(1.02, 100), false);
  assert.equal(zoom.update(0.9, 180), false);
  assert.equal(zoom.update(0.9, 800), false);
  assert.equal(zoom.update(0.8, 900), true);
  zoom.reset();
  assert.equal(zoom.update(0.99, 930), false);
});

test('camera easing starts and ends at exact frames with bounded monotone zoom', () => {
  const start: Camera = { focus: [10, 20], scale: 1 };
  const end: Camera = { focus: [50, 120], scale: 8 };
  assert.deepEqual(interpolateCamera(start, end, -0.2), start);
  const middle = interpolateCamera(start, end, 0.5);
  assert.ok(middle.focus[0] > 10 && middle.focus[0] < 50);
  assert.ok(middle.scale > 1 && middle.scale < 8);
  assert.deepEqual(interpolateCamera(start, end, 1.2), end);
});

test('field view limits magnification across device sizes and regional or local grids', () => {
  for (const viewport of [[360, 380], [1200, 620], [500, 270]] as const) {
    for (const [columns, rows] of [[768, 512], [96, 128]]) {
      const tileSize = 16;
      const fit = Math.min(viewport[0] / columns / tileSize, viewport[1] / rows / tileSize);
      const max = fieldViewScale(viewport, fit, tileSize);
      const cell = fit * max * tileSize;
      assert.ok(viewport[0] / cell >= 16 - 0.000001);
      assert.ok(viewport[1] / cell >= 12 - 0.000001);
      assert.ok(Math.min(Math.abs(viewport[0] / cell - 16), Math.abs(viewport[1] / cell - 12)) < 0.000001);
    }
  }
});
