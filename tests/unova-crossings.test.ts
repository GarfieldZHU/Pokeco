import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { bridgeDesigns, inside, suspensionReach, villageReach } from '../typescript/road-model.ts';
import type { Point } from '../typescript/atlas-types.ts';

const load = (id: string) => JSON.parse(readFileSync(new URL('../data/world/' + id + '/black-white.json', import.meta.url), 'utf8'));
const sheet: {layers: {terrain:string; polygon:Point[]}[]; nodes:Record<string,Point>} = load('regional-layouts');
const game: {places:{id:string;source:string}[]; sources:Record<string,string>; ways:{feature:string;paths:{nodes:string[];requires?:string[]}[]}[]} = load('editions');
const surface = ([x,y]:Point) => sheet.layers.findLast(layer => inside([x+.5,y+.5],layer.polygon))?.terrain ?? 'ocean';
const wet = (p:Point) => ['water','shallows','deep_sea','ocean'].includes(surface(p));

for (const [feature, kind, channel, postgame] of [
  ['unova/village-bridge','masonry',[552,104],true],
  ['unova/marvelous-bridge','arch',[531,250],true],
  ['unova/skyarrow-bridge','suspension',[484,337],false],
  ['unova/driftveil-drawbridge','lift',[331,241],false],
  ['unova/tubeline-bridge','tube',null,false],
] as const) {
  test(feature + ' has two banks, a source and a versioned approach', () => {
    const entry = game.places.find(place => place.id === feature)!;
    const passage = game.ways.find(way => way.feature === feature)!.paths[0];
    assert.match(game.sources[entry.source], /^https:\/\//);
    assert.equal(bridgeDesigns[feature].structure,kind);
    assert.equal(passage.requires?.includes('postgame') ?? false,postgame);
    for (const id of [passage.nodes[0],passage.nodes.at(-1)!]) assert.equal(wet(sheet.nodes[id]),false,id);
    if (channel) assert.equal(surface(channel),'water');
  });
}

test('BW land approaches do not end in water and desert and marsh retain distinct masks', () => {
  for (const id of ['lostlorn-forest','r17-r18','marvelous-west']) assert.ok(!wet(sheet.nodes['unova/'+id]),id);
  assert.equal(surface(sheet.nodes['unova/desert-resort']),'sand');
  assert.equal(surface(sheet.nodes['unova/moor-of-icirrus']),'marsh');
});

test('Undella beach separates walking from Surf and the dive patch opens to the eastern sea', () => {
  const town = 'unova/undella-town', beach = 'unova/bay-beach', bay = 'unova/undella-bay';
  const road = game.ways.find(w => w.feature === town)!.paths[0];
  const surf = game.ways.find(w => w.feature === bay)!.paths[0];
  assert.deepEqual(road, {mode:'walk',direction:'both',nodes:[town,beach],requires:['postgame']});
  assert.deepEqual(surf, {mode:'surf',direction:'both',nodes:[beach,bay],requires:['surf','postgame']});
  assert.equal(surface(sheet.nodes[beach]),'sand');
  assert.equal(surface(sheet.nodes[bay]),'deep_sea');
  for (let x=784; x<=797; x++) assert.ok(wet([x,227]),String(x));
  for (let y=216; y<=227; y++) assert.ok(wet([797,y]),String(y));
  for (let x=797; x<896; x++) assert.ok(wet([x,216]),String(x));
});

test('Skyarrow cables stop at the channel even when the route runs into the forest', () => {
  const points: Point[] = [[529,349],[503,349],[503,337],[445,337],[445,343],[435,343]];
  const ground = (x:number,y:number) => surface([x-.5,y-.5]);
  assert.deepEqual(suspensionReach(points,ground), [[492,337],[451,337]]);
  assert.deepEqual(suspensionReach([...points].reverse(),ground), [[451,337],[492,337]]);
  assert.deepEqual(suspensionReach(points,()=> 'forest'), []);
});

test('Village Bridge excludes both dry approaches and never joins across a dry bend', () => {
  const points: Point[] = [[529,103],[552,103],[552,105],[576,105]];
  const ground = (x:number,y:number) => surface([x-.5,y-.5]);
  const wet: Point[] = [[542,103],[552,103],[552,105],[563,105]];
  assert.deepEqual(villageReach(points,ground),wet);
  assert.deepEqual(villageReach([...points].reverse(),ground),[...wet].reverse());
  assert.deepEqual(villageReach(points,(x,y) => y === 104.5 ? 'land' : ground(x,y)),[]);
});

test('rounded village deck keeps the original curve between banks', () => {
  const bend: Point[] = [[551.32,103],[551.83,103.17],[552,103.68],[552,104.32],[552.68,105]];
  assert.deepEqual(villageReach([[529,103],...bend,[576,105]],(x,y) => surface([x-.5,y-.5])),
    [[542,103],...bend,[563,105]]);
});
