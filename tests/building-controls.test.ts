import assert from 'node:assert/strict';
import test from 'node:test';
import { BuildingRegistry } from '../typescript/building-controls.ts';
import type { TownExterior } from '../typescript/town-buildings.ts';

const sampleTowns: TownExterior[] = [
  {
    sheetId: 'hgss',
    townId: 'johto/new-bark-town',
    center: [316, 334],
    world: [600, 400],
    cell: 1,
    paths: [[[0, 0], [4, 0]]],
    buildings: [
      { id: 'johto/elm-lab', kind: 'lab', center: [0, -2], size: [4, 3], source: 'hgss', names: { zh: '空木研究所', en: "Elm's Lab", ja: 'ウツギけんきゅうじょ' } },
      { id: 'johto/player-house', kind: 'house', center: [5, -1], size: [3, 3], source: 'hgss', names: { zh: '主角的家', en: "Player's House", ja: 'しゅじんこうのいえ' } },
    ],
  },
];

test('BuildingRegistry supports category toggles, patch/add/remove/reset, atomic rollback, and instance isolation', () => {
  const regA = new BuildingRegistry([{ id: 'hgss', size: [768, 512] }], sampleTowns);
  const regB = new BuildingRegistry([{ id: 'hgss', size: [768, 512] }], sampleTowns);

  // 12 standard categories default to visible per view
  assert.equal(regA.listCategories('world').length, 12);
  assert.ok(regA.listCategories('world').every(c => c.visible));

  // Hide houses in world view only
  assert.equal(regA.setCategoryVisibility('world', 'house', false), true);
  assert.equal(regA.isCategoryVisible('world', 'house'), false);
  assert.equal(regA.isCategoryVisible('region:hgss', 'house'), true);
  assert.deepEqual(regA.visibleBuildings('hgss', 'world').map(b => b.ref.id), ['johto/elm-lab']);
  assert.equal(regA.listBuildings('hgss').length, 2); // listBuildings includes hidden entries

  // Patch built-in style & move position
  const labKey = { sheetId: 'hgss', ref: { namespace: 'pokeco', id: 'johto/elm-lab' } };
  const touched = regA.updateBuildings([
    { op: 'patch', key: labKey, changes: { style: { roofColor: '#3276A8' }, center: [318, 332] } },
  ]);
  assert.deepEqual(touched, ['hgss']);
  const patchedLab = regA.listBuildings('hgss').find(b => b.ref.id === 'johto/elm-lab')!;
  assert.equal(patchedLab.style?.roofColor, '#3276A8');
  assert.equal(patchedLab.style?.assetId, 'lab'); // merged, not wiped
  assert.deepEqual(patchedLab.center, [318, 332]);

  // Isolated from second registry instance
  assert.equal(regB.listBuildings('hgss').find(b => b.ref.id === 'johto/elm-lab')!.style?.roofColor, undefined);

  // Add host building & remove it
  const customKey = { sheetId: 'hgss', ref: { namespace: 'host', id: 'custom-post' } };
  regA.updateBuildings([{
    op: 'add',
    building: {
      ...customKey,
      category: 'center',
      names: { zh: '临时站点', en: 'Field Post' },
      center: [320, 335],
      size: [3, 3],
      entrances: [[0, 1.5]],
      style: { assetId: 'center', roofColor: '#BD5E64' },
    },
  }]);
  assert.equal(regA.listBuildings('hgss').length, 3);

  // Atomic rollback: invalid second change must leave state untouched
  assert.throws(() => regA.updateBuildings([
    { op: 'remove', key: customKey },
    { op: 'patch', key: labKey, changes: { style: { roofColor: 'not-a-hex' } } },
  ]), /Invalid building style/);
  assert.equal(regA.listBuildings('hgss').length, 3);

  // Built-ins cannot be removed, only hidden or reset
  assert.throws(() => regA.updateBuildings([{ op: 'remove', key: labKey }]), /host-added/);
  regA.updateBuildings([{ op: 'reset', key: labKey }, { op: 'remove', key: customKey }]);
  assert.equal(regA.listBuildings('hgss').length, 2);
  assert.equal(regA.listBuildings('hgss').find(b => b.ref.id === 'johto/elm-lab')!.style?.roofColor, undefined);
});

test('HGSS artwork has independent IDs and style swaps preserve geometry and category', async () => {
  const { hasLandmark } = await import('../typescript/town-buildings.ts');
  const { readFile } = await import('node:fs/promises');
  const inventory = JSON.parse(await readFile(new URL('../data/world/town-buildings.json', import.meta.url), 'utf8')) as {
    towns: TownExterior[]; sources: Record<string, string>;
  };
  const buildings = inventory.towns.filter(t => t.sheetId === 'hgss').flatMap(t => t.buildings);
  const ids = new Set(buildings.map(b => b.id));
  assert.equal(ids.size, buildings.length);
  assert.equal(ids.has('kanto/pokemon-tower'), false);
  assert.ok(hasLandmark('kanto/pokemon-tower'));
  for (const b of buildings) {
    assert.ok(inventory.sources[b.source], b.id);
    if (b.kind === 'gym') assert.ok(hasLandmark(b.id), b.id);
  }
  for (const id of ['johto/bell-tower', 'johto/burned-tower', 'johto/slowpoke-well', 'johto/sprout-tower',
    'kanto/lavender-radio-tower', 'kanto/soul-house', 'johto/goldenrod-department-store', 'kanto/celadon-department-store']) {
    assert.ok(ids.has(id) && hasLandmark(id), id);
  }
  const town = sampleTowns[0];
  const registry = new BuildingRegistry([{ id: 'hgss', size: [768, 512] }], [{
    ...town, buildings: [{ ...town.buildings[0], assetId: 'johto/elm-lab' }],
  }]);
  const [before] = registry.listBuildings('hgss');
  const style = { assetId: 'kanto/pokemon-tower' };
  registry.updateBuildings([{ op: 'patch', key: { sheetId: 'hgss', ref: before.ref }, changes: { style } }]);
  assert.deepEqual(registry.listBuildings('hgss'), [{ ...before, style }]);
});

test('facade lights validate atomically and do not share mutable arrays with callers', () => {
  const reg = new BuildingRegistry([{ id:'hgss', size:[768,512] }], sampleTowns);
  const key = { sheetId:'hgss', ref:{ namespace:'pokeco', id:'johto/elm-lab' } };
  const current = () => reg.listBuildings('hgss').find(b => b.ref.id === key.ref.id)!.style!.lights;
  const patch = (lights: import('../typescript/atlas-types.ts').ExteriorStyle['lights']) =>
    reg.updateBuildings([{ op:'patch', key, changes:{ style:{lights} } }]);
  const point: [number,number] = [.2,.75];
  patch([{at:point}]);
  point[0] = 99;
  assert.deepEqual(current(),[{at:[.2,.75]}]);
  for (const lights of [[{at:[-1,0]}],[{at:[.2,.8],radius:Infinity}],[{at:[.5,.5],kind:'torch'}],
    new Array(9).fill({at:[.2,.4]}),new Array(2)]) {
    assert.throws(() => patch(lights as never), /Invalid building style/);
    assert.deepEqual(current(),[{at:[.2,.75]}]);
  }
  patch([]);
  assert.deepEqual(current(),[]);
  patch(null);
  assert.equal(current(),null);
});
