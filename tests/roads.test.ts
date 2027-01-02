import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { ferryLandings } from '../typescript/map-lines.ts';
import { laneElbows, approach, roadId, survey, validateRoadStyle, type RoadStyle } from '../typescript/road-model.ts';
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

test('Unova bridge structure and wet deck width survive road generation and customization', () => {
  const { runs } = survey({ ...sheet, layers: [] });
  for (const [feature, structure] of [
    ['skyarrow-bridge', 'suspension'], ['driftveil-drawbridge', 'lift'],
    ['tubeline-bridge', 'tube'], ['village-bridge', 'masonry'], ['marvelous-bridge', 'arch'],
  ]) {
    const route = { feature: 'unova/' + feature, mode: 'walk', points: [[11, 9], [21, 9]] } as const;
    for (const points of [route.points, [...route.points].reverse()]) {
      const [part] = runs({ ...route, points });
      assert.equal(part.structure, structure);
      assert.equal(part.material, structure === 'masonry' ? 'stone' : 'steel');
      assert.equal(part.fallback, false);
      assert.ok(part.width > 1);
      assert.equal(runs({ ...route, points }, { color: '#123456' })[0].color, '#123456');
    }
  }
  assert.equal(runs({ feature: 'hoenn/route-119-bridge', mode: 'walk', points: [[1, 1], [9, 1]] })[0].material, 'wood');
});

test('S.S. Aqua berths follow the two clipped ends without changing the ferry path', () => {
  const points = [[77,201], [77,207], [82,207], [82,466], [616,466], [616,319], [616,316]] as const;
  const ferry = { feature: 'johto/ss-aqua', mode: 'ferry', offshore_only: true, points } as const;
  const landings = (segment: RegionalSheet['segments'][number]) =>
    ferryLandings({ ...sheet, segments: [segment] }).map((s) => s.points);
  assert.deepEqual(landings(ferry), [[points[0], points[1]], [[616,315], points[5]]]);
  assert.deepEqual(landings({ ...ferry, points: [...points].reverse() }), [[[616,315], points[5]], [points[0], points[1]]]);
  assert.deepEqual(landings({ ...ferry, points: [[75,201], ...points.slice(1)] })[0][0], [75,201]);
  assert.deepEqual(landings({ ...ferry, offshore_only: false }), []);
  assert.deepEqual(landings({ ...ferry, feature: 'other/ferry' }), []);
  assert.deepEqual(landings({ ...ferry, mode: 'walk' }), []);
});

test('street elbows join separate legs without extending a door or an unrelated street', () => {
  const legs: [number, number][][] = [[[0,0],[0,1]], [[2,1],[0,1]], [[4,3],[4,4]]];
  assert.deepEqual(laneElbows('test', legs), [[[0,.5],[0,1],[1,1]]]);
  assert.deepEqual(laneElbows('sinnoh/canalave-city', legs), laneElbows('test', legs));
  const library: [number, number][][] = [[[-16,-4.5],[-16,0]]];
  assert.deepEqual(laneElbows('test', library), []);
  assert.deepEqual(laneElbows('sinnoh/canalave-city', library)[0].at(-1), [-15.235,.765]);
});

test('the station frontage stays on the shared Lumiose avenue past Prism Tower', () => {
  const towns = JSON.parse(readFileSync('data/world/town-buildings.json','utf8')).towns as TownExterior[];
  const town = towns.find(t => t.townId === 'kalos/lumiose-city')!;
  const road = {feature:'kalos/lumiose-station', mode:'walk', points:[[448,267],[473,267],[473,264]]} as const;
  const runs = survey({...sheet, layers:[{terrain:'city',polygon:[[400,200],[500,200],[500,300],[400,300]]}]},
    [{...town,center:[448.5,267.5]}]).runs(road);
  assert.deepEqual(runs[0].points.slice(0,2),[[448,267],[456,267]]);
  assert.deepEqual(runs.at(-1)!.points.at(-1),[473,265.5]);
  assert.equal(road.points.length,3);
});
