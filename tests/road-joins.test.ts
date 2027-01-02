import assert from 'node:assert/strict';
import test from 'node:test';
import { roadBoundary, crossings, continuousLanes, laneCurve, roadJoin } from '../typescript/road-joins.ts';
import type { Run } from '../typescript/road-model.ts';

const snow: Run = {
  start: 0, end: 4, points: [[-4,0],[0,0]], material: 'snow',
  width: 1.4, shoulder: .12, density: 1, fallback: false,
};
const trail: Run = {
  ...snow, start: 4, end: 8, points: [[0,0],[4,0]], material: 'gravel', width: .6, shoulder: 0,
};

test('the wider arm tapers inside its clearance, in either travel direction', () => {
  for (const shoulder of [false,true]) {
    const join = roadJoin(snow,trail)!;
    const reverse = roadJoin({...trail,points:trail.points.toReversed()}, {...snow,points:snow.points.toReversed()})!;
    let last = 2;
    for (let i = 0; i <= 100; i++) {
      const [, [x,y]] = join.section(i/100, shoulder);
      const [[u,v]] = reverse.section(1-i/100,shoulder);
      assert.ok(Math.hypot(x-u,y-v) < 1e-9);
      assert.ok(y <= last && y >= .3-1e-9);
      if (x >= 0) assert.ok(Math.abs(y-.3) < 1e-9);
      last = y;
    }
  }
});

test('surveyed bridge approach follows both tangents and leaves room for adjacent joins', () => {
  const join = roadJoin({...snow,points:[[1,-1.4],[0,0]]},
    {...trail,material:'wood',points:[[0,0],[-1.4,1]]})!;
  assert.ok(join.deck);
  assert.ok(Math.hypot(...join.start)<.48);
  for (const t of [0,1]) {
    const [[x,y],[u,v]] = join.section(t);
    const [dx,dy] = t ? join.end : join.start;
    assert.ok(Math.abs((u-x)*dx+(v-y)*dy)<1e-9);
  }
});

test('no interpolation across water, detached ends, trusses or folded offsets', () => {
  for (const change of [
    {fallback:true}, {points:[[1,0],[4,0]]}, {structure:'suspension'},
    {points:[[0,0],[-4,0]]}, {points:[[0,0],[0,0]]}, {points:[[0,0],[.1,.04]]},
  ] satisfies Partial<Run>[]) assert.equal(roadJoin(snow,{...trail,...change}),undefined);
});

test('street turns retain straight landings on both sides and protect tiny steps', () => {
  assert.deepEqual(laneCurve([-1,0],[0,0],[0,2]),[[-.32,0],[0,.32]]);
  assert.equal(laneCurve([-.1,0],[0,0],[0,2]),undefined);
  assert.equal(laneCurve([-1,0],[0,0],[1,0]),undefined);
});

test('only isolated street elbows merge, without changing the survey', () => {
  const pair = [[[-2,0],[0,0]],[[0,2],[0,0]]] as const;
  assert.deepEqual(continuousLanes(pair,[]),[[[-2,0],[0,0],[0,2]]]);
  assert.deepEqual(continuousLanes(pair,[[0,0]]),pair);
  const fork = [...pair,[[0,0],[2,0]]] as const;
  assert.deepEqual(continuousLanes(fork,[]),fork);
  assert.deepEqual(pair[1],[[0,2],[0,0]]);
});

test('surface joins include T stops, reversed tips and true intersections only once', () => {
  const main = [[-4,0],[0,0],[4,0]] as const;
  assert.deepEqual(crossings(main,[[0,0],[0,-1]]),[[0,0]]);
  assert.deepEqual(crossings(main,[[8,0],[4,0]]),[[4,0]]);
  assert.deepEqual(crossings(main,[[-2,-1],[0,1],[2,-1]]),[[-1,0],[1,0]]);
  assert.deepEqual(crossings(main,[[0,-1],[0,.01]]),[[0,0]]);
  assert.deepEqual(crossings(main,[[0,-1],[0,-.01]]),[]);
  assert.deepEqual(crossings(main,[[-2,.2],[3,.2]]),[]);
  assert.deepEqual(crossings(main,[]),[]);
});

test('the lane mask follows the public road through a bend without clipping the sidewalk', () => {
  const turn = [[-2,0],[0,0],[0,3]] as const;
  assert.deepEqual(roadBoundary(turn,.5),[
    [-2,.5],[-.5,.5],[-.5,3],[.5,3],[.5,-.5],[-2,-.5],
  ]);
  assert.deepEqual(roadBoundary(turn.toReversed(),.5), [
    [.5,3],[.5,-.5],[-2,-.5],[-2,.5],[-.5,.5],[-.5,3],
  ]);
  assert.ok(roadBoundary([[-2,0],[0,0],[-2,0]],.5).flat().every(Number.isFinite));
});
