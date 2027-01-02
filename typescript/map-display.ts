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

// A full 53-cell city must retain a usable scale after fitting short canvases.
// Camera fitting and hit testing must agree about the effective cell size.
export function exteriorScale(viewport: readonly number[]): number {
  return Math.min(2.25, Math.max(1, 560 / Math.min(...viewport)));
}

// Try horizontal clearances at each overlay edge. Choose the shortest
// vertical correction that clears both top overlays and lower controls.
// Run only on explicit town focus, never while dragging or drawing.
export function frameTown(
  viewport: readonly number[], cell: number, offset: readonly number[],
  roofs: readonly { center: readonly number[]; size: readonly number[] }[],
  hud: readonly { x: number; y: number; width: number; height: number }[],
  headers: readonly { x: number; y: number; width: number; height: number }[] = [],
  reserveWrap = true,
): { dx: number; dy: number; ratio: number } {
  const centered = { dx: 0, dy: 0, ratio: 1 };
  if ((!hud.length && !headers.length) || !roofs.length || cell <= 0) return centered;
  const [width, height] = viewport;
  // Focus changes the caption after this camera calculation. Reserve its
  // two-row footprint beside the minimap, even on the first jump from world.
  // Phone captions outside the canvas have no header bounds.
  const safeHeaders = headers.map(box => box.x < width/2 ? {
    ...box, width: Math.max(box.width,width-152), height: reserveWrap ? Math.max(box.height,104) : 74,
  } : box);
  for (let step = 0; step <= 12; step++) {
    const ratio = 1 - step * .025;
    const unit = cell * ratio;
    // Stay above the roof visibility threshold and keep the town in focus.
    if (step && unit * exteriorScale(viewport) < 8) break;
    let maxX = Math.min(12 * unit, Math.max(6 * unit, width / 4));
    let maxY = 6 * unit, minY = -6 * unit, minX = -6 * unit;
    const upper: { left: number; right: number; down: number }[] = [];
    const conflicts: { left: number; up: number }[] = [];
    for (const roof of roofs) {
      const x = width / 2 + (roof.center[0] - offset[0]) * unit;
      const y = height / 2 + (roof.center[1] - offset[1]) * unit;
      const w = roof.size[0] * unit / 2, h = roof.size[1] * unit / 2;
      maxX = Math.min(maxX, x - w - 2);
      maxY = Math.min(maxY, y - h - 2);
      minY = Math.max(minY, y + h + 2 - height);
      minX = Math.max(minX, x + w + 2 - width);
      for (const box of safeHeaders) {
        upper.push({ left: x + w - box.x + 2, right: x - w - box.x - box.width - 2,
          down: y - h - box.y - box.height - 2 });
      }
      for (const box of hud) {
        // The lower-right corner behind each control is also reserved.
        const left = x + w - box.x + 2;
        const up = y + h - box.y + 2;
        if (left > minX && up > minY) conflicts.push({ left, up });
      }
    }
    let best;
    let distance = Infinity;
    for (const dx of [0, ...conflicts.map(c => c.left), ...upper.flatMap(c => [c.left, c.right])]) {
      if (dx > maxX || dx < minX) continue;
      let ceiling = maxY;
      for (const c of upper) if (dx > c.right && dx < c.left) ceiling = Math.min(ceiling, c.down);
      let dy = Math.max(minY, Math.min(0, ceiling));
      for (const c of conflicts) if (dx < c.left) dy = Math.max(dy, c.up);
      if (dy <= ceiling && dx * dx + dy * dy < distance) {
        distance = dx * dx + dy * dy;
        best = { dx, dy, ratio };
      }
    }
    if (best) return best;
  }
  // Wide cities may only fit under a single-row caption at hit-test scale.
  if (!headers.length) return centered;
  return frameTown(viewport, cell, offset, roofs, hud, reserveWrap ? headers : [], false);
}
