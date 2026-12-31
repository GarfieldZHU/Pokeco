import { test } from 'node:test';
import assert from 'node:assert/strict';
import { TerrainRangeSource } from '../typescript/terrain-range-source.ts';

test('adjacent reads share a fetch but not cancellation', async t => {
  const source = new TerrainRangeSource('https://example.invalid/');
  const a = new AbortController(), b = new AbortController();
  const read = t.mock.method(source,'read',async (start:number,end:number,_tag:string,signal:AbortSignal) => {
    assert.deepEqual([start,end],[0,4]);
    a.abort();
    assert.equal(signal.aborted,false);
    return {data:new Uint8Array([1,2,3,4]).buffer,etag:'v1'};
  });
  const first = source.getBytes(0,2,a.signal,'v1');
  const second = source.getBytes(2,2,b.signal,'v1');
  await assert.rejects(first,{name:'AbortError'});
  assert.deepEqual([...new Uint8Array((await second).data)],[3,4]);
  assert.equal(read.mock.callCount(),1);
});

test('reject stale, truncated and unexposed responses', async t => {
  const source = new TerrainRangeSource('https://example.invalid/');
  for (const [etag,body] of [['stale','ab'],['v1','a'],['','ab']]) {
    const stub = t.mock.method(globalThis,'fetch', async () => new Response(body,{
      status:206,headers:{etag,'content-range':'bytes 0-1/4'}}));
    await assert.rejects(source.getBytes(0,2,undefined,'v1'),/Invalid|Truncated/);
    stub.mock.restore();
  }
});
