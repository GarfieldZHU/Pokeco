import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { inside } from '../typescript/road-model.ts';
import type { Point } from '../typescript/atlas-types.ts';

function district(sheet:string) {
  const read = (folder:string) => JSON.parse(readFileSync(new URL('../data/world/'+folder+'/'+sheet+'.json',import.meta.url),'utf8'));
  const layout: {layers:{terrain:string;polygon:Point[]}[]; nodes:Record<string,Point>} = read('regional-layouts');
  const game: {ways:{feature:string;paths:{mode:string; nodes:string[]; requires?:string[]}[]}[]} = read('editions');
  const surface = ([x,y]:Point) => layout.layers.findLast(layer => inside([x+.5,y+.5],layer.polygon))?.terrain;
  const paths = (feature:string) => game.ways.find(w=>w.feature===feature)!.paths;
  return { surface, paths, nodes:layout.nodes };
}

test('Snowbelle has a local winter surface, separate from the northern range and Route 20 forest',()=>{
  const {surface,nodes,paths} = district('x-y');
  assert.equal(surface(nodes['kalos/snowbelle-city']),'snow');
  assert.equal(surface([640,446]),'forest');
  assert.equal(surface([650,175]),'snow');
  for (const id of [19,20,21]) assert.ok(paths('kalos/route-'+id)[0].nodes.includes('kalos/snowbelle-city'));
});

test('Lumiose connects five XY gates around Prism Tower without using the ZA edition',()=>{
  const {surface,nodes,paths} = district('x-y');
  const ring = paths('kalos/lumiose-ring')[0].nodes;
  assert.equal(ring[0],ring.at(-1));
  assert.equal(new Set(ring).size,5);
  for(const n of [4,5,13,14,16]){
    const gate='kalos/lumiose-'+n;
    assert.ok(ring.includes(gate));
    assert.ok(paths('kalos/route-'+n)[0].nodes.includes(gate));
    assert.equal(surface(nodes[gate]),'city');
  }
  assert.equal(paths('kalos/lumiose-avenues').length,4);
  assert.equal(surface(nodes['kalos/prism-tower']),'city');
  assert.equal(surface([441,259]),'water');
  assert.equal(surface([455,274]),'water');
});

test('Seafolk Village boards from land and keeps its two ferry routes separate from wooden walks',()=>{
  const {surface,nodes,paths} = district('sun-moon');
  for(const key of ['seafolk-village','seafolk-port','floating-restaurant','steelix-ship','seafolk-center'])
    assert.equal(surface(nodes['alola/'+key]),'city');
  assert.equal(surface([112,460]),'shallows');
  assert.equal(surface([121,437]),'land');
  assert.ok(paths('alola/seafolk-boardwalk').every(p=>p.mode==='walk'));
  assert.deepEqual(paths('alola/seafolk-port-approach')[0].nodes,['alola/seafolk-village','alola/seafolk-deck','alola/seafolk-port']);
  assert.equal(paths('alola/aether-poni-ferry')[0].mode,'ferry');
});

test('Wyndon separates national rail, plaza monorail and stadium access', () => {
  const { paths, surface, nodes } = district('sword-shield');
  const [rail] = paths('galar/wyndon-monorail');
  assert.equal(rail.mode, 'rail');
  assert.deepEqual(rail.requires, ['tower-access']);
  assert.deepEqual(rail.nodes, ['galar/wyndon-plaza-platform', 'galar/tower-platform']);
  assert.ok(!paths('galar/wyndon-rail')[0].nodes.includes(rail.nodes[0]));
  assert.equal(paths('galar/wyndon-stadium-approach')[0].mode, 'walk');
  for (const key of [...rail.nodes, 'galar/wyndon-stadium', 'galar/battle-tower']) {
    assert.equal(surface(nodes[key]), 'city', key);
  }
});

test('Levincia crosses a tidal inlet and retains swim access without a ferry', () => {
  const { paths, surface, nodes } = district('scarlet-violet');
  const corridor = paths('paldea/artazon-levincia-corridor')[0];
  assert.deepEqual(corridor.nodes.slice(1, 6), ['paldea/east-province-area-two', 'paldea/levincia-south',
    'paldea/levincia', 'paldea/levincia-north', 'paldea/east-province-area-three']);
  for (let y = 279; y <= 308; y++) assert.equal(surface([791, y]), 'city');
  for (let x = 799; x < 850; x++) assert.equal(surface([x, 293]), 'water');
  for (const branch of paths('paldea/levincia-streets')) {
    assert.equal(branch.mode, 'walk');
    for (const key of branch.nodes) assert.equal(surface(nodes[key]), 'city');
  }
  assert.deepEqual(paths('paldea/east-sea-crossing')[0].requires, ['swim']);
});

test('Saison Canal flanks a dry plaza and the TMV station lies beyond Route 16', () => {
  const {nodes, surface, paths} = district('x-y');
  const [x,y] = nodes['kalos/prism-tower'];
  const [east,north] = nodes['kalos/lumiose-16'];
  const [stationX,stationY] = nodes['kalos/lumiose-station'];
  assert.ok(stationX > east && stationY > north);
  assert.equal(surface([stationX,stationY]), 'city');
  assert.equal(surface([x-7,y-5]), 'water');
  assert.equal(surface([x+7,y+10]), 'water');
  assert.equal(surface([x-12,y+8]), 'forest');
  assert.equal(surface([x+14,y-4]), 'forest');
  assert.deepEqual(paths('kalos/tmv-rail')[0].requires,['tmv-pass']);
  assert.deepEqual(paths('kalos/lumiose-station')[0].nodes,['kalos/lumiose-city','kalos/lumiose-station']);
});

test('the BW Moor branches north from Route 8 over walkable wetland', () => {
  const {nodes, surface, paths} = district('black-white');
  const [x, y] = nodes['unova/r8-moor'];
  const [u, v] = nodes['unova/moor-of-icirrus'];
  assert.equal(u,x);
  assert.ok(v < y);
  for (let row=v; row<=y; row++) assert.equal(surface([x,row]),'marsh');
  assert.deepEqual(paths('unova/moor-of-icirrus')[0].nodes,['unova/r8-moor','unova/moor-of-icirrus']);
});
