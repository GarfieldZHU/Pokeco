import type { TileScene } from './scene.js';
import type { ExteriorLight, Point } from './atlas-types.js';

export const prismLights: ExteriorLight[] = [
  {at:[.5,.18],radius:.18,kind:'portal'}, {at:[.5,.54],radius:.26,kind:'portal'}, {at:[.5,.93],radius:.14},
];
const windows: ExteriorLight[] = [{at:[.27,.71]}, {at:[.73,.71]}];

// Z-A only. Local coordinates use the scene grid, with zero at the north-west
// corner. Anonymous blocks are cartographic infill and have no invented POIs.
type Lot = [x:number, doorY:number, w:number, h:number, asset:string];
export const districtLots: Lot[] = [
  [79,58,10,15,'prism-tower'],[121,82,6,8,'hotel-z'],[101,102.5,4.75,5,'gare'],
  [93,99,5,5,'center'],[67,20,9,7,'hotel-richissime'],[87,20,8,6,'lumiose-museum'],
  [106,37.5,6,6,'quasartico'],[60,99,7,5,'sycamore-lab'],
  ...([
    [56,32],[63,32],[70,32],[85,29],[92,29],[99,29],[111,31],
    [48,43],[55,43],[62,43],[99,45],[106,45],[121,45],
    [38,53],[44.5,53],[52.5,53],[59,53],[66,53],[100,56],[107,56],[114,56],[121,56],
    [36,80],[42,82],[49,82],[63,91],[70,91],[77,91],[84,91],
    [69,102],[76,102],[83,102],[104,81],[111,81],[106,89],[112,89]
  ] as Point[]).map(([x,y],i):Lot=>[x,y,5.7,y===45 ? 4.6 : 5+i%3*.5,'block-'+i%5])
];

