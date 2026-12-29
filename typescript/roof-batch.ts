import type { Exterior } from './atlas-types.js';

type Roof = Pick<Exterior, 'ref' | 'size' | 'style'>;

// Never reorder exteriors across a native painter. Using just the longest
// contiguous span also avoids evicting and rebuilding the atlas mid-town.
export function roofBatchSpan(items: readonly Roof[], cell: number, selection?: string) {
  let start = 0, best = 0, length = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.ref.id === selection || item.style?.assetId === 'cave-entrance' ||
        Math.max(item.size[0], item.size[1]) * cell > 74) {
      start = i+1;
    } else if (i+1-start > length) {
      best = start;
      length = i+1-start;
    }
  }
  return length >= 3 ? {start: best, end: best+length} : undefined;
}
