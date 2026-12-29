import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import type { Point } from '../typescript/atlas-types.ts';
import { roofBatchSpan } from '../typescript/roof-batch.ts';

type Plot = {townId:string; buildings:{id:string; size:Point; kind:string}[]};
const {towns}: {towns:Plot[]} = JSON.parse(readFileSync(new URL('../data/world/town-buildings.json', import.meta.url),'utf8'));

for (const region of new Set(towns.map(t => t.townId.split('/')[0]))) {
  test(region + ' roof batches preserve painter order at every selection boundary', () => {
    let mixed = 0;
    for (const town of towns.filter(t => t.townId.startsWith(region+'/'))) {
      const items = town.buildings.map(b => ({ref:{namespace:'pokeco',id:b.id}, size:b.size,style:{assetId:b.kind}}));
      for (const cell of [10,11,16,24,32]) for (const selected of [undefined,...items.map(b => b.ref.id)]) {
        // Enumerate all legal spans independently from the one-pass renderer.
        const allowed = items.map(b => b.ref.id !== selected && b.style.assetId !== 'cave-entrance'
          && b.size.every(side => cell*side <= 74));
        const runs: {start:number;end:number}[] = [];
        for (let start = 0; start < items.length; start++) {
          for (let end = start+3; end <= items.length; end++)
            if (allowed.slice(start,end).every(Boolean)) runs.push({start,end});
        }
        runs.sort((a,b) => (b.end-b.start)-(a.end-a.start));
        const batch = roofBatchSpan(items,cell,selected);
        assert.deepEqual(batch,runs[0],town.townId+' / '+cell+' / '+selected);
        if (selected && batch) mixed++;
      }
    }
    if (['johto','kanto','hoenn','sinnoh'].includes(region)) assert.ok(mixed > 0,region);
  });
}

test('Caves split otherwise eligible runs. Equal spans prefer the earlier paint order.', () => {
  const items = Array.from({length:7},(_,i) => ({
    ref:{namespace:'custom',id:String(i)}, size:[3.7,2] as Point,
    style:{assetId:i===3?'cave-entrance':'house'},
  }));
  assert.deepEqual(roofBatchSpan(items,20),{start:0,end:3});
  assert.deepEqual(roofBatchSpan(items,20,'1'),{start:4,end:7});
  assert.equal(roofBatchSpan(items,20.01),undefined);
});
