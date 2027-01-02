import assert from 'node:assert/strict';
import test from 'node:test';
import { exteriorScale, frameTown, scaleBar, worldRegionOutlineOpacity, worldTownMarkerOpacity } from '../typescript/map-display.ts';

test('world town markers share one overview, regional, and close-up scale policy', () => {
  assert.equal(worldTownMarkerOpacity(1), 0);
  assert.ok(worldTownMarkerOpacity(1.8) > 0 && worldTownMarkerOpacity(1.8) < 1);
  assert.equal(worldTownMarkerOpacity(3), 1);
  assert.ok(worldTownMarkerOpacity(12) > 0 && worldTownMarkerOpacity(12) < 1);
  assert.equal(worldTownMarkerOpacity(15), 0);
  assert.equal(worldTownMarkerOpacity(80), 0);
});

test('the scale uses readable distances and fits its CSS width at every scale', () => {
  assert.deepEqual(scaleBar(0.5), { distance: 100, width: 50 });
  assert.deepEqual(scaleBar(3), { distance: 20, width: 60 });
  assert.deepEqual(scaleBar(14), { distance: 5, width: 70 });
  assert.deepEqual(scaleBar(120), { distance: 0.5, width: 60 });
  assert.equal(scaleBar(0), undefined);
  for (const pixels of [0.07, 0.2, 0.575, 1, 2.5, 9.5, 61, 300]) {
    const bar = scaleBar(pixels)!;
    assert.ok(bar.width > 0 && bar.width <= 86);
    assert.equal(bar.width, bar.distance * pixels);
  }
});

test('region highlights remain visible at overview scale and clear the close coastlines', () => {
  assert.equal(worldRegionOutlineOpacity(1), 1);
  assert.equal(worldRegionOutlineOpacity(4.5), 1);
  assert.equal(worldRegionOutlineOpacity(6.25), .5);
  assert.equal(worldRegionOutlineOpacity(8), 0);
});

test('town framing preserves the camera without controls and pans only obstructed roofs', () => {
  const hud = [{ x: 240, y: 130, width: 44, height: 120 }];
  const roofs = [{ center: [5, 4], size: [2, 2] }];
  const centered = { dx: 0, dy: 0, ratio: 1 };
  assert.deepEqual(frameTown([300, 260], 20, [0, 0], roofs, []), centered);
  assert.deepEqual(frameTown([300, 260], 20, [5, 4], roofs, hud), centered);
  assert.deepEqual(frameTown([300, 260], 20, [0, 0], roofs, hud), { dx: 32, dy: 0, ratio: 1 });
});

test('a tight fit clears the scale and zoom buttons without clipping the opposite roof', () => {
  const hud = [{ x: 245, y: 130, width: 44, height: 120 }, { x: 130, y: 220, width: 110, height: 30 }];
  const roofs = [[-6, -5], [6, 5]].map(center => ({ center, size: [2, 2] }));
  const { dx, dy, ratio } = frameTown([300, 260], 20, [0, 0], roofs, hud);
  assert.ok(ratio < 1 && ratio >= .7);
  assert.ok(150 - dx - 140 * ratio >= 2 && 130 - dy - 120 * ratio >= 2);
  assert.ok(150 - dx + 140 * ratio < 245 && 130 - dy + 120 * ratio < 220);
});

test('Snowpoint keeps its distant temple and visible shop without fading the town', () => {
  const roofs = [{center:[2,-33], size:[3,2]}, {center:[3,6], size:[3,2]}, {center:[-5,6], size:[4,3]}];
  const cell = 260 / 44.5;
  const result = frameTown([294,260], cell, [.25,-13.25], roofs,
    [{x:105,y:216,width:128,height:34}, {x:236,y:130,width:48,height:120}]);
  assert.equal(result.ratio, 1);
  assert.ok(result.dx <= 12 * cell && 147 - result.dx + 4.25 * cell < 105);
  assert.ok(130 - result.dy - 20.75 * cell > 0);
});

test('upper caption and minimap can push roofs down without moving a clear town', () => {
  const headers = [{x:10,y:10,width:150,height:65}, {x:380,y:10,width:110,height:70}];
  const roofs = [-9, 9].map(x => ({center:[x,-5], size:[2,2]}));
  const frame = frameTown([500,300],20,[0,0],roofs,[],headers);
  assert.equal(frame.ratio, 1);
  assert.ok(30 - frame.dy >= 82);
  assert.deepEqual(frameTown([500,300],20,[0,0],[{center:[0,0],size:[2,2]}],[],headers),
    {dx:0,dy:0,ratio:1});
});

test('a 53-cell Lumiose frame fits the station beside phone controls without losing roof hits', () => {
  const viewport = [254,260];
  const roofs = [
    {center:[23,-3],size:[5,3]}, {center:[-17,19.5],size:[3.5,3]},
    {center:[3,20],size:[4,4]}, {center:[5,-26],size:[4,4]},
  ];
  const hud = [{x:201,y:103,width:45,height:150}, {x:69,y:221,width:128,height:32}];
  const cell = 260 / 53;
  const {dx,dy,ratio} = frameTown(viewport,cell,[3.375,-3],roofs,hud);
  const scale = cell*ratio;
  assert.ok(ratio < 1 && exteriorScale(viewport)*scale >= 8);
  assert.ok(127-dx+22.125*scale < 201);
  assert.ok(127-dx-22.125*scale >= 0);
  assert.ok(130-dy+25*scale < 221 && 130-dy-25*scale >= 0);
});

test('town focus reserves room for a wrapped title before the caption resizes at 1080px', () => {
  const roof = {center:[-2,-6],size:[4,3]};
  for (const [width,height] of [[127,38],[513,72],[548,100]]) {
    const frame = frameTown([700,532],25,[0,0],[roof],[],[{x:12,y:12,width,height}]);
    assert.ok(266-7.5*25*frame.ratio-frame.dy > 112);
  }
});

test('a 54-cell city keeps a one-row caption clear if a second row would disable hits', () => {
  const roofs = [{center:[0,-25],size:[5,4]},{center:[0,25],size:[5,4]}];
  const frame = frameTown([700,532],532/57,[0,0],roofs,[],[{x:12,y:12,width:418,height:72}]);
  const cell = frame.ratio * 532/57;
  assert.ok(cell>=8);
  assert.ok(266-frame.dy-27*cell>84);
  assert.ok(266-frame.dy+27*cell<532);
});
