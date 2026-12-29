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

for (const id of ['hoenn-abandoned-ship-cabins','hoenn-seafloor-cavern-depths','sv-zero-lab',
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
