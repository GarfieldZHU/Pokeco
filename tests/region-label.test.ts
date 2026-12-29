import test from 'node:test';
import assert from 'node:assert/strict';
import { regionLabel } from '../typescript/region-label.ts';

for (const [width,anchorX,anchorY,scaleX] of [[360,230.41,209.89,157.17],[320,202.82,200.32,126.86]]) {
  for (const textWidth of [36,51.47,60]) {
    test('Hoenn clears the scale at ' + width + 'px, label width ' + textWidth, () => {
      const hud = [
        {x:scaleX,y:216,width:width-87-scaleX,height:34},
        {x:width-84,y:130,width:48,height:120},
      ];
      const above = {x:anchorX-25,y:167,width:50,height:20};
      const original = {x:anchorX-textWidth/2,y:anchorY-3,width:textWidth,height:20};
      const label = regionLabel(original,260,true,[above],hud);
      assert.ok(label);
      assert.ok(label.y+label.height <= hud[0].y);
      assert.ok(label.x+label.width <= hud[1].x);
      assert.ok(label.y >= above.y+above.height);
      assert.deepEqual(regionLabel(original,260,true,[],[]),original);
    });
  }
}
test('Never draw over a fully occupied region or outside the viewport', () => {
  const box = {x:4,y:2,width:48,height:20};
  assert.equal(regionLabel(box,40,true,[],[{x:0,y:0,width:60,height:40}]),undefined);
});
