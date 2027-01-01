import type { Point } from './atlas-types.js';
import type { BridgeDesign } from './road-model.js';

// Schematic side elevations only. The rail bed and roofs cannot become graph
// edges or change the footprint of the clickable bridge.
function crossingDetails(points: readonly Point[], feature: string, width: number) {
  const houses = feature === 'unova/village-bridge';
  if (!houses && feature !== 'unova/tubeline-bridge') return;
  const base = new Path2D(), face = new Path2D(), shade = new Path2D(), light = new Path2D();
  for (let i = 1; i < points.length; i++) {
    const [x,y] = points[i-1], [u,v] = points[i];
    if (y !== v || Math.abs(x-u) < 8) continue;
    const inset = houses ? 1 : 2;
    const left = Math.min(x,u)+.5+inset, span = Math.abs(x-u)-2*inset;
    if (houses) {
      const front = y+.5-width/2;
      // A roof group per reach, inset from both abutments and the dogleg.
      for (const fraction of [.18,.5,.82]) {
        const cx = left+span*fraction, w = Math.min(1.18,span*.13);
        base.rect(cx-w,front-1.24,w*2,1.24);
        face.rect(cx-w+.09,front-1.15,w*2-.18,1.06);
        shade.rect(cx-.19,front-.7,.38,.7);
        for (const side of [-1,1]) light.rect(cx+side*w*.6-.13,front-.72,.26,.34);
        shade.moveTo(cx-w-.15,front-.92);
        shade.lineTo(cx-w+.21,front-1.92);
        shade.lineTo(cx+w-.21,front-1.92);
        shade.lineTo(cx+w+.15,front-.92);
        shade.closePath();
        light.rect(cx-w+.23,front-1.87,w*2-.46,.09);
      }
    } else {
      // Recess the lower railway under the south edge of the steel tube.
      const top = y+.5+width/2+.29;
      base.rect(left,top,span,.85);
      for (let j=.12; j<span-.1; j+=.47) face.rect(left+j,top+.06,.1,.73);
      for (const dy of [.18,.58]) light.rect(left,top+dy,span,.085);
    }
  }
  return (ctx: CanvasRenderingContext2D,pixels: number,buildings: boolean) => {
    if (pixels <= 6 || (houses && !buildings)) return;
    ctx.save();
    ctx.globalAlpha *= Math.min(1,(pixels-6)/4);
    ctx.fillStyle = '#37434a';
    ctx.fill(base);
    ctx.fillStyle = houses ? '#e6c596' : '#8c8174';
    ctx.fill(face);
    ctx.fillStyle = '#975540';
    ctx.fill(shade);
    ctx.strokeStyle = '#553e33';
    ctx.lineWidth = .075;
    ctx.stroke(shade);
    ctx.fillStyle = houses ? '#ffe5a2' : '#b9ccd0';
    ctx.fill(light);
    ctx.restore();
  };
}

