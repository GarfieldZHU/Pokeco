function smooth(a: number, b: number, value: number): number {
  const t = Math.max(0, Math.min(1, (value - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

export function worldTownMarkerOpacity(scale: number): number {
  return smooth(1.55, 2.1, scale) * (1 - smooth(10, 15, scale));
}

export function worldRegionOutlineOpacity(scale: number): number {
  return 1 - smooth(4.5, 8, scale);
}

export function scaleBar(pixelsPerUnit: number, maximumWidth = 86): { distance: number; width: number } | undefined {
  const maximum = maximumWidth / pixelsPerUnit;
  if (!Number.isFinite(maximum) || maximum <= 0) return;
  const base = 10 ** Math.floor(Math.log10(maximum));
  const multiplier = [5, 2, 1].find(value => base * value <= maximum) ?? 1;
  const distance = Number((base * multiplier).toPrecision(1));
  return { distance, width: distance * pixelsPerUnit };
}

// Controls are anchored to the bottom right. For each possible leftward
// clearance, find the smallest upward shift that clears the remaining roofs.
// Run only on explicit town focus, never while dragging or drawing.
export function frameTown(
  viewport: readonly number[], cell: number, offset: readonly number[],
  roofs: readonly { center: readonly number[]; size: readonly number[] }[],
  hud: readonly { x: number; y: number; width: number; height: number }[],
) {
  const centered = { dx: 0, dy: 0, ratio: 1 };
  if (!hud.length || !roofs.length || cell <= 0) return centered;
  const [width, height] = viewport;
  for (let step = 0; step <= 12; step++) {
    const ratio = 1 - step * .025;
    const unit = cell * ratio;
    // Stay above the roof visibility threshold and keep the town in focus.
    if (step && unit * Math.min(1.5, Math.max(1, 390 / Math.min(width, height))) < 8) break;
    let maxX = Math.min(12 * unit, Math.max(6 * unit, width / 4));
    let maxY = 6 * unit;
    const conflicts: { left: number; up: number }[] = [];
    for (const roof of roofs) {
      const x = width / 2 + (roof.center[0] - offset[0]) * unit;
      const y = height / 2 + (roof.center[1] - offset[1]) * unit;
      const w = roof.size[0] * unit / 2, h = roof.size[1] * unit / 2;
      maxX = Math.min(maxX, x - w - 2);
      maxY = Math.min(maxY, y - h - 2);
      for (const box of hud) {
        // The lower-right corner behind each control is also reserved.
        const left = x + w - box.x + 2;
        const up = y + h - box.y + 2;
        if (left > 0 && up > 0) conflicts.push({ left, up });
      }
    }
    let best;
    let distance = Infinity;
    for (const dx of [0, ...conflicts.map(c => c.left)]) {
      if (dx > maxX) continue;
      let dy = 0;
      for (const c of conflicts) if (dx < c.left) dy = Math.max(dy, c.up);
      if (dy <= maxY && dx * dx + dy * dy < distance) {
        distance = dx * dx + dy * dy;
        best = { dx, dy, ratio };
      }
    }
    if (best) return best;
  }
  return centered;
}
