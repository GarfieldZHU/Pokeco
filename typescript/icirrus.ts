// Schematic depressions on the BW sheet, in cells. Positive depth denotes
// standing water. Both the tile baker and the winter film use this field.
export const moorPools = [
  [298,76,4,2],[310,77,3.6,1.8],[296,81,4,2],[311,85,2.8,4.5],[297,93,4,3],
  [313,93,5,2],[321,94,4,1.8],[283,105,5,2],[288,113,6,2],
  [297,109,6,4],[310,110,8,2],[321,113,4,2],[333,105,4,3],
] as const;

export function moorDepth(x:number,y:number) {
  const u = x + .64*Math.sin(y*1.53+x*.34) + .39*Math.sin(y*.91-x*1.47);
  const v = y + .56*Math.cos(x*.96+y*.31) + .24*Math.cos(y*1.4+x*2.1);
  let depth = -2;
  for (const [a,b,w,h] of moorPools) {
    if (Math.abs(u-a)>w*2 || Math.abs(v-b)>h*2) continue;
    depth = Math.max(depth,1-((u-a)/w)**2-((v-b)/h)**2);
  }
  return depth;
}