// Compile the side elevations once. Rounded turns retain the continuous deck
// underneath. Only straight reaches carry towers, arches or lifting leaves.
export function prepareTruss(points: readonly Point[], kind: BridgeDesign['structure'], width: number, unit: number, feature: string) {
  const details = crossingDetails(points, feature, width);
  // Keep the edge highlight continuous through rounded bends. Only add
  // structural spans on straight reaches in their own local frame.
  const deck = new Path2D();
  for (const [x,y] of points) deck.lineTo(x+.5,y+.5);
  const rail = new Path2D(), ribs = new Path2D(), towers = new Path2D(), trim = new Path2D();
  const stone = kind === 'masonry', lift = kind === 'lift', tube = kind === 'tube';
  const ink = lift ? '#773d38' : stone ? '#796248' : '#385162';
  const paint = lift ? '#d35642' : stone ? '#c8a57a' : tube ? '#6a8793' : kind === 'arch' ? '#86aace' : '#e3ece6';
  for (const vertical of [false,true]) {
    const reaches: readonly Point[] = vertical ? points.map(([x,y]): Point => [y,x]) : points;
    const detail = elevation(reaches);
    const transform = vertical ? new DOMMatrix([0,1,1,0,0,0]) : new DOMMatrix();
    rail.addPath(detail.rail, transform);
    ribs.addPath(detail.ribs, transform);
    towers.addPath(detail.towers, transform);
    trim.addPath(detail.trim, transform);
  }
  function elevation(points: readonly Point[]) {
    const rail = new Path2D(), ribs = new Path2D(), towers = new Path2D(), trim = new Path2D();
    for (let i = 1; i < points.length; i++) {
      const [x, y] = points[i - 1], [u, v] = points[i];
      if (y !== v || Math.abs(u - x) < 4) continue;
      const start = Math.min(x, u) + .5, length = Math.abs(u - x);
      // Three suspended spans have two interior piers, each with paired towers.
      const spans = kind === 'suspension' ? 3 : lift ? 1 : Math.max(1, Math.round(length / (stone ? 3.4 : tube ? 5 : 19)));
      const step = length / spans;
      for (const side of [-1, 1]) {
        const base = y + .5 + side * width / 2;
        rail.moveTo(start, base);
        rail.lineTo(start + length, base);
        for (let j = 0; j < spans; j++) {
          const a = start + j * step, b = a + step;
          const height = side * Math.min(step * .16, stone ? .39 : tube ? .32 : lift ? .55 : 1.14);
          const shape = (t: number) => {
            const arc = 4 * t * (1 - t);
            return base + height * (kind === 'suspension' ? 1 - .89 * arc : lift || tube ? 1 : arc);
          };
          const count = Math.ceil(step / (stone ? .5 : .84));
          rail.moveTo(a, shape(0));
          for (let k = 0; k <= count; k++) {
            const t = k / count, at = a + step * t;
            rail.lineTo(at, shape(t));
            ribs.moveTo(at, base);
            ribs.lineTo(at, shape(t));
            if ((tube || lift) && k < count) ribs.lineTo(at + step / count, base);
          }
          if (lift) {
            const mid = (a + b) / 2;
            trim.rect(mid - .13, base, .26, -side * width / 2);
          }
          if (kind === 'suspension' && j > 0) {
            // Paired tower bases and a narrow transverse lintel.
            towers.rect(a - .24, Math.min(base, base + height) - .24, .48, Math.abs(height) + .48);
            trim.rect(a - .06, base, .12, -side * width / 2);
          }
          const tip = shape(1) + side * .16;
          const top = Math.min(base, tip) - .12, size = Math.abs(tip - base) + .24;
          if (j === 0) towers.rect(a - .12, top, .24, size);
          towers.rect(b - .12, top, .24, size);
        }
      }
    }
    return { rail, ribs, towers, trim };
  }
  return (ctx: CanvasRenderingContext2D, pixels: number, buildings: boolean) => {
    ctx.save();
    ctx.scale(unit, unit);
    ctx.setLineDash([]);
    ctx.lineJoin = 'round';
    ctx.lineCap = 'butt';
    details?.(ctx,pixels,buildings);
    // A fine center seam follows the curved deck between spans.
    if (!stone) {
      ctx.strokeStyle = '#ffffff63';
      ctx.lineWidth = .06;
      ctx.setLineDash([.65,.42]);
      ctx.stroke(deck);
      ctx.setLineDash([]);
    }
    ctx.save();
    ctx.translate(.1, .16);
    ctx.lineWidth = .25;
    ctx.strokeStyle = '#1e384144';
    ctx.stroke(rail);
    ctx.restore();
    ctx.strokeStyle = ink;
    ctx.lineWidth = .19;
    ctx.stroke(rail);
    ctx.stroke(trim);
    if (pixels >= 12) {
      ctx.lineWidth = .066;
      ctx.stroke(ribs);
    }
    ctx.strokeStyle = paint;
    ctx.lineWidth = .092;
    ctx.stroke(rail);
    ctx.fillStyle = ink;
    ctx.fill(towers);
    ctx.fill(trim);
    if (lift) {
      ctx.strokeStyle = '#ffcb71';
      ctx.lineWidth = .075;
      ctx.stroke(trim);
    }
    ctx.translate(-.035, -.045);
    ctx.strokeStyle = '#fff7d5';
    ctx.lineWidth = .047;
    ctx.stroke(towers);
    ctx.stroke(trim);
    ctx.restore();
  };
}
