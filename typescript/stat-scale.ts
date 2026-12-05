// Equal visual intervals emphasize the populated range while reserving room for outliers.
export const STAT_BANDS = [0, 30, 55, 80, 110, 150, 180, 255] as const;

export function statRadius(value: number): number {
  const safe = Math.min(255, Math.max(0, value));
  const steps = STAT_BANDS.length - 1;
  for (let index = 1; index <= steps; index++) {
    const end = STAT_BANDS[index];
    const start = STAT_BANDS[index - 1];
    if (safe <= end) return (index - 1 + (safe - start) / (end - start)) / steps;
  }
  return 0;
}
