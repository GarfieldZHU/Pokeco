import assert from 'node:assert/strict';
import test from 'node:test';
import { cameraFit, constrainCamera, projectPoint, unprojectPoint } from '../typescript/map-camera.ts';
import { containsPoint, nearestPlace } from '../typescript/map-hit-testing.ts';

test('camera projection and limits round-trip at narrow and desktop scales', () => {
  for (const viewport of [[340, 450], [1000, 700]] as const) {
    const size = [1440, 930] as const;
    const fit = cameraFit(viewport, size);
    const camera = constrainCamera({ focus: [720, 465], scale: 7 }, size, viewport, fit, 30);
    const point = [800, 300] as const;
    const screen = projectPoint(point, camera.focus, viewport, fit * camera.scale);
    assert.ok(unprojectPoint(screen, camera.focus, viewport, fit * camera.scale).every((value, index) => Math.abs(value - point[index]) < 1e-9));
    const limited = constrainCamera({ focus: [-1e3, 1e3], scale: 100 }, size, viewport, fit, 30);
    assert.equal(limited.scale, 30);
    assert.ok(limited.focus[0] > -100 && limited.focus[1] < 1000);
  }
});

test('place hit testing preserves priority, zoom filtering, viewport clipping and tie order', () => {
  const town = { key: 'town', point: [5, 5] as const, record: { kind: 'town' } };
  const route = { key: 'route', point: [4, 5] as const, record: { kind: 'route' } };
  const tie = { ...route, key: 'tie' };
  const hit = { distance: 64 };
  const visible = () => true;
  assert.equal(nearestPlace([town, route, tie], [4, 5], 8, hit, visible, true, false, undefined).place, route);
  assert.equal(nearestPlace([town, route], [4, 5], 8, hit, visible, true, true, undefined).place, town);
  assert.equal(nearestPlace([town, route], [4, 5], 8, hit, visible, false, true, 'route').place, route);
  assert.equal(nearestPlace([town, route], [4, 5], 8, hit, visible, true, false, undefined, [5, 0, 10, 10]).place, town);
  assert.ok(containsPoint({ x: 2, y: 3, width: 4, height: 5 }, [6, 8]));
});
