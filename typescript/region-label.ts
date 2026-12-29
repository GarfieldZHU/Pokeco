import type { ScreenBox } from './render-geometry.js';

function intersects(a: ScreenBox, b: ScreenBox): boolean {
  return a.x < b.x + b.width && a.x + a.width > b.x && a.y < b.y + b.height && a.y + a.height > b.y;
}

// Preserve the vertical preference when it fits. In the narrow overview,
// try the edges of controls and nearby names, including the corner between
// the zoom stack and the scale. Keep each fallback near its own region.
export function regionLabel(box: ScreenBox, viewHeight: number, overview: boolean,
  occupied: readonly ScreenBox[], hud: readonly ScreenBox[]): ScreenBox | undefined {
  const {x,y,width,height} = box;
  const fits = (b: ScreenBox) => b.y >= 0 && b.y + height <= viewHeight &&
    !occupied.some(other => intersects(b,other)) && !hud.some(other => intersects(b,other));
  for (const dy of overview ? [0,1,-1,2,-2] : [0,1,-1]) {
    const candidate = {x,y:y+dy*height,width,height};
    if (fits(candidate)) return candidate;
  }
  if (!overview || !hud.length) return;
  const xs = new Set([x]), ys = new Set([y]);
  for (const other of [...hud,...occupied]) {
    xs.add(other.x - width - 2);
    xs.add(other.x + other.width + 2);
    ys.add(other.y - height - 2);
    ys.add(other.y + other.height + 2);
  }
  let result: ScreenBox | undefined, score = Infinity;
  for (const left of xs) {
    if (left < 4 || left > x || x - left > width + 16) continue;
    for (const top of ys) {
      const distance = (x-left)**2 + (y-top)**2;
      if (distance >= score || Math.abs(y-top) > 2*height) continue;
      const candidate = {x:left,y:top,width,height};
      if (fits(candidate)) { result = candidate; score = distance; }
    }
  }
  return result;
}
