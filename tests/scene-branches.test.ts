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
