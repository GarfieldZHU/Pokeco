import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { TileScene } from '../typescript/scene.ts';

const scenes: TileScene[] = JSON.parse(readFileSync(new URL('../data/world/scenes.json', import.meta.url), 'utf8'));

// Test every cell along a polyline so a junction in the middle of a
// segment is equivalent to an authored end point.
function network(id: string) {
  const scene = scenes.find(s => s.id === id)!;
  const edges = new Map<string, Set<string>>();
  for (const route of scene.routes) {
    for (let i = 1; i < route.points.length; i++) {
      let [x,y] = route.points[i-1];
      const [u,v] = route.points[i];
      assert.ok(x === u || y === v);
      while (x !== u || y !== v) {
        const a = [x,y].join();
        x += Math.sign(u-x);
        y += Math.sign(v-y);
        const b = [x,y].join();
        for (const [from,to] of [[a,b],[b,a]]) {
          if (!edges.has(from)) edges.set(from,new Set());
          edges.get(from)!.add(to);
        }
      }
    }
  }
  return {scene, edges};
}

for (const id of [...scenes.filter(s => s.id.startsWith('platinum-') && s.layer === 'underground').map(s => s.id),
  'hoenn-abandoned-ship-cabins','hoenn-seafloor-cavern-depths','sv-zero-lab',
  'sv-underdepths-crystal-tree','sv-area-zero-underdepths',
  ...scenes.filter(s => s.id.startsWith('za-hyperspace-')).map(s => s.id)]) {
  test(id + ' named rooms connect to the entrance', () => {
    const {scene,edges} = network(id);
    const reached = new Set([scene.places[0].cell.join()]);
    for (const node of reached) for (const neighbor of edges.get(node) ?? []) reached.add(neighbor);
    for (const place of scene.places) assert.ok(reached.has(place.cell.join()), place.location);
    assert.equal(reached.size,edges.size,'disconnected branch');
  });
}

test('hidden cabin 5 has only the adjoining passage to 6', () => {
  const {scene,edges} = network('hoenn-abandoned-ship-cabins');
  const [five,six] = [5,6].map(n => scene.places.find(p => p.location.endsWith('cabin-' + n))!.cell);
  const neighbors = edges.get(five.join())!;
  assert.equal(neighbors.size,1);
  assert.ok(neighbors.has([five[0]+Math.sign(six[0]-five[0]),five[1]].join()));
});

const world = (name: string) => JSON.parse(readFileSync(new URL('../data/world/' + name + '.json', import.meta.url), 'utf8'));
const sinnoh = world('regional-layouts/platinum').nodes;
const transfers: {id: string; from: {view: {sceneId?: string}; feature: string};
  to: {view: {sceneId: string}; feature: string}; requires: string[]; returnRequires?: string[]}[] = world('layer-transfers');

for (const [id, anchor, gates] of [
  ['wayward-main','wayward-cave',['cut']],
  ['wayward-hidden','wayward-hidden',['cut']],
  ['oreburgh-gate','oreburgh-gate',[]],
  ['oreburgh-b1f','oreburgh-stairs',['rock-smash']],
  ['ravaged-path','ravaged-path',[]],
  ['iron-upper','iron-island',[]],
  ['iron-lower','iron-lift',[]],
  ['iron-depths', 'iron-descent', ['iron-island-galactic-cleared']],
  ['coronet-north','coronet-north-east',[]],
  ['coronet-lake','coronet-lake-stair',['strength', 'verity-mars']],
  ['coronet-snow-exit','coronet-snow-stair',[]],
  ['victory-south','r223-cave',[]],
  ['victory-2f','victory-up',['rock-climb']],
  ['victory-middle','victory-down',['rock-smash', 'strength']],
  ['victory-b1f','victory-lake',['rock-climb']],
  ['victory-north','victory-falls',['surf', 'waterfall']],
  ['coronet-south','mt-coronet',[]],
  ['coronet-2f','coronet-climb',['surf','rock-climb']],
  ['coronet-3f','coronet-upper-stairs',['strength']],
  ['coronet-alcove','coronet-east-stairs',[]],
  ['victory-east','victory-road',['hall-of-fame','national-dex']],
  ...Array.from({length: 7}, (_, i) => ['ruins-' + (i + 1), i ? 'ruins-' + i : 'solaceon-ruins', []] as const),
] as const) {
  test('Platinum grid and return conditions for ' + id, () => {
    const t = transfers.find(t => t.id === id + '-entry')!;
    assert.equal(t.from.feature, 'sinnoh/' + anchor);
    assert.equal(t.to.feature, t.from.feature);
    assert.equal(t.to.view.sceneId, 'platinum-' + id);
    assert.deepEqual(t.requires, gates);
    assert.deepEqual(t.returnRequires, []);
    function projected(sceneId: string) {
      const scene = network(sceneId).scene;
      const local = scene.places.find(p => p.location === t.from.feature)!.cell;
      return local.map((v,i) => v + scene.grid!.origin[i]);
    }
    const source = t.from.view.sceneId;
    assert.deepEqual(projected(t.to.view.sceneId), source ? projected(source) : sinnoh[t.from.feature]);
  });
}

