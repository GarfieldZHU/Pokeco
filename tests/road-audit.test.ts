import assert from 'node:assert/strict';
import test from 'node:test';
import { auditRoadRuns } from '../scripts/audit-road-runs.ts';

const pier = {key:'port', feature:'region/shore', mode:'walk', points:[[0,0],[4,0]], runs:[
  {points:[[0,0],[3,0]],start:0,end:3,width:1,shoulder:.1,fallback:false},
  {points:[[3,0],[4,0]],start:3,end:4,width:.45,shoulder:0,fallback:true},
]};
const channel = {key:'water',feature:'region/channel',mode:'surf',points:[[4,0],[7,0]],runs:[]};

test('only an unpaved short approach at a Surf endpoint may cross the shoreline', () => {
  auditRoadRuns([pier,channel]);
  assert.throws(() => auditRoadRuns([pier]), /water crossing/);
  const paved = structuredClone(pier);
  paved.runs[1].shoulder = .1;
  assert.throws(() => auditRoadRuns([paved,channel]), /Paved/);
  const long = structuredClone(pier);
  long.runs[1].end = 6;
  assert.throws(() => auditRoadRuns([long,channel]), /water crossing/);
});

test('material boundaries keep the same point and texture phase', () => {
  const split = structuredClone(pier);
  split.runs[1].points[0][0] += .1;
  assert.throws(() => auditRoadRuns([split,channel]), /Detached/);
  split.runs[1].start += .1;
  assert.throws(() => auditRoadRuns([split,channel]), /phase/);
});

test('only mutually exclusive variants can reuse the same road key', () => {
  const black = {...channel, route:{requires:['black-only']}};
  const white = {...channel, route:{requires:['white-only']}};
  auditRoadRuns([black,white]);
  assert.throws(() => auditRoadRuns([black,black]), /Duplicate/);
  assert.throws(() => auditRoadRuns([black,white,black]), /Duplicate/);
  assert.throws(() => auditRoadRuns([black,{...white,points:[[4,0],[6,0]]}]), /Conflicting/);
});
