import survey from '../data/world/vegetation.json' with { type: 'json' };
import type { Point } from './map-gestures.js';

// Ground, shaded leaves, sunlit tips, optional blossom.
const colors: Record<string, string[]> = {
  grass: ['#80ac53', '#427544', '#cee778'],
  long: ['#829b46', '#446935', '#e4d972'],
  dark: ['#407458', '#214f44', '#8bc478'],
  shrub: ['#588b52', '#33633f', '#99c560'],
  yellow: ['#a7b852', '#60843c', '#ffce39', '#fff49a'],
  red: ['#8ea45b', '#537940', '#cd4741', '#ffac7a'],
  purple: ['#89a061', '#496744', '#8951ad', '#e8bafa'],
};

function patch([kind,, x, y, w, h]: [string, number | null, number, number, number, number]) {
  // Keep individual stems fixed to the sheet through pan, zoom and backend changes.
  let seed = x * 7919 + y;
  const rand = () => ((seed = Math.imul(1664525, seed) + 1013904223 >>> 0) / 4294967296);
  const base = new Path2D(), leaves = new Path2D(), tips = new Path2D(), light = new Path2D();
  const [ground, shade, highlight, bloom] = colors[kind];
  const phase = rand() * Math.PI * 2;
  for (let i = 0; i < 72; i++) {
    const a = i * Math.PI / 36, r = .83 + .09 * Math.sin(5*a + phase) + .08 * rand();
    const edge = (v: number) => Math.sign(v) * Math.abs(v) ** .72 * r;
    base.lineTo(w * edge(Math.cos(a)), h * edge(Math.sin(a)));
  }
  base.closePath();
  const shrub = kind === 'shrub', tall = kind === 'long';
  for (let j = -h; j < h; j += shrub ? .8 : .56) {
    for (let i = -w; i < w; i += shrub ? .94 : .72) {
      const u = i + rand()*.76, v = j + rand()*.58;
      // Thin the outer rows so the meadow fades into the underlying ground.
      const edge = Math.hypot(u/w, v/h);
      if (!shrub && edge > .65 && rand() < (edge-.65)*1.8) continue;
      const density = Math.sin(u*1.8 + phase)*Math.cos(v*1.4);
      if (!shrub && rand() < .17 + .16*density) continue;
      const height = (tall ? .88 : .53) * (.68 + rand()*.56);
      if (shrub) {
        leaves.moveTo(u+.61,v);
        leaves.ellipse(u,v,.61,.53,0,0,Math.PI*2);
        tips.moveTo(u+.39,v-.15);
        tips.ellipse(u-.06,v-.15,.45,.31,0,0,Math.PI*2);
        continue;
      }
      const lean = .16 * density + .22 * (rand()-.5);
      leaves.moveTo(u-.23,v);
      leaves.quadraticCurveTo(u-.23,v-.19,u-.42,v-height*.74);
      leaves.quadraticCurveTo(u-.21,v-height*.69,u-.08,v-height*.39);
      leaves.quadraticCurveTo(u-.11,v-height*.73,u+lean,v-height);
      leaves.quadraticCurveTo(u+.13,v-height*.66,u+.15,v-height*.36);
      leaves.quadraticCurveTo(u+.21,v-height*.6,u+.41,v-height*.73);
      leaves.quadraticCurveTo(u+.24,v-.19,u+.22,v);
      leaves.quadraticCurveTo(u,v+.12,u-.23,v);
      leaves.closePath();
      if (bloom && rand() < .62 + .25*density) {
        const cy = v-height*.78;
        for (const dx of [-.12,0,.12]) {
          tips.moveTo(u+dx+.14,cy);
          tips.arc(u+dx,cy+(dx ? .09 : 0),.14,0,Math.PI*2);
        }
        light.moveTo(u+.085,cy);
        light.arc(u,cy,.085,0,Math.PI*2);
      } else if (!bloom) {
        tips.moveTo(u-.12,v-.12);
        tips.quadraticCurveTo(u-.09,v-height*.71,u+lean,v-height);
        tips.lineTo(u+.06,v-.11);
      }
    }
  }
  return { x:x+.5, y:y+.5, w, h, base, leaves, tips, light, ground, shade, highlight, bloom };
}

const cache = new Map<string, ReturnType<typeof patch>[]>();

export function paintVegetation(ctx: CanvasRenderingContext2D, id: string, unit: number, cell: number,
  origin: Point, viewport: Point, texture: boolean, opacity: number) {
  let patches = cache.get(id);
  if (!patches) {
    patches = survey.filter(r => r.sheet === id).flatMap(r => r.patches.map(p => patch(p as Parameters<typeof patch>[0])));
    cache.set(id, patches);
  }
  for (const p of patches) {
    const x = origin[0]+p.x*cell, y = origin[1]+p.y*cell;
    if (x < -p.w*cell || y < -p.h*cell || x > viewport[0]+p.w*cell || y > viewport[1]+p.h*cell) continue;
    ctx.save();
    ctx.scale(unit, unit);
    ctx.translate(p.x, p.y);
    ctx.globalAlpha *= opacity * Math.min(1,(cell-2)/3);
    ctx.save();
    ctx.globalAlpha *= texture ? .47 : .79;
    ctx.fillStyle = texture || !p.bloom ? p.ground : p.highlight;
    ctx.fill(p.base);
    ctx.lineWidth = .33;
    ctx.strokeStyle = p.ground;
    ctx.lineJoin = 'round';
    ctx.globalAlpha *= .54;
    ctx.stroke(p.base);
    ctx.restore();
    ctx.clip(p.base);
    if (texture && cell > 4) {
      ctx.save();
      ctx.globalAlpha *= .81 * Math.min(1,(cell-4)/5);
      ctx.fillStyle = p.shade;
      ctx.fill(p.leaves);
      ctx.restore();
    }
    if (texture) {
      ctx.globalAlpha *= p.bloom ? .94 : .75 * Math.max(0,Math.min(1,(cell-4)/5));
      ctx.fillStyle = p.highlight;
      ctx.fill(p.tips);
      if (p.bloom && cell > 8) {
        ctx.fillStyle = p.bloom;
        ctx.fill(p.light);
      }
    }
    ctx.restore();
  }
}
