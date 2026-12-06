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
