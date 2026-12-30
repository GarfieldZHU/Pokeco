import type { MapOverrideV1 } from '../typescript/map-override.ts';
import type { RegionalSheet } from '../typescript/regional.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';

export const GOLDEN_SHEET: RegionalSheet = {
  edition: 'Golden Parity Edition',
  regions: ['johto'],
  size: [24, 24],
  chunk_size: 16,
  layers: [
    { terrain: 'land', polygon: [[2, 2], [22, 2], [22, 22], [2, 22]] },
    { terrain: 'water', polygon: [[10, 10], [16, 10], [16, 16], [10, 16]] },
    { terrain: 'mountain', polygon: [[3, 14], [7, 14], [7, 18], [3, 18]] },
    { terrain: 'city', polygon: [[4, 4], [9, 4], [9, 8], [4, 8]] },
  ],
  places: [
    { id: 'johto/new-bark-town', kind: 'settlement', name: '若叶镇', en: 'New Bark Town', cell: [6, 6], url: '' },
    { id: 'johto/cherrygrove-city', kind: 'settlement', name: '吉花市', en: 'Cherrygrove City', cell: [18, 6], url: '' },
  ],
  segments: [
    { feature: 'johto/route-29', mode: 'walk', points: [[6, 6], [12, 6], [18, 6]] },
  ],
  dive_points: [],
};

export const GOLDEN_TOWNS: TownExterior[] = [
  {
    sheetId: 'golden',
    townId: 'johto/new-bark-town',
    center: [6, 6],
    world: [100, 100],
    cell: 1,
    paths: [],
    buildings: [
      {
        id: 'johto/elm-lab',
        kind: 'lab',
        center: [1, 0],
        size: [2, 2],
        source: 'golden',
        names: { zh: '空木研究所', en: "Elm's Lab" },
      },
    ],
  },
];

export const GOLDEN_OVERRIDE: MapOverrideV1 = {
  schemaVersion: 1,
  sheetId: 'golden',
  buildingTypes: [
    {
      id: 'marina',
      names: { zh: '水上码头', en: 'Marina' },
      defaultSize: [3, 2],
      defaultColor: '#3f8ea8',
      roofKind: 'lab',
      allowedTerrains: ['water', 'shallows', 'land'],
    },
  ],
  places: [
    { op: 'move', id: 'johto/new-bark-town', cell: [7, 6] },
    { op: 'add', id: 'johto/harbor', cell: [11, 9], kind: 'landmark', names: { zh: '海港', en: 'Harbor' } },
    { op: 'remove', id: 'johto/cherrygrove-city' },
  ],
  routes: [
    { op: 'update', id: 'johto/route-29', segmentIndex: 0, mode: 'bike', points: [[7, 6], [12, 6], [18, 6]] },
    { op: 'add', id: 'johto/ferry-1', mode: 'ferry', points: [[11, 9], [14, 9], [14, 14]] },
  ],
  buildings: [
    { op: 'move', id: 'johto/elm-lab', center: [8, 6] },
    {
      op: 'add',
      id: 'johto/east-marina',
      townId: 'johto/new-bark-town',
      category: 'marina',
      names: { zh: '东码头', en: 'East Marina' },
      center: [13, 13],
      size: [3, 2],
      roofColor: '#3f8ea8',
    },
    {
      op: 'add',
      id: 'golden/standalone-lighthouse',
      category: 'marina',
      names: { zh: '海岸灯塔', en: 'Coast Lighthouse' },
      center: [19, 10],
      size: [3, 2],
      roofColor: '#e0c068',
    },
  ],
};
