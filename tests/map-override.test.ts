import assert from 'node:assert/strict';
import test from 'node:test';
import {
  applyMapOverride,
  checkBuildingPlacement,
  terrainAtCell,
  type EditorBuilding,
  type MapOverrideV1,
} from '../typescript/map-override.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';

const sampleSheet: RegionalSheet = {
  edition: 'Sample Edition',
  regions: ['johto'],
  size: [20, 20],
  chunk_size: 16,
  layers: [
    { terrain: 'land', polygon: [[2, 2], [18, 2], [18, 18], [2, 18]] },
    { terrain: 'water', polygon: [[10, 10], [16, 10], [16, 16], [10, 16]] },
    { terrain: 'mountain', polygon: [[3, 12], [7, 12], [7, 16], [3, 16]] },
  ],
  places: [
    { id: 'johto/new-bark-town', kind: 'settlement', name: '若叶镇', en: 'New Bark Town', cell: [5, 5], url: '' },
  ],
  segments: [
    { feature: 'johto/route-29', mode: 'walk', points: [[5, 5], [9, 5]] },
  ],
  dive_points: [],
};

const existing: EditorBuilding[] = [
  {
    id: 'johto/elm-lab',
    sheetId: 'sample',
    townId: 'johto/new-bark-town',
    category: 'lab',
    kind: 'lab',
    names: { zh: '空木研究所', en: "Elm's Lab" },
    center: [6, 5],
    size: [2, 2],
    source: 'sample',
    builtIn: true,
  },
];

test('checkBuildingPlacement detects water, mountain, out-of-bounds, and building overlaps (Red-Alert style)', () => {
  assert.equal(terrainAtCell(sampleSheet, 0, 0), 'ocean');
  assert.equal(terrainAtCell(sampleSheet, 5, 5), 'land');
  assert.equal(terrainAtCell(sampleSheet, 12, 12), 'water');
  assert.equal(terrainAtCell(sampleSheet, 4, 14), 'mountain');

  // Valid land placement away from existing building
  const ok = checkBuildingPlacement(sampleSheet, existing, { center: [12, 5], size: [2, 2] });
  assert.equal(ok.valid, true);
  assert.ok(ok.cells.every(c => c.status === 'ok'));

  // Blocked by water
  const waterHit = checkBuildingPlacement(sampleSheet, existing, { center: [12, 12], size: [2, 2] });
  assert.equal(waterHit.valid, false);
  assert.ok(waterHit.cells.some(c => c.status === 'terrain' && c.terrain === 'water'));

  // Blocked by mountain
  const mtnHit = checkBuildingPlacement(sampleSheet, existing, { center: [5, 14], size: [2, 2] });
  assert.equal(mtnHit.valid, false);
  assert.ok(mtnHit.cells.some(c => c.status === 'terrain' && c.terrain === 'mountain'));

  // Blocked by existing building overlap
  const overlapHit = checkBuildingPlacement(sampleSheet, existing, { center: [6.5, 5], size: [2, 2] });
  assert.equal(overlapHit.valid, false);
  assert.ok(overlapHit.cells.some(c => c.status === 'building' && c.blocker === 'johto/elm-lab'));

  // Disabling collision allows placing on water/overlap freely
  const free = checkBuildingPlacement(sampleSheet, existing, { center: [12, 12], size: [2, 2] }, { enabled: false });
  assert.equal(free.valid, true);

  // Custom building type allowing water terrain (e.g. pier / marina)
  const pier = checkBuildingPlacement(sampleSheet, existing, {
    center: [12, 12], size: [2, 2], allowedTerrains: ['water', 'shallows', 'land'],
  });
  assert.equal(pier.valid, true);
});

test('applyMapOverride applies incremental place, route, building, and custom buildingType patches immutably', () => {
  const towns: TownExterior[] = [
    {
      sheetId: 'sample',
      townId: 'johto/new-bark-town',
      center: [5, 5],
      world: [100, 100],
      cell: 1,
      paths: [],
      buildings: [
        { id: 'johto/elm-lab', kind: 'lab', center: [1, 0], size: [2, 2], source: 'sample', names: { zh: '空木研究所', en: "Elm's Lab" } },
      ],
    },
  ];
  const override: MapOverrideV1 = {
    schemaVersion: 1,
    sheetId: 'sample',
    buildingTypes: [
      { id: 'lighthouse', names: { zh: '灯塔', en: 'Lighthouse' }, defaultSize: [3, 3], defaultColor: '#e0c068', roofKind: 'lab' },
    ],
    places: [
      { op: 'move', id: 'johto/new-bark-town', cell: [6, 6] },
      { op: 'add', id: 'johto/pier', cell: [10, 8], kind: 'landmark', names: { zh: '码头', en: 'Pier' } },
    ],
    routes: [
      { op: 'update', id: 'johto/route-29', segmentIndex: 0, mode: 'bike', points: [[6, 6], [9, 6]] },
      { op: 'add', id: 'johto/water-ferry', mode: 'ferry', points: [[10, 8], [14, 12]] },
    ],
    buildings: [
      { op: 'move', id: 'johto/elm-lab', center: [8, 6] },
      { op: 'add', id: 'johto/glitter-beacon', townId: 'johto/new-bark-town', category: 'lighthouse', names: { zh: '浅葱灯塔', en: 'Glitter Lighthouse' }, center: [12, 5], size: [3, 3], roofColor: '#e0c068' },
    ],
  };

  const result = applyMapOverride('sample', sampleSheet, towns, override);
  // Original source sheet remains untouched
  assert.deepEqual(sampleSheet.places[0].cell, [5, 5]);
  assert.equal(sampleSheet.segments.length, 1);
  assert.equal(sampleSheet.segments[0].mode, 'walk');

  // Merged output contains all overrides
  assert.deepEqual(result.sheet.places.find(p => p.id === 'johto/new-bark-town')?.cell, [6, 6]);
  assert.equal(result.sheet.places.length, 2);
  assert.equal(result.sheet.segments[0].mode, 'bike');
  assert.equal(result.sheet.segments.length, 2);
  assert.ok(result.buildingTypes.some(t => t.id === 'lighthouse'));
  assert.equal(result.buildings.length, 2);
  assert.deepEqual(result.buildings.find(b => b.id === 'johto/elm-lab')?.center, [8, 6]);
});
