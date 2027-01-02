import type { Point } from './atlas-types.js';
import type { Run } from './road-model.js';

const distance = (a: Point, b: Point) => Math.hypot(b[0]-a[0], b[1]-a[1]);
const along = (a: Point, b: Point, t: number): Point =>
  [a[0]+(b[0]-a[0])*t, a[1]+(b[1]-a[1])*t];

// Trim only the two arms touching a surveyed seam. A narrow bank
// must never inherit the neighbouring road's wider clearance envelope.
export function roadJoin(a: Run, b: Run) {
  if (a.fallback || b.fallback || a.structure || b.structure) return;
  const p = a.points.at(-2)!, q = b.points[0], r = b.points[1];
  if (distance(a.points.at(-1)!, q) > 1e-6) return;
  const left = distance(p,q), right = distance(q,r);
  if (Math.min(left,right) < .05) return;
  const deck = [a,b].some(x => x.material === 'wood' || x.material === 'steel');
  const reach = Math.min(deck ? .48 : 1.35, .42*left, .42*right);
  const start = along(q,p,reach/left), end = along(q,r,reach/right);
  // The tightest radius of a symmetric quadratic is at its midpoint.
  // Reject a bend if offsetting its inner edge would fold the ribbon.
  const cosine = distance(start,end)/(2*reach);
  const sine = Math.sqrt(Math.max(0,1-cosine*cosine));
  const outer = Math.max(a.width/2+a.shoulder,b.width/2+b.shoulder);
  if (cosine < .9 || reach*cosine*cosine <= outer*sine) return;
  function section(t: number, shoulder = false): [Point, Point] {
    const incoming = along(start,q,t), outgoing = along(q,end,t);
    const [x,y] = along(incoming,outgoing,t);
    const length = distance(incoming,outgoing);
    const nx = (incoming[1]-outgoing[1])/length, ny = (outgoing[0]-incoming[0])/length;
    const radius = (run: Run) => run.width/2 + (shoulder ? run.shoulder : 0);
    const u = Math.max(0, Math.min(1, 2*t - Number(radius(b)>radius(a))));
    const w = radius(a)+(radius(b)-radius(a))*u*u*(3-2*u);
    return [[x-nx*w,y-ny*w],[x+nx*w,y+ny*w]];
  }
  return {start: along(start,q,.06), end: along(end,q,.06),section,deck};
}

// Keep door stops, T intersections and short steps fixed. Trim each arm
// independently of the display scale so bends stay still during zoom.
export function laneCurve(a: Point, b: Point, c: Point) {
  const l = distance(a,b), r = distance(b,c);
  if (Math.min(l,r)<.5 || Math.abs((a[0]-b[0])*(c[0]-b[0])+(a[1]-b[1])*(c[1]-b[1]))>1e-6) return;
  const trim = Math.min(.62,l*.32,r*.32);
  return [along(b,a,trim/l),along(b,c,trim/r)] as const;
}

// Join isolated two-arm elbows before drawing. Otherwise the original
// square ends remain visible under the arc. Do not move a third branch.
export function continuousLanes(paths: readonly (readonly Point[])[], doors: readonly Point[]) {
  const lines = paths.map(p => [...p]);
  const pinned = new Set(doors.map(p => p.join()));
  for (let i = 0; i < lines.length; i++) {
    let line = lines[i];
    if (line.length < 2) continue;
    for (let side = 0; side < 2; side++) {
      line.reverse();
      while (true) {
        const tip = line.at(-1)!;
        if (pinned.has(tip.join())) break;
        const touching = lines.filter(other => other !== line && other.some(([x,y],j) => {
          const [a,b] = other[j-1] ?? [x,y];
          return (x===a || y===b) && (tip[0]-x)*(tip[0]-a)<=0 && (tip[1]-y)*(tip[1]-b)<=0;
        }));
        if (touching.length !== 1) break;
        const other = touching[0];
        if (other.length < 2) break;
        if (distance(tip,other[0]) !== 0 && distance(tip,other.at(-1)!) !== 0) break;
        const tail = distance(tip,other[0]) === 0 ? other : other.toReversed();
        if (!laneCurve(line.at(-2)!,tip,tail[1])) break;
        line.push(...tail.slice(1));
        other.length = 0;
      }
    }
  }
  return lines.filter(line => line.length);
}

// Both inputs are continuous polylines in the same frame. Include T stops
// and shared collinear tips, never snap nearby parallel streets together.
export function crossings(a: readonly Point[], b: readonly Point[]) {
  const out: Point[] = [];
  function add(point: Point) {
    if (!out.some(p => distance(p, point) < 1e-5)) out.push(point);
  }
  if (a.length < 2 || b.length < 2) return out;
  for (const p of [a[0],a.at(-1)!])
    if (distance(p,b[0]) < 1e-6 || distance(p,b.at(-1)!) < 1e-6) add(p);
  for (let i = 1; i < a.length; i++) {
    const [x,y] = a[i-1], dx = a[i][0]-x, dy = a[i][1]-y;
    for (let j = 1; j < b.length; j++) {
      const [u,v] = b[j-1], du = b[j][0]-u, dv = b[j][1]-v;
      const det = dx*dv - dy*du;
      if (Math.abs(det) < 1e-9) continue;
      const t = ((u-x)*dv - (v-y)*du)/det;
      const s = ((u-x)*dy - (v-y)*dx)/det;
      if (Math.min(t,s) >= -1e-8 && Math.max(t,s) <= 1+1e-8) add([x+t*dx,y+t*dy]);
    }
  }
  return out;
}

// Exclude the main carriageway from later lane strokes, retaining the
// original surface and ambient lighting. Use each segment's normal at
// the ends and the bisector at bends, bounded at sharp reversals.
export function roadBoundary(line: readonly Point[], radius: number) {
  if (line.length < 2) return [];
  const edge: Point[] = [];
  const normals = line.slice(1).map(([x,y],i) => {
    const dx = x-line[i][0], dy = y-line[i][1];
    const len = Math.hypot(dx,dy) || 1;
    return [-dy/len,dx/len];
  });
  const opposite: Point[] = [];
  for (const [i,[x,y]] of line.entries()) {
    const a = normals[i-1] ?? normals[i], b = normals[i] ?? a;
    const factor = radius / Math.max(.75,1+a[0]*b[0]+a[1]*b[1]);
    const dx = (a[0]+b[0])*factor, dy = (a[1]+b[1])*factor;
    edge.push([x+dx,y+dy]);
    opposite.push([x-dx,y-dy]);
  }
  return edge.concat(opposite.reverse());
}
