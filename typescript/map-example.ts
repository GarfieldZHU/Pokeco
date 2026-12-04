import type * as Api from './api.js';
import type { AtlasManifestV1, ViewRef } from './atlas-types.js';

async function start(): Promise<void> {
  const manifestUrl = new URL('./api/v1/manifest.json', document.baseURI);
  const response = await fetch(manifestUrl);
  if (!response.ok) throw new Error('Atlas discovery failed');
  const manifest: AtlasManifestV1 = await response.json();
  const { createAtlasClient, mountAtlas } = await import(new URL(manifest.entry, new URL(manifest.assetBase, manifestUrl)).href) as typeof Api;
  const client = await createAtlasClient({ manifestUrl, manifest });
  const view: ViewRef = { kind: 'region', sheetId: 'emerald' };
  const map = await mountAtlas(document.querySelector<HTMLElement>('#atlas')!, { client, initialView: view, locale: 'en' });
  const status = document.querySelector<HTMLElement>('#selection')!;
  map.setOverlay({
    id: 'sample', view,
    features: [{ id: 'note', label: 'Trip note', interactive: true, geometry: { type: 'Point', coordinates: [370, 350] } }],
  });
  status.textContent = 'Hoenn is ready.';
  map.on('selectionchange', ({ payload }) => {
    status.textContent = payload.selection ? `Selected: ${payload.selection.id}` : 'Selection cleared.';
  });
  document.querySelector('form')!.addEventListener('submit', async event => {
    event.preventDefault();
    try {
      const text = document.querySelector<HTMLInputElement>('#feature')!.value;
      const { items } = await client.search({ text, view, limit: 1 });
      if (!items[0]) { status.textContent = 'No matching features.'; return; }
      await map.setView(view);
      map.setSelection(items[0].ref);
      map.focusFeature(items[0].ref);
    } catch (error) {
      status.textContent = error instanceof Error ? error.message : String(error);
    }
  });
  window.addEventListener('pagehide', event => {
    if (!event.persisted) { map.destroy(); client.dispose(); }
  });
}

void start().catch(error => {
  document.querySelector<HTMLElement>('#selection')!.textContent = error instanceof Error ? error.message : String(error);
});
