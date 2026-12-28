import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { approach, roadId, survey, validateRoadStyle, type RoadStyle } from '../typescript/road-model.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';

const sheet: RegionalSheet = {
  size: [30, 20],
  regions: ['johto'],
  edition: 'test',
  chunk_size: 16,
  dive_points: [],
  places: [],
  layers: [
    {
      terrain: 'land',
      polygon: [
        [0, 0],
        [30, 0],
        [30, 20],
        [0, 20],
      ],
    },
    {
      terrain: 'snow',
      polygon: [
        [4, 0],
        [8, 0],
        [8, 20],
        [4, 20],
      ],
    },
    {
      terrain: 'water',
      polygon: [
        [10, 0],
        [13, 0],
        [13, 20],
        [10, 20],
      ],
    },
  ],
  segments: [
    {
      feature: 'johto/route-29',
      mode: 'walk',
      points: [
        [1, 5],
        [15, 5],
        [15, 9],
      ],
    },
  ],
};

test('surface runs conserve arclength, corners, endpoints and graph identities', () => {
  const before = structuredClone(sheet);
  const runs = survey(sheet).runs(sheet.segments[0]);
  assert.equal(runs[0].start, 0);
  assert.equal(runs.at(-1)!.end, 18);
  assert.deepEqual(runs[0].points[0], [1, 5]);
  assert.deepEqual(runs.at(-1)!.points.at(-1), [15, 9]);
  assert.ok(runs.some((r) => r.material === 'snow'));
  assert.ok(runs.some((r) => r.fallback && r.width === 0.45));
  for (const [i, run] of runs.entries()) {
    assert.ok(run.end > run.start);
    if (!i) continue;
    assert.equal(run.start, runs[i - 1].end);
    assert.deepEqual(run.points[0], runs[i - 1].points.at(-1));
  }
  assert.deepEqual(sheet, before);
  for (const mode of ['surf', 'cave', 'portal', 'ferry', 'rail', 'cable_car'] as const)
    assert.deepEqual(survey(sheet).runs({ ...sheet.segments[0], mode }), []);
});

test('scoped style rejects bad dimensions, materials and unknown targets', () => {
  const validate = (s: unknown) => validateRoadStyle(s as RoadStyle, [{ id: 'hgss', sheet }]);
  validate({
    sheets: { hgss: { width: 1.25 } },
    features: { 'johto/route-29': { material: 'gravel' } },
    segments: { [roadId(sheet.segments[0])]: { color: '#ABCDEF' } },
  });
  for (const bad of [
    null,
    [],
    { sheets: null },
    { mode: 'foo' },
    { width: Infinity },
    { width: NaN },
    { width: 0 },
    { density: -1 },
    { shoulder: 0.5 },
    { material: 'ocean' },
    { color: 'blue' },
    { features: { bad: {} } },
    { segments: { 'johto/route-29': {} } },
    { sheets: { hgss: { mode: 'legacy' } } },
  ])
    assert.throws(() => validate(bad));
});

test('reviewed HGSS spurs end at front doors and never enter other footprints', () => {
  const { towns } = JSON.parse(readFileSync('data/world/town-buildings.json', 'utf8')) as {
    towns: TownExterior[];
  };
  let count = 0;
  for (const t of towns)
    for (const b of t.buildings) {
      const x = b.center[0],
        y = b.center[1] + b.size[1] / 2;
      const path = approach(b.id, [x, y]);
      if (!path.length) continue;
      count++;
      assert.deepEqual(path.at(-1), [x, y]);
      assert.equal(path.at(-2)![0], x);
      assert.ok(path.at(-2)![1] > y);
      for (const [i, [u, v]] of path.slice(1).entries()) {
        const [a, c] = path[i];
        assert.ok(u === a || v === c);
        for (const other of t.buildings) {
          if (other === b && i === path.length - 2) continue;
          const [p, q] = other.center;
          assert.ok(
            Math.abs((u + a) / 2 - p) >= Math.abs(u - a) / 2 + other.size[0] / 2 + 0.34 ||
              Math.abs((v + c) / 2 - q) >= Math.abs(v - c) / 2 + other.size[1] / 2 + 0.34,
            b.id + ' -> ' + other.id,
          );
        }
      }
    }
  assert.equal(count, 14);
});
