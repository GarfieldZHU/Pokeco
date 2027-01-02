import type { RegionalSheet } from './regional.js';
import type { TownExterior } from './town-buildings.js';
import type { ExteriorLight, Point } from './atlas-types.js';
import { streetCurve, traceContour } from './map-lines.js';

type Lamp = { point: Point; radius: number; kind: ExteriorLight['kind'] };
const reflections = new WeakMap<TownExterior, { sheet: RegionalSheet; key: string; image: HTMLCanvasElement; extent: number }>();
const water = new Set(['ocean','shallows','deep_sea','water','lake','lagoon','waterfall']);

// The camera is north-up. Project each actual window down-screen, then cut the
// whole stamp against ordered terrain and road geometry once per lighting layout.
export function reflectWindows(ctx: CanvasRenderingContext2D, town: TownExterior, sheet: RegionalSheet, lamps: Lamp[]) {
  if (!lamps.length) return;
  const key = lamps.map(l => [l.point,l.radius,l.kind].join()).join('|');
  let record = reflections.get(town);
  if (!record || record.sheet !== sheet || record.key !== key) {
    const extent = Math.min(64, Math.ceil(Math.max(...lamps.flatMap(l => l.point.map(Math.abs)))) + 10);
    const image = document.createElement('canvas');
    image.width = image.height = extent * 16;
    const c = image.getContext('2d')!;
    c.setTransform(8,0,0,8,extent*8,extent*8);
    for (const {point:[x,y],radius,kind} of lamps) {
      c.fillStyle = kind === 'portal' ? '#a4e9ff' : kind === 'lighthouse' ? '#fff5cd' : '#ffcd7e';
      for (let i=0; i<32; i++) {
        const reach = 1-i/32;
        const width = Math.min(1.4,radius*2)*reach*(.7+.28*Math.sin(i*13.7));
        c.globalAlpha = .48*reach;
        c.fillRect(x-width/2+.1*Math.sin(i*2),y+.5+i*.25,width,.15);
      }
    }
    const mask = document.createElement('canvas');
    mask.width = mask.height = image.width;
    const m = mask.getContext('2d')!;
    m.fillRect(0,0,mask.width,mask.height);
    m.setTransform(c.getTransform());
    m.translate(-town.center[0],-town.center[1]);
    for (const {terrain,polygon} of sheet.layers) {
      const path = new Path2D();
      traceContour(path,polygon,1);
      m.globalCompositeOperation = water.has(terrain) ? 'source-over' : 'destination-out';
      m.fill(path);
    }
    // A narrow, low-energy wet lip on the land side of the water mask.
    m.save();
    m.resetTransform();
    m.globalCompositeOperation = 'destination-over';
    m.globalAlpha = .16;
    for (const [x,y] of [[2,0],[-2,0],[0,2],[0,-2]]) m.drawImage(mask,x,y);
    m.restore();
    m.globalCompositeOperation = 'destination-out';
    m.lineCap = m.lineJoin = 'round';
    m.lineWidth = 2.6;
    for (const {feature,points} of sheet.segments) {
      m.beginPath();
      for (const [x,y] of streetCurve(feature,points,3)) m.lineTo(x+.5,y+.5);
      m.stroke();
    }
    m.setTransform(c.getTransform());
    m.lineWidth = 1.5;
    for (const path of town.paths) {
      m.beginPath();
      for (const p of path) m.lineTo(...p);
      m.stroke();
    }
    c.resetTransform();
    c.globalAlpha = 1;
    c.globalCompositeOperation = 'destination-in';
    c.drawImage(mask,0,0);
    record = { sheet,key,image,extent };
    reflections.set(town,record);
  }
  const {extent,image} = record;
  ctx.globalCompositeOperation = 'screen';
  ctx.drawImage(image,-extent,-extent,extent*2,extent*2);
}
