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
