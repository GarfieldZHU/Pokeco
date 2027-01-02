import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import type { Page } from 'playwright';
import type { TileScene } from '../typescript/scene.ts';

// Test the emitted geometry with the browser's own path rasterizer, including
// corners, stroke widths and the actual Z-A scene route data.
export async function checkLumiosePlan(page: Page) {
  const scenes: TileScene[] = JSON.parse(readFileSync('data/world/scenes.json','utf8'));
  const scene = scenes.find(s => s.id === 'za-lumiose-districts')!;
  const result = await page.evaluate(async scene => {
    const { assets } = await (await fetch('release.json')).json();
    const plan: typeof import('../typescript/lumiose-districts.ts') =
      await import(new URL(assets+'/lumiose-districts.js', document.baseURI).href);
    const scale = 8, width = scene.size[0]*scale, height = scene.size[1]*scale;
    function raster(layer: string) {
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const c = canvas.getContext('2d')!;
      c.scale(scale,scale);
      plan.paintDistricts(c,scene,id => id === layer || id === 'route:land',()=>{});
      return c.getImageData(0,0,width,height).data;
    }
    const terrain = raster('terrain'), roads = raster('routes');
    const pixel = (x:number,y:number) => Math.floor((y+.5)*scale)*width + Math.floor((x+.5)*scale);
    const queue = [pixel(79,58)];
    const visited = new Uint8Array(width*height);
    for(let i=0; i<queue.length; i++) {
      for(const next of [queue[i]-1,queue[i]+1,queue[i]-width,queue[i]+width]) {
        if(visited[next] || !(roads[next*4+3]>127)) continue;
        visited[next]=1;
        queue.push(next);
      }
    }
    const issues: string[] = [];
    for(const [x,y,w,h,id] of plan.districtLots) {
      const key = id+' '+x+','+y;
      if(!visited[pixel(x,y)]) issues.push(key+' disconnected');
      let water = 0, pavement = 0;
      for(let u=x-w/2+.15; u<x+w/2-.15; u+=.125) for(let v=y-h+.15; v<y-.15; v+=.125) {
        const i = pixel(u,v)*4;
        if(terrain[i+2] > terrain[i]+40) water++;
        // The round entry cap has a 1.125-cell radius.
        if(v<y-1.125 && roads[i+3]>127) pavement++;
      }
      if(water) issues.push(key+' water '+water);
      if(pavement && id!=='prism-tower') issues.push(key+' street '+pavement);
    }
    return { count:plan.districtLots.length, issues };
  },scene);
  assert.ok(result.count>=44);
  assert.deepEqual(result.issues,[]);
}
