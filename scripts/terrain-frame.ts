import type { Page } from 'playwright';

export async function terrainFrame(page: Page) {
  await page.evaluate(async () => {
    const diagnostics = window.pokecoTestMap!()!.renderer.diagnostics();
    // A completed decode schedules a redraw which can enqueue the next four visible tiles.
    let quiet = 0;
    for (let i = 0; i < 600; i++) {
      await new Promise(resolve => requestAnimationFrame(resolve));
      const busy = diagnostics.busy();
      quiet = busy ? 0 : quiet + 1;
      if (quiet === 3) return;
    }
    throw new Error('Terrain did not finish loading');
  });
}