test('Cycling Road separates the two passages and only the hidden passage has ramps', () => {
  const main = network('platinum-wayward-main').scene;
  const hidden = network('platinum-wayward-hidden').scene;
  assert.ok(main.places.every(p => !hidden.places.some(q => q.location === p.location)));
  assert.equal(main.routes.some(r => r.kind === 'bike'), false);
  assert.ok(hidden.routes.some(r => r.kind === 'bike'));
  const route = world('editions/platinum').ways.find((r: {feature:string}) => r.feature === 'sinnoh/route-206');
  assert.deepEqual(route.paths.find((p: {nodes:string[]}) => p.nodes.includes('sinnoh/r206-floor')).requires, ['cut']);
});

test('Solaceon inscription follows six stairs to HM05 without skipping a floor', () => {
  const sequence = ['NE','SW','NE','NW','NW','SW'];
  for (const [i, direction] of sequence.entries()) {
    const id = 'platinum-ruins-' + (i+1);
    const [start, end] = network(id).scene.places;
    assert.equal((end.cell[1] < start.cell[1] ? 'N' : 'S') + (end.cell[0] < start.cell[0] ? 'W' : 'E'), direction);
    const exits = transfers.filter(t => t.from.view.sceneId === id);
    assert.equal(exits.length, 1);
    assert.equal(exits[0].from.feature, end.location);
    assert.equal(exits[0].to.view.sceneId, 'platinum-ruins-' + (i+2));
  }
  assert.equal(transfers.some(t => t.from.view.sceneId === 'platinum-ruins-7'), false);
});

test('Iron Island swaps the dead-end side after the lift', () => {
  for (const [floor, deadEnd, onward] of [['upper','west','lift'], ['lower','workers','partner']]) {
    const {scene,edges} = network('platinum-iron-' + floor);
    const get = (id: string) => scene.places.find(p => p.location === 'sinnoh/iron-' + id)!.cell;
    const x = scene.places[0].cell[0], sign = floor === 'upper' ? -1 : 1;
    assert.equal(Math.sign(get(deadEnd)[0] - x), sign);
    assert.equal(Math.sign(get(onward)[0] - x), -sign);
    assert.equal(edges.get(get(deadEnd).join())!.size, 1);
  }
});

test('Sinnoh keeps the southern crossing open while gating the snow pass and Route 224', () => {
  const ways: {feature: string; paths: {nodes:string[]; requires?:string[]}[]}[] = world('editions/platinum').ways;
  function gates(feature: string, end: string) {
    const path = ways.find(w => w.feature === 'sinnoh/' + feature)!.paths.find(p => p.nodes.at(-1) === 'sinnoh/' + end)!;
    return new Set(path.requires);
  }
  assert.equal(gates('mt-coronet','coronet-south-east').size, 0);
  assert.deepEqual(gates('coronet-north-passage','coronet-snow'),new Set(['strength','verity-mars']));
  assert.deepEqual(gates('spear-pillar','spear-pillar'),new Set(['surf','rock-climb','strength']));
  for (const [feature,end] of [['victory-road','r224-gate'],['route-224','white-rock']])
    assert.deepEqual(gates(feature,end),new Set(['hall-of-fame','national-dex']));
});

test('Iron Island returns over the ledge without exposing a surface shortcut', () => {
  const edition = world('editions/platinum');
  const [condition] = transfers.find(t => t.id === 'iron-depths-entry')!.requires;
  const citation = edition.conditions[condition];
  assert.equal(edition.sources[citation.source], 'https://bulbapedia.bulbagarden.net/wiki/Iron_Island');
  const exit = transfers.find(t => t.id === 'iron-island-ledge-exit')!;
  const {scene,edges} = network('platinum-iron-depths');
  assert.equal(exit.from.view.sceneId, scene.id);
  assert.equal(exit.to.feature, 'sinnoh/iron-island');
  assert.ok(!('returnNames' in exit));
  assert.ok(!transfers.some(t => t.to.view.sceneId === scene.id && !t.from.view.sceneId));
  const lift = scene.places.find(p => p.location === exit.from.feature)!.cell;
  assert.deepEqual(lift.map((v,i) => v + scene.grid!.origin[i]), sinnoh[exit.to.feature]);
  for (const place of scene.places) assert.equal(edges.get(place.cell.join())?.size, 1, place.location);
  assert.equal([...edges.values()].filter(neighbors => neighbors.size === 3).length, 1);
});

test('Coronet east stairs return to the isolated alcove without bypassing Strength', () => {
  const alcove = 'platinum-coronet-alcove';
  const attached = transfers.filter(t => t.from.view.sceneId === alcove || t.to.view.sceneId === alcove);
  assert.deepEqual(attached.map(t => t.from.view.sceneId), ['platinum-coronet-3f']);
  const main = network('platinum-coronet-2f').scene;
  assert.ok(main.places.every(p => p.location !== 'sinnoh/coronet-east-stairs'));
  assert.equal(network(alcove).scene.places.at(-1)?.location,'sinnoh/coronet-star-piece');
});