export function paintDistricts(c:CanvasRenderingContext2D, scene:TileScene, show:(id:string)=>boolean,
  building:(id:string,center:Point,size:Point)=>void) {
  c.translate(.5,.5);
  c.lineCap = c.lineJoin = 'round';
  const detail = show('terrain:textures');
  function disc(x:number,y:number,r:number,color:string) {
    c.beginPath(); c.arc(x,y,r,0,Math.PI*2); c.fillStyle=color; c.fill();
  }
  function stroke(path:Path2D,width:number,color:string) {
    c.lineWidth=width; c.strokeStyle=color; c.stroke(path);
  }
  const ring = new Path2D();
  ring.arc(79,58,53,0,Math.PI*2);
  const canal = new Path2D('M25 68 C40 53 54 79 79 72 S113 57 133 62 M133 62 Q133 85 110 99 L108 103');
  if (show('terrain')) {
    c.save();
    c.beginPath(); c.arc(79,58,56,0,Math.PI*2); c.clip();
    disc(79,58,56,'#637a76'); disc(79,58,55.5,'#e2d5ba'); disc(79,58,54,'#c9bb9f');
    if (detail) {
      // Offset limestone pavers. One stroke per inset, independent of zoom.
      const paving = new Path2D();
      for (let y=4; y<=112; y+=1.5) {
        paving.moveTo(25,y); paving.lineTo(133,y);
        for (let x=25+(y%3); x<133; x+=3) {
          paving.moveTo(x,y); paving.lineTo(x,y+1.5);
        }
      }
      stroke(paving,.075,'#766b5342');
    }
    for (const [x,y,r] of [[34,59,7],[55,77,9],[75,82,6],[93,40,5],[49,32,6],[106,70,4],[63,60,5]]) {
      disc(x,y,r+.45,'#eee3bf'); disc(x,y,r,'#95b779');
      if (detail) for(let i=0;i<13;i++){
        const a=i*2.4, d=Math.sqrt(i/14)*(r-1);
        const u=x+Math.cos(a)*d,v=y+Math.sin(a)*d;
        disc(u+.4,v+.5,1.2,'#537e69'); disc(u,v,1.15,'#69a063'); disc(u-.26,v-.34,.73,'#acce74');
      }
    }
    if (detail) {
      // Trees on the inside of the boulevard, with sightlines at intersections.
      for (let i=0;i<86;i++) {
        const angle=i*Math.PI/43, x=79+48*Math.cos(angle), y=58+48*Math.sin(angle);
        if ((y>56 && y<74) || (x>90 && y>74) ||
            districtLots.some(([u,v,w,h])=>Math.abs(u-x)<w/2+2 && y>v-h-2 && y<v+3)) continue;
        disc(x+.3,y+.35,1.12,'#627359'); disc(x,y,1,'#789f60'); disc(x-.25,y-.25,.67,'#abc878');
      }
    }
    for(const [w,color] of [[7.5,'#f6e4bd'],[6.1,'#827c6b'],[5.5,'#327e90'],[4.2,'#5cbac0']] as const) stroke(canal,w,color);
    if(detail){
      c.setLineDash([.9,2,1.6,4]); stroke(canal,.22,'#b7e7d6'); c.setLineDash([]);
    }
    c.restore();
  }
  if (show('routes') && show('route:land')) {
    const lanes=new Path2D([
      'M32 34H102V38.5H106 M111 32H115V46',
      'M67 21H87 M76 5V34 M85 30H99V34 M27 45H69L79 58 M33 45V54H68L79 58 M79 58V34',
      'M79 58L94 46H131 M94 46V57H132 M97 82H115L121 83 M97 90H112',
      'M36 80V83 M32 83H54L59 92H88V104 M54 83L55 85V100H64V104H78 M79 58L63 71L54 83 M93 99V104 M89 104V110',
    ].join(' '));
    const main=new Path2D();
    for (const route of scene.routes) {
      main.moveTo(...route.points[0]);
      for (const point of route.points.slice(1)) main.lineTo(...point);
    }
    for (const [x,y,,,id] of districtLots) {
      if (id==='prism-tower') continue;
      const end = y===32 ? 34 : y===43 ? 45 : y>=102 ? 104 : y===20 ? 21 : y+1;
      lanes.moveTo(x,y); lanes.lineTo(x,end);
    }
    for(const [offset,color] of [[.9,'#958574'],[.55,'#fff2ca'],[0,'#dcb786']] as const) {
      stroke(ring,3+offset,offset ? color:'#b4aea0');
      stroke(lanes,1.35+offset,color);
      stroke(main,2.3+offset,offset ? color:'#ede0ba');
    }
    if (detail) {
      // Stone bridge parapets stop at the banks, outside the walkable deck.
      for (const x of [86.95,89.05]) stroke(new Path2D('M'+x+' 65V73'),.32,'#776958');
      // Granite voussoirs around the boulevard, clay setts in side streets
      // and narrow joint lines across the limestone station approach.
      c.save();
      c.lineCap='butt';
      c.setLineDash([.12,1.25]); stroke(ring,2.7,'#ede4cf99');
      c.setLineDash([.09,.66]); stroke(lanes,1.1,'#8e5f3f66');
      c.setLineDash([.08,1.55]); stroke(main,2,'#a6907366');
      c.restore();
    }
    for(const [x,y,color] of [[79,34,'#c9665d'],[48.5,54.5,'#af749a'],[54,83,'#5897bb'],[111,46,'#edbc50'],[97,89,'#67a775'],[79,58,'#519daf']] as const) {
      const radius=x===79&&y===58?8:2.65;
      disc(x,y,radius,'#887c6a'); disc(x,y,radius-.25,'#fff3ce'); disc(x,y,radius-.7,color); disc(x,y,radius-1,'#ebd5ad');
    }
  }
  if (!show('buildings')) return;
  for(const [x,y,w,h,id] of districtLots) {
    building(id,[x,y-h/2],[w,h]);
  }
}

// Light the windows after the terrain grade, just like regional buildings.
// The same cached beacon is used at every scale and in both renderers.
export function districtLights(c:CanvasRenderingContext2D,scene:TileScene,left:number,top:number,
  width:number,height:number,strength:number,glow:typeof import('./map-lighting.js').paintBeacon) {
  if (scene.id!=='za-lumiose-districts' || !strength) return;
  c.save();
  c.translate(left,top);
  c.scale(width/scene.size[0],height/scene.size[1]);
  c.translate(.5,.5);
  for(const [x,y,w,h,id] of districtLots) {
    for (const {at:[a,b],radius=.24,kind} of id==='prism-tower' ? prismLights : windows) {
      const point: Point = [x+(a-.5)*w,y+(b-1)*h];
      glow(c,point,radius*Math.min(w,h),strength,kind);
    }
  }
  c.restore();
}
