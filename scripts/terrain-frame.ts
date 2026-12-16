import type { Page } from 'playwright';
import type { MapController } from '../typescript/atlas-controller.ts';

export async function terrainFrame(page: Page) {
  await page.evaluate(async () => {
    const map = (window as Window & { pokecoTestMap?: () => MapController }).pokecoTestMap!()!;
    const renderer = map.renderer as unknown as {
      pendingFrame?: number; transition?: object; worldSheets: { texture?: { pending: Map<string, unknown> } }[];
    };
    // A completed decode schedules a redraw which can enqueue the next four visible tiles.
    let quiet = 0;
    for (let i = 0; i < 600; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const busy = renderer.pendingFrame !== undefined || renderer.transition
        || renderer.worldSheets.some(s => s.texture?.pending.size);
      quiet = busy ? 0 : quiet + 1;
      if (quiet === 3) return;
    }
    throw new Error('Terrain did not finish loading');
  });
}
